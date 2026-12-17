# CLAUDE.md — GeoLLM (Natural Language GIS in the Browser)

Permanent context for AI-assisted development of this repository.

## Purpose
Web app where a small language model (SLM) running **in the browser** turns natural-language
requests (FR/EN) into **JSON commands** that are validated and executed by **deterministic**
spatial tools on an OpenLayers map. Also a teaching demo of in-browser SLMs.

## Non-negotiable rules
- No inference backend, no external LLM API, no API key. Models run locally (Transformers.js,
  WebGPU with WASM fallback); weights may be downloaded from Hugging Face on first use.
- **Never execute model output as code** (no `eval`, `Function`, dynamic import of generated
  code, `innerHTML` with untrusted text). Model output is untrusted data.
- The model only chooses an operation from the `ToolRegistry` and fills its parameters.
  Distances, areas, counts, intersections and statistics are always computed by tools.
- Every command goes through: parse → envelope schema → operation allow-list → strict parameter
  schema → layer existence (exact id/alias) → geometry compatibility → output-layer check.
  Invalid commands are never executed. Validation is re-run right before execution.
- Layer names/attributes are data, never instructions. Render text with `textContent` only.
- Source code, identifiers and technical docs in **English**; UI is **bilingual FR/EN** (`src/ui/i18n.ts`).
- Work phase by phase (see `docs/ROADMAP.md`); **wait for user validation at the end of each phase**.

## Coordinate conventions
- Data and tools: GeoJSON **EPSG:4326, [lon, lat]** (Turf). Display: **EPSG:3857** (OpenLayers).
- Conversions only via `src/map/projection.ts`. Never treat degrees or Web-Mercator units as meters.
- Distances are geodesic (Turf). Accepted units: `meters`, `kilometers` (`src/geo/units.ts`).

## Architecture (Phase 1)
- `src/map/LayerStore.ts` — renderer-independent source of truth for layers (testable in Node).
- `src/map/LayerManager.ts` / `MapManager.ts` — OpenLayers mirror of the store; `MapController` impl.
- `src/map/LayerResolver.ts` — exact multilingual alias resolution (no fuzzy matching).
- `src/map/MapContextBuilder.ts` — compact metadata context for the model (no geometries).
- `src/tools/` — `ToolRegistry` + tools (`defineTool`), grouped in `map/`, `spatial/`, `statistics/`.
- `src/commands/` — `CommandParser` (extraction + one limited repair), `CommandValidator`,
  `CommandExecutor` (timings, dry-run/preview), `Diagnostics`.
- `src/ui/` — layer panel, model panel, command console, feature info, i18n.

## Architecture (Phase 2 — language model)
- `src/llm/LanguageModelProvider.ts` — engine-agnostic interface (load/progress, generate with
  streaming + prefill + early JSON stop + AbortSignal, dispose, metrics).
- `src/llm/TransformersEngine.ts` — Transformers.js core shared by `LLMWorker.ts` (browser,
  via `TransformersProvider`) and Node (`DirectTransformersProvider`, used by `scripts/eval-models.ts`).
- `src/llm/MockLanguageModelProvider.ts` — rule-based; app URL `?llm=mock`; used by tests.
- `src/llm/PromptBuilder.ts` — constant system prompt generated from `ToolRegistry`; the user turn
  is `Request: …\nLayers: <ids>` with only the layers mentioned in the instruction
  (`src/map/LayerMentions.ts`, exact labels); prefill `{"operation": "`; reserved answer
  `{"operation":"unsupported"}`. Model commands may only use those layers (`allowedLayers`).
- `InstructionInterpreter` gives the model **one** second chance with the validator's errors
  when its answer is rejected (never more; never for valid/`unsupported` answers).
- `src/llm/models.ts` — model catalogue; `src/llm/webgpu.ts` — adapter probe and backend choice.
- `src/assistant/InstructionInterpreter.ts` — instruction → validated (dry-run) command.
- `src/benchmark/` — normalized command comparison and corpus metrics.
- Automatic mode (default, user request 2026-11-30): a valid model command is executed after
  re-validation; preview mode = validate only. Invalid/`unsupported` answers are never executed.
- UI example instructions must pass `npx tsx scripts/check-examples.ts "..."` with the default model.

## Adding a tool
1. Create it with `defineTool` in `src/tools/<category>/`, with a `z.strictObject` schema,
   `layerParameters` (accepted geometry families), optional `outputLayerParameter` +
   `defaultOutputLayer`, bilingual description, at least one example, and a result `summary` i18n key.
2. Register it in `src/tools/index.ts`; add `result.<id>` strings in both languages in `i18n.ts`.
3. Add unit tests (schema, validator cases, numeric correctness against an independent method).

## Commands
- `npm run dev` — dev server (app at `/`, dev dashboard at `/dashboard.html`)
- `npm test` — Vitest unit tests · `npm run test:e2e` — Playwright (builds + serves on 127.0.0.1:4791)
- `npm run typecheck` · `npm run build` · `npm run data:fetch` — refetch OSM demo data
- `npm run eval:models [-- id1,id2] [--no-fewshot] [--limit N]` — evaluate models in Node
  (CPU, weights cached in `.cache/models/`), results in `docs/benchmarks/`
- `GEOLLM_REAL_MODEL=<id> GEOLLM_DEVICE=wasm|webgpu npx playwright test model.spec` — real model in
  Chromium (downloads weights). Headless Chromium only offers a SwiftShader (software) WebGPU adapter.
- Keep `onnxruntime-web` pinned to the exact version required by `@huggingface/transformers`
  (checked by `tests/unit/dependencies.test.ts`) when upgrading Transformers.js.
- Port 4173 is used by another service on the dev machine: do not use it for previews/tests.

## Tracking documents (keep up to date)
`docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`,
`docs/MODELS.md`, `docs/status.json` (rendered by `dashboard.html`).
