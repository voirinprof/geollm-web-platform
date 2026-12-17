# Roadmap

Legend: ✅ done · 🟡 awaiting validation · ⬜ to do

## Phase 1 — Mapping and deterministic tools ✅
- ✅ Project setup (Vite, TypeScript, Vitest, Playwright)
- ✅ OpenLayers map: OSM basemap, zoom, scale line, cursor coordinates, click-to-inspect
- ✅ Three demo layers (schools, parks, buildings — Sherbrooke, OSM)
- ✅ `ToolRegistry` + 6 tools; model-facing catalogue generated from Zod schemas
- ✅ Manual JSON commands: parser, validator, executor, diagnostics, bilingual console
- ✅ Unit tests (59) and Playwright tests (6)

## Phase 2 — SLM integration 🟡
- ✅ `LanguageModelProvider` interface; `MockLanguageModelProvider` for tests (`?llm=mock`)
- ✅ `TransformersProvider` (Transformers.js 4.3) in a Web Worker; WebGPU detection, WASM fallback
- ✅ Download progress, weight caching (browser Cache API), cancellation, disposal, metrics
- ✅ `PromptBuilder`: tool signatures + map context + few-shot examples; JSON prefill; early stop
- ✅ Model lab UI: load, interpret, validate, send to the JSON console (no automatic execution)
- ✅ Evaluation of the 5 candidate models in Node on a 38-item FR/EN corpus; default model chosen
- ✅ CSP updated for Hugging Face; ONNX Runtime WASM self-hosted
- ⬜ Real WebGPU measurements on a physical GPU (not possible in this headless environment)

## Phase 3 — Map assistant ⬜
- ✅ (requested early) Automatic mode with one-click examples; Preview mode toggle
- Chat UI, request history, model status, raw output / JSON / validation display
- Preview mode (default) and Automatic mode; clarification requests for ambiguity
- One model-driven JSON repair attempt using validator errors
- Consider constrained decoding (JSON grammar / allowed-token masks) if validity is insufficient
- Performance dashboard (inference vs geoprocessing times)

## Phase 4 — Advanced spatial analysis ⬜
- New tools: `list_layers`, `zoom_to_location`, `set_basemap`, `set_layer_opacity`,
  `count_visible_features`, `filter_attributes`, `intersection`, `select_within_extent`,
  `calculate_area`, `calculate_distance`, `nearest_feature`, `create_heatmap`, `clear_results`, `export_geojson`
- `WorkflowExecutor` (multi-step plans, dependencies, temporary layers, undo, step limit)
- GeoJSON import with analysis report; IndexedDB persistence
- Additional layers: roads, transit stops, administrative boundaries

## Phase 5 — Benchmark ⬜
Separate page, FR/EN corpus with reference commands, normalized comparison, metrics, CSV/JSON export.

## Phase 6 — Specialization ⬜
`datasets/` + Python generator (JSONL, leakage-free splits); fine-tuning preparation.

## Phase 7 — Deployment ⬜
Bundle optimization (Turf per-module imports, code splitting), GitHub Pages, licenses, user guide.
