# Technical decisions

Each entry: decision · rationale · consequences.

### D1 — Vanilla TypeScript + Vite, no UI framework (2026-11-29)
The UI is three panels with modest interactivity; a framework adds weight and concepts for a
teaching demo. Small DOM helper (`ui/dom.ts`) that only uses `textContent`.

### D2 — Library versions (2026-11-29)
OpenLayers 10.11, Turf 7.4, Zod 4.6, Vite 8.4, TypeScript 7.0 (native compiler), Vitest 5.1,
Playwright 1.65. Planned for Phase 2: `@huggingface/transformers` 4.3 (bundles onnxruntime-web 1.31).
Zod 4 provides `z.toJSONSchema`, used to generate the tool catalogue for the model.

### D3 — Renderer-independent `LayerStore` as source of truth
Tools mutate a plain store; OpenLayers mirrors it. Makes every tool testable in Node and keeps
the door open for a worker-based executor.

### D4 — Data in EPSG:4326, display in EPSG:3857
Turf expects lon/lat (RFC 7946). All conversions live in `map/projection.ts`. Web-Mercator units
are never used as ground distances (≈ ×1.42 scale error at Sherbrooke's latitude).

### D5 — Geodesic distances, exact when possible
Point/point, point/line and point/polygon use exact Turf geodesic functions; other combinations
fall back to a Turf buffer (≈ 0.5 % tolerance). A local projected CRS (e.g. MTM zone 7,
EPSG:32187 / NAD83 MTM 7) was considered for higher accuracy but is not needed at city scale
for the MVP; reconsider for area-critical tools (Phase 4).

### D6 — Two-stage validation: envelope then tool schema
`{ operation, parameters }` is checked first, then `parameters` against the tool's strict schema.
Errors are reported per stage with i18n keys, so the UI (and later the repair prompt) can explain them.

### D7 — Exact alias resolution only
Aliases are declared per layer and compared after accent/case normalization. No fuzzy or
embedding-based matching, to avoid wrong semantic equivalences (e.g. "maisons" ≠ all buildings).
Aliases shared by several layers are reported as ambiguous.

### D8 — Default output layer names computed by the validator
Tools that create layers declare `defaultOutputLayer`; the validator fills it in, so the preview
shows the exact command that will run. Result layers can be replaced; base and input layers cannot.

### D9 — Validation re-run at execution time
A previewed command can become invalid if layers change; `CommandExecutor.run` always validates
against the current state before executing.

### D10 — Real OSM data for the demo
OpenStreetMap (ODbL 1.0) via Overpass: redistributable with attribution and share-alike for the
database. Fetched by a reproducible script (`scripts/fetch-osm-data.mjs`). Buildings limited to a
downtown bbox to keep the file < 1 MB.

### D11 — Phase 1 tool set (6 tools)
`show_layer`, `hide_layer`, `zoom_to_layer`, `count_features`, `buffer`, `select_within_distance`:
covers map state, statistics, a layer-producing geoprocess and a selection — enough to exercise
every validation stage.

### D12 — Dedicated e2e port 127.0.0.1:4791, no server reuse
Port 4173 (Vite preview default) is taken by another service on the development machine, and
Playwright's `reuseExistingServer` silently tested that service.

### D13 — Transformers.js engine shared by the browser worker and Node (Phase 2)
`TransformersEngine` has no dependency on the execution context. The browser runs it in a Web
Worker (`TransformersProvider`), the evaluation script runs it in Node with onnxruntime-node
(`DirectTransformersProvider`). Same prompt, parser, validator and comparison everywhere; only
the runtime (and therefore the timings) differs.

### D14 — Greedy decoding, JSON prefill, early stop
`do_sample: false` for reproducibility. The assistant turn is pre-filled with
`{"operation": "` so even tiny models answer with a JSON object; generation stops as soon as a
complete top-level object has been produced (fewer tokens, less latency). No grammar-constrained
decoding yet (Transformers.js has no built-in JSON grammar); safety relies on validation.

### D15 — Reserved `unsupported` answer
The prompt tells the model to answer `{"operation": "unsupported"}` when no tool fits or a layer
is not listed. It is recognized before validation and shown as "not supported" rather than an error.

### D16 — Self-hosted ONNX Runtime WASM, version pinned
Transformers.js defaults to loading the ORT runtime from jsDelivr. We import the `.wasm`/`.mjs`
with Vite `?url` so they ship with the app, and pin `onnxruntime-web` to the exact version
Transformers.js depends on (unit test). Multithreading is covered by D21.

### D17 — WebGPU detection by adapter request; software adapters ignored in Auto
`navigator.gpu` may exist without a usable adapter. We request one; q4f16 requires `shader-f16`
(otherwise q4). A fallback/software adapter (SwiftShader) is typically slower than WASM, so Auto
selects WASM in that case; the user can still force WebGPU.

### D18 — Deterministic unit normalization
Unambiguous unit spellings (`m`, `km`, `mètres`, `kilomètres`…) are mapped to `meters` /
`kilometers` by the schema. Degrees, miles and unknown units are still rejected.

### D19 — Phase 2 corpus is a development set
`datasets/eval/phase2_corpus.json` (38 FR/EN items) was used to diagnose and improve the prompt
once (generic changes only: bilingual tool descriptions, meters rule, unknown-layer rule,
source/reference hint, second unsupported example). Its scores are therefore optimistic; Phase 5
will use a separate held-out benchmark corpus.

### D20 — Reuse the KV cache of the constant prompt prefix (CPU/WASM)
System prompt + few-shot turns (~800–900 tokens) are identical between requests while the map
context is unchanged. `TransformersEngine` caches their KV tensors and passes a copy of the
cache to `generate`, so only the user's sentence is processed (TTFT ÷9 to ÷17). The prefix is the
*rendered* prompt cut before the last user message (template-independent; Qwen3 renders the last
assistant turn differently), and reuse requires an exact token-level prefix match. Outputs were
verified identical with and without cache (5 models × 8 prompts). Disabled on WebGPU because
Transformers.js disposes replaced GPU cache tensors in place. The cache is rebuilt whenever the
map context in the prompt changes (e.g. a layer is hidden or added).

### D21 — Cross-origin isolation (COOP/COEP) for multithreaded WASM
`Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: credentialless` on the
Vite dev/preview servers enable SharedArrayBuffer, hence multithreaded WASM (×3 speed-up measured)
and shared-memory cancellation (D22). OSM tiles and Hugging Face downloads still load (CORS).
GitHub Pages cannot set headers: Phase 7 must add a COI service worker or accept single-thread.

### D22 — Cancellation through shared memory
A worker busy generating does not process messages, so an `interrupt` message only arrived after
the generation ended (observed: 30 tokens generated after Stop). The provider now shares an
`Int32Array` flag over a SharedArrayBuffer that the engine checks at every token (observed: stop
after 1 token). Limitation: the prompt-processing step is a single forward pass and cannot be
interrupted (negligible on a GPU or with the prefix cache).

### D23 — Default model and quantization
Qwen2.5-0.5B-Instruct q4 for every backend (q4f16 on WebGPU with shader-f16). q8 is 3× faster on
WASM and smaller, but its quality drops from 73.7 % to 34.2 % exact on the corpus (measured in the
browser). Qwen3-0.6B is the main alternative (higher accuracy, more wrong-but-valid commands,
slower). To be re-evaluated in Phase 5 on a held-out corpus and with real WebGPU measurements.
`?dtype=` and `?model=` URL parameters allow experiments.
**Confirmed by the user (2026-11-29): keep a light model** — Qwen2.5-0.5B q4 stays the default;
heavier models are not considered for the default.

### D24 — q4 (not q4f16) on WebGPU, and a post-load self-test (2026-11-30)
User report: on WebGPU with a real GPU (GTX 1660 Ti, `shader-f16` available → q4f16), Qwen2.5
produced degenerate text (`{"operation": "supported","layers":["name"],"path":"/find"/layers/...`).
The same q4f16 file is fine on onnxruntime-node CPU (71 % exact), which points to fp16 activation
overflow on the GPU. WebGPU now defaults to q4 (4-bit weights, fp32 activations); q4f16 stays
available through `?dtype=q4f16`. After every load, the app interprets a known instruction
("Show the schools" → `show_layer schools`) and shows a prominent warning if the answer is wrong,
so a broken model/backend combination is detected before use. On CPU/WASM this also builds the
prompt-prefix cache (first real request: TTFT 0.42 s instead of ~10 s).
**Not yet verified on the user's GPU** (cannot be reproduced in this headless environment).

### D25 — One-click examples and automatic execution (user request, 2026-11-30)
After validating WebGPU, the user asked for simpler use: clicking an example must interpret
*and* execute. Clicking an example (or Interpret) now loads the selected model if needed, runs
the self-test, interprets, and — in **automatic mode** — executes the command if it is valid.
The command is re-validated against the current layers right before execution; invalid commands
and `unsupported` answers are never executed. A checkbox switches to **preview mode** (validate
only, then "send to the JSON console"); the choice is remembered (`localStorage`).
Automatic mode is the default at the user's request (the original spec proposed Preview by
default); acceptable because the current tools are non-destructive (visibility, zoom, counts,
new result layers that can be removed). To revisit when destructive tools appear (Phase 4).
Example instructions are checked against the default model (`scripts/check-examples.ts`):
"Crée une zone tampon de 300 m autour des écoles" made Qwen2.5 invent a layer `education` and
was replaced by "Fais un tampon de 300 m autour des écoles".

