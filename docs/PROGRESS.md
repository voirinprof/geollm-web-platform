# Progress log

## 2026-11-30 — Prompt v3: only the mentioned layers, converted distance, one repair (user request, D27)
- The model now receives only the ids of the layers mentioned in the instruction (deterministic,
  exact labels) and the distance converted to meters; commands using another layer are rejected.
- Constant system prompt (prefix KV cache survives map changes); prompt 782 tokens (743 cached).
- One validation-guided second chance; measured useless for accuracy (0/45), kept as requested.
- Results: see `MODELS.md` (Qwen2.5 71.1 %, Qwen3 81.6 %, SmolLM2-360M 52.6 %, Gemma 23.7 %);
  unknown layers now refused; wrong-but-valid for Qwen2.5 2 → 1.
- UI: layers given to the model and the repair (first answer) are displayed; example chip
  "Crée une zone tampon de 300 m autour des écoles" restored (now correct; "Fais un tampon…" regressed).
- Tests: unit 86/86, e2e 10/10, real Qwen2.5 WASM in Chromium 1/1, UI examples 12/12 correct.

## 2026-11-30 — User reports: Gemma self-test, WebGPU bad_alloc
- Self-test now separates degenerate output (backend) from wrong answers (weak model); model list
  labelled recommended/experimental with measured exact-match rates (D26).
- `std::bad_alloc` at session creation (Qwen2.5, WebGPU): clear out-of-memory message; not
  reproduced on a first load in this environment; waiting for user details.
- Known UI defect: "Release" is disabled during the self-test.
- Tests: unit 78/78, e2e 10/10.

## 2026-11-30 — Simpler use: one-click examples, automatic execution (user request)
- WebGPU confirmed working by the user on a real GPU (GTX 1660 Ti) with q4.
- Clicking an example loads the model if needed, interprets and executes valid commands;
  automatic/preview toggle (remembered); geoprocessing time shown next to inference time.
- Examples checked against Qwen2.5 q4 (`scripts/check-examples.ts`): one phrasing replaced.
- Tests: unit 78/78, e2e 10/10 (mock: one-click flow, preview flow, invalid never executed).

## 2026-11-29 — Phase 2: SLM integration

### Done
- `LanguageModelProvider` abstraction with three implementations: `TransformersProvider`
  (Web Worker), `DirectTransformersProvider` (Node / same thread), `MockLanguageModelProvider`.
- `TransformersEngine` (Transformers.js 4.3.2): download progress, browser Cache API caching,
  WebGPU/WASM, greedy decoding, streaming, JSON prefill, stop on complete JSON, cancellation,
  disposal, load and generation metrics (files, init, TTFT, tokens, tok/s).
- WebGPU detection by adapter request (`shader-f16` → q4f16, software adapters ignored in Auto).
- `PromptBuilder` generated from the `ToolRegistry` and the `MapContextBuilder`; label sanitization;
  reserved `unsupported` answer. `InstructionInterpreter`: instruction → validated, not executed, command.
- Model panel in the UI (model, backend, load/release, progress, metrics, streaming output,
  validation report, prompt viewer, "send to the JSON console"). `?llm=mock`, `?model=`, `?dtype=`.
- Evaluation tooling: `src/benchmark/` (normalized comparison, metrics), 38-item FR/EN corpus,
  `scripts/eval-models.ts` (Node) and `tests/e2e/browser-eval.spec.ts` (browser).
- Performance work driven by measurements: COOP/COEP isolation (multithreaded WASM, ×3),
  reuse of the prompt-prefix KV cache (TTFT 9–11 s → 0.3–0.5 s for later requests),
  shared-memory cancellation.
- ONNX Runtime WASM self-hosted (Vite asset), `onnxruntime-web` pinned; CSP updated.

### Tests actually run
- `npm run typecheck` — no errors. `npm test` — see final counts in `docs/status.json`.
- `npm run test:e2e` (Chromium headless, mock provider for the model pipeline).
- Real models: all 5 candidates evaluated in Node (q4 and q8, 38 items each); Qwen2.5 q4/q8 and
  Qwen3 q8 evaluated in Chromium (WASM); SmolLM2-135M and Qwen2.5 run end-to-end in Chromium
  (load, interpret, cancel, release); WebGPU path validated functionally on SwiftShader.
- Prefix cache: identical outputs with/without cache for 5 models × 8 prompts.

