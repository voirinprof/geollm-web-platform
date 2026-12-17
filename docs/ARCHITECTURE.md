# Architecture

## Overview

```
 natural language (Phase 2+)          manual JSON (Phase 1)
            │                                  │
   LanguageModelProvider (worker)              │
            │  raw text                        │
            └──────────────┬───────────────────┘
                           ▼
                    CommandParser          extract first JSON object, size/depth limits,
                           │               one deterministic repair attempt
                           ▼
                   CommandValidator        1 envelope  2 allow-list  3 strict params
                           │               4 layers (exact alias)  5 geometry  6 output layer
                           ▼
                   CommandExecutor ──────▶ DiagnosticsLog (status, issues, timings)
                           │ (dry run = Preview mode stops here)
                           ▼
                 ToolDefinition.execute(params, { store, map })
                     │                         │
                     ▼                         ▼
                LayerStore  ──events──▶  LayerManager (OpenLayers vector layers)
              (EPSG:4326)                MapManager   (EPSG:3857 view, MapController)
                     │
                     ▼
              MapContextBuilder ──▶ compact metadata for the prompt (Phase 2+)
```

## Phase 2 — language model layer

```
 ModelPanel (UI) ──▶ InstructionInterpreter ──▶ PromptBuilder (ToolRegistry + MapContextBuilder)
                            │                          │ messages + prefill '{"operation": "'
                            ▼                          ▼
                 LanguageModelProvider  ◀── TransformersProvider ══postMessage══▶ LLMWorker
                   (interface)              (main thread proxy)                    └ TransformersEngine
                            │                                                         (Transformers.js,
                            ▼                                                          ONNX Runtime Web:
                 CommandExecutor.run(text, { source: 'model', dryRun: true })           WebGPU | WASM)
                            │ validated command — never executed automatically
                            ▼
                 "Send to the JSON console" → manual Execute (Phase 3 adds Preview/Automatic modes)
```

- `LanguageModelProvider`: `load` (progress, metrics), `generate` (streaming, prefill,
  stop-on-complete-JSON, `AbortSignal`), `dispose`. Implementations: `TransformersProvider`
  (worker), `DirectTransformersProvider` (same thread; used by the Node evaluation script),
  `MockLanguageModelProvider` (rules; `?llm=mock`).
- `TransformersEngine` is shared by the worker and Node: greedy decoding, chat template with
  per-model options (Qwen3 `enable_thinking: false`), prefill, `InterruptableStoppingCriteria`
  for cancellation and for stopping as soon as a complete JSON object has been produced.
- Backend choice (`llm/webgpu.ts`): a real adapter request; `shader-f16` decides q4f16 vs q4;
  software adapters (SwiftShader) are ignored in Auto mode; otherwise WASM.
- Weights are cached by Transformers.js in the browser Cache API (`transformers-cache`);
  the ONNX Runtime `.wasm` is emitted by Vite with the app (no CDN).
- `InstructionInterpreter` separates timings: prompt construction, inference, validation;
  geoprocessing time is only measured at execution (`CommandExecutor`).

### Prompt v3: mentioned layers only, one second chance (2026-11-30, D27)

```
 instruction ──▶ findLayerMentions (exact labels, map/LayerMentions.ts) ──▶ layers = [parks, schools]
 system prompt (constant: operations + rules)   few-shot turns (same format)
 user: "Request: <instruction>\nLayers: parks, schools"   (or "Layers: none")
        │ model answer
        ▼
 dry run with allowedLayers = layers ──ok──▶ command
        │ rejected (parse error or validation issues)
        ▼
 + assistant: <rejected answer>  + user: "This command was rejected: <errors>\nLayers: …"
        │ second (last) answer
        ▼
 dry run with allowedLayers ──▶ command or rejection (never a third attempt)
```

- The model never sees the full layer list, only the exact ids of the layers the instruction
  mentions; a command using any other layer is rejected (`issue.layer_not_requested`), also at
  execution time (`RunOptions.allowedLayers`).
- The system prompt no longer depends on the map, so its KV cache survives layer changes; a
  repair turn reuses the cached system/few-shot prefix instead of evicting it.

## Modules

| Module | Responsibility | Depends on OpenLayers |
|---|---|---|
| `map/LayerStore` | Layers (GeoJSON 4326), visibility, opacity, style; events | no |
| `map/LayerResolver` | Exact id/name/alias resolution, ambiguity detection | no |
| `map/LayerMentions` | Layers mentioned in an instruction (exact word-sequence match on labels) | no |
| `map/MapContextBuilder` | Metadata-only context (ids, names, geometry, attributes, counts) | no |
| `map/projection` | All 4326 ↔ 3857 conversions | yes (`ol/proj`) |
| `map/MapManager` | OL map, OSM basemap, scale line, mouse position; `MapController` | yes |
| `map/LayerManager` | Mirrors `LayerStore` into OL vector layers | yes |
| `geo/*` | Units, geometry helpers, geodesic distance matcher | no |
| `tools/*` | `ToolRegistry`, tool definitions, model-facing catalogue | no |
| `commands/*` | Parser, validator, executor, diagnostics | no |
| `data/*` | GeoJSON loading, sanitization, collection analysis | no |
| `llm/*` | Provider interface, Transformers.js engine/worker/provider, mock, prompt builder, model catalogue, WebGPU detection | no |
| `assistant/*` | `InstructionInterpreter` (instruction → validated command) | no |
| `benchmark/*` | Semantic command comparison, corpus evaluation, summary metrics | no |
| `ui/*` | Layer panel, model panel, command console, feature info, i18n | yes (feature info) |

Tools only receive a `ToolContext { store, map: MapController }`, so all business logic
runs in Node under Vitest with a fake map controller.

## Data flow and coordinate systems

- GeoJSON files are stored in **EPSG:4326** (`public/data/*.geojson`).
- `LayerStore` keeps them in 4326; tools compute with Turf (geodesic).
- `LayerManager` reprojects to **EPSG:3857** only for display (`ol/format/GeoJSON` with
  `featureProjection`).
- Extents passed to `MapController.fitExtent` are 4326 and converted in `MapManager`.

## Spatial accuracy

- `select_within_distance`: bbox pre-filter (conservative expansion), then
  - exact geodesic distance for point/point, point/line, point/polygon (0 inside the polygon);
  - otherwise intersection with a Turf geodesic buffer (polygon approximation ≈ 0.5 %).
- `buffer`: Turf buffer (local azimuthal equidistant projection), one polygon per feature.

## Security model

- Commands are data: `JSON.parse` only, never evaluation.
- Strict Zod schemas reject unknown keys at the envelope and parameter levels.
- Layer references must exactly match an id or a declared alias; ambiguous aliases are rejected.
- Output layers cannot overwrite base layers or the command's own input layers.
- Limits in `src/config.ts` (command size, JSON depth, features per layer, distance, layer count).
- UI renders untrusted text with `textContent`; the page sets a restrictive CSP:
  `connect-src` allows only the app origin and Hugging Face (`huggingface.co`, `*.hf.co`);
  `script-src` adds `'wasm-unsafe-eval'` (WebAssembly compilation) and `blob:` (ONNX Runtime
  loads its glue code as a blob). No third-party script origin is allowed.
- Model output is untrusted data: same parser/validator as manual commands, plus the
  reserved `unsupported` answer; only sanitized layer *ids* enter the prompt (never names or
  attributes), and a model command may only use layers mentioned in the instruction.
