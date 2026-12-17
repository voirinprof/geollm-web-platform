# GeoLLM — Natural Language GIS in the Browser

Control an OpenLayers map and run spatial analyses with natural-language instructions
(French or English), interpreted by a **small language model running entirely in the browser**.
The model only produces **JSON commands**; deterministic, validated tools do the GIS work.

> **Status: Phase 2** — a small language model runs in the browser (Transformers.js, WebGPU or
> WASM) and turns instructions into validated JSON commands; execution stays manual until Phase 3.
> See [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173  (dev dashboard: /dashboard.html)
npm test             # unit tests (Vitest)
npx playwright install chromium   # first time only
npm run test:e2e     # integration tests (Playwright)
npm run build        # production build in dist/
npm run eval:models  # evaluate the candidate models in Node (downloads ~3 GB of weights once)
```

## Try it
**With the language model:** in the right panel, choose a model (default: Qwen2.5 0.5B, ~0.8 GB
downloaded once and cached by the browser) and **Load** it, type an instruction such as
*« Quels parcs sont à moins de 400 m des écoles ? »*, then **Interpret**. The proposed command is
validated, not executed: click **Send to the JSON console**, then **Execute**.
Add `?llm=mock` to the URL to try the pipeline without downloading a model.

**With JSON commands:** type or pick an example command, then **Validate** (preview) or **Execute**:

```json
{ "operation": "select_within_distance",
  "parameters": { "source_layer": "parks", "reference_layer": "schools", "distance": 500, "unit": "meters" } }
```

Available operations: `show_layer`, `hide_layer`, `zoom_to_layer`, `count_features`, `buffer`,
`select_within_distance`. The full catalogue (JSON schemas) is shown in the console.

## Principles
- No backend, no LLM API, no API key; model output is never executed as code.
- Every command is validated (schema, allow-list, layers, geometries, units) before execution.
- Data in EPSG:4326 (geodesic computations with Turf), display in EPSG:3857.

## Documentation
[Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md) · [Progress](docs/PROGRESS.md) ·
[Models](docs/MODELS.md) · [Data sources](public/data/README.md)

## Data and licenses
Demo data © OpenStreetMap contributors, ODbL 1.0. Basemap tiles © OpenStreetMap.