### Problems found and fixed
- Prompt v1 errors (unit confusion "2 km" → 2000 km, invented operations, French verbs, unknown
  layers mapped to existing ones) → prompt v2 + deterministic unit-spelling normalization.
- WASM 32 s time-to-first-token → multithreading (COOP/COEP) and prefix KV cache.
- Qwen3 template renders the last assistant turn differently → template-independent prefix cut
  (the token-level check had prevented any wrong reuse).
- Stop button ineffective in the worker (message not processed during generation; result was
  also relabelled "aborted") → SharedArrayBuffer flag; misleading relabelling removed.
- Default Chromium flags for WebGPU slowed every e2e test start → separate `chromium-webgpu` project.
- Mock rules matched in the wrong order; eval script argument parsing bug (`--limit` absent).
- Duplicate 27 MB ORT `.wasm` in the build → single Vite-emitted asset.

### Fix after user test (2026-11-30)
- WebGPU + q4f16 on the user's GTX 1660 Ti → degenerate JSON ("Invalid JSON" error). WebGPU now
  uses q4; post-load self-test with a visible warning; the instruction is now recorded in
  diagnostics. Verified: unit 78/78, e2e 9/9, real Qwen2.5 WASM run (self-test passed, first
  request TTFT 0.42 s). Not verifiable here on a real GPU.

### Open issues
- Real-GPU WebGPU performance not measured (headless environment only has SwiftShader).
- q4 decoding on WASM is slow (~3 tok/s for 0.5B): a typical command takes 5–8 s.
- q8 Qwen2.5 broken on onnxruntime-node CPU (works in the browser with lower quality).
- Development corpus used for prompt tuning → optimistic scores; held-out corpus needed (Phase 5).
- GitHub Pages cannot send COOP/COEP headers (Phase 7: COI service worker).
- Cancellation cannot interrupt the prompt-processing forward pass.


## 2026-11-29 — Phase 1: mapping and deterministic tools

### Done
- Repository initialized (was empty): Vite 8 + TypeScript 7 + Vitest 5 + Playwright 1.65.
- Feasibility checks: npm versions of all planned libraries; ONNX weights exist on Hugging Face
  for the 5 candidate models (see `MODELS.md`; runtime not tested yet).
- Demo data: 63 schools, 110 parks, 2642 downtown buildings from OSM (`public/data/README.md`).
- Map: OpenLayers with OSM basemap, zoom, scale line, cursor coordinates (lon/lat), feature info on click.
- Layer panel: visibility, opacity, color, feature count, geometry type, zoom, removal of result layers.
- `ToolRegistry` + 6 tools; `describeForModel()` generates JSON schemas from Zod.
- Command pipeline: parser (extraction, limits, one repair attempt), 6-stage validator,
  executor (preview/dry run, timings, error capture), bounded diagnostics log with JSON export.
- Console with valid and deliberately invalid examples; bilingual FR/EN UI.
- `MapContextBuilder` (metadata-only context) visible in the console for inspection.
- Development dashboard (`dashboard.html`, reads `docs/status.json`).

### Tests actually run
- `npm run typecheck` — no errors.
- `npm test` — **59/59 passed** (6 files): registry, parser, validator, executor, spatial
  operations (synthetic exact-distance fixtures + real data cross-check), projection, resolver,
  store, context builder, loader, i18n parity, UI examples.
- `npm run test:e2e` — **6/6 passed** (Chromium, production build): layer loading, spatial
  selection, preview without execution, rejection of invalid commands (incl. HTML injection
  attempt), visibility sync, language switch.
- Manual visual check (headless screenshot): buffers 500 m around 63 schools, 68/110 parks
  within 500 m of a school; no console errors, OSM tiles loaded under the CSP.

### Problems found and fixed
- Bbox pre-filter used 111 320 m/degree whereas Turf's sphere gives ≈111 195 m/degree, so it was
  slightly *too tight* (could miss features at the boundary). Now uses 110 000 m/degree
  (always over-covers); covered by a test.
- Test isolation: tool definitions are module singletons; spies are now restored after each test.
- Playwright silently reused an unrelated service on port 4173 → dedicated port 4791, no reuse.
- Overpass public API returned 502 (busy) → retries with exponential backoff and a mirror.

### Open issues
- Bundle size ~780 kB (208 kB gzip), mostly Turf imported as a whole.
- Parks exclude OSM multipolygon relations; `amenity=school` includes a few non-K-12 schools.
- `MockLanguageModelProvider` is planned with the provider abstraction in Phase 2.