### D26 — Self-test failure kinds, model quality labels, memory error message (2026-11-30)
User reports: (1) Gemma 3 270M failed the self-test with `{"operation":"unsupported"}`, and the
message blamed the backend; the same answer is produced on CPU, so it is the model's weakness
(18 % exact on the corpus). The self-test now distinguishes *degenerate* output (unparsable →
suspect backend/quantization) from a *well-formed but wrong* answer (model too weak → use
Qwen2.5). The model list shows each model's measured level ("recommended" / "experimental",
exact-match %). (2) `Can't create a session … std::bad_alloc` when loading Qwen2.5 on WebGPU:
allocation failure in ONNX Runtime during session creation (the 750 MB q4 file, ~545 MB of fp32
embeddings, transits through the 4 GB WASM heap). Not reproduced on a first load here; a clear
message now suggests reloading the page and loading once. Root cause still under investigation.

### D27 — Only the mentioned layers in the prompt; one validation-guided second chance (user request, 2026-11-30)
The user asked for an unambiguous prompt: list only the layers to use, with their exact name,
and give the model a second chance to correct its first attempt.
- **Layer list per request.** `findLayerMentions` finds, deterministically, the layers whose
  id, name (EN/FR) or declared alias appears in the instruction as a whole word sequence
  (accent/case-insensitive, longest label first; no fuzzy matching). The user turn becomes
  `Request: …\nLayers: parks, schools` (`none` when nothing matches). The model no longer
  translates "écoles" → `schools` nor chooses among unrelated layers.
- **Hard constraint, not only a hint.** A model command may only use the mentioned layers
  (`ValidateOptions.allowedLayers`); otherwise `issue.layer_not_requested`. This closes the
  "Show the hospitals" → `show_layer schools` failure mode (wrong but valid). Cost: a request
  that refers to a layer indirectly ("affiche-les", an undeclared synonym) is rejected — to be
  handled by conversation context / clarification in Phase 3.
- **Constant system prompt.** The layer list left the system prompt, so the prefix KV cache is
  no longer rebuilt after a map change (12–43 s on WASM, observed earlier).
- **One repair attempt.** If the answer is unparsable or rejected by validation, the model gets
  its answer back followed by the validator's errors (English, sanitized, at most 4) and the
  layer ids, then answers once more. Its second answer goes through the same validation; there
  is never a third attempt. `unsupported`, valid and aborted answers are not retried.
  The engine keeps the cached system/few-shot prefix during a repair turn instead of rebuilding.
- Every corpus item's expected layers are found by the extraction (38/38, checked before the
  model evaluation).
- **Distance hint.** The first v3 run showed unit errors (`"distance": 2000, "unit": "km"`); the
  distance is now also extracted and given converted to meters (`Distance: 2000 meters`).
- **Repair message without an escape hatch.** Offering "or unsupported" made every model take
  it; the message now only asks for the corrected command (a second `unsupported` stays possible).
- Measured (MODELS.md): the repair never fixed an answer (0/45). Kept because the user asked for
  it and it cannot make a wrong command executable; candidate for removal or replacement by
  constrained decoding.
