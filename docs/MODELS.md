# Language models

All numbers below were **measured on 2026-11-29** on the development machine
(8-core x86-64 CPU, 15 GB RAM, NVIDIA GTX 1660 Ti — the GPU was **not** reachable from the
headless browser, see "WebGPU"). Raw results: `docs/benchmarks/*.json`.

## Default choice

**Qwen2.5-0.5B-Instruct, q4** (`onnx-community/Qwen2.5-0.5B-Instruct`, Apache-2.0) —
confirmed by the user on 2026-11-29 ("keep a light model").
Best compromise on the development corpus: 73.7 % exact commands, the fewest *wrong-but-valid*
commands (2/38) — the most important safety metric before Automatic mode (Phase 3) — and
identical behaviour in Node and in the browser. Qwen3-0.6B is more accurate (81.6 %) but
produces more wrong-but-valid commands (4–7), is larger and decodes about 2× slower.

## Availability and compatibility (Transformers.js 4.3.2, ONNX Runtime Web 1.31.0-dev)

| Model | Repository | Loads (Node CPU) | Loads (browser WASM) | Loads (browser WebGPU) | Notes |
|---|---|---|---|---|---|
| Qwen2.5-0.5B-Instruct | `onnx-community/Qwen2.5-0.5B-Instruct` | ✅ | ✅ | not tested | |
| Qwen3-0.6B | `onnx-community/Qwen3-0.6B-ONNX` | ✅ | ✅ (q8) | not tested | `enable_thinking: false` in the chat template |
| SmolLM2-360M-Instruct | `HuggingFaceTB/SmolLM2-360M-Instruct` | ✅ | not tested | not tested | |
| SmolLM2-135M-Instruct | `HuggingFaceTB/SmolLM2-135M-Instruct` | ✅ | ✅ | ✅ (SwiftShader, q4) | |
| Gemma 3 270M IT | `onnx-community/gemma-3-270m-it-ONNX` | ✅ | not tested | not tested | external `.onnx_data` handled automatically; Gemma Terms of Use |

## Quality on the development corpus

Corpus: `datasets/eval/phase2_corpus.json` — 38 instructions (20 FR, 18 EN): show/hide/zoom/count,
buffers, distance selections, 6 unsupported or unknown-layer requests. Commands are compared
after validation and normalization (aliases resolved, distances in meters, output names ignored).
**This corpus was used once to improve the prompt (DECISIONS D19): scores are optimistic.**

Metrics: *JSON valid* = parsable; *schema valid* = passes every validation stage (or a correct
`unsupported` answer); *exact* = same operation and parameters as the reference;
*wrong-but-valid* = a wrong command that would have been executable.

### Node (onnxruntime-node, CPU, 8 threads), prompt v2, few-shot

| Model | dtype | files | JSON valid | schema valid | operation | exact | exact FR / EN | wrong-but-valid | median inference | tok/s |
|---|---|---|---|---|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | q4 | 793 MB | 100% | 81.6% | 84.2% | **73.7%** | 65% / 83.3% | **2** | 3020 ms | 15.7 |
| Qwen2.5 0.5B Instruct | q8 | 519 MB | 76.3% | 0% | 0% | 0% | 0% / 0% | 0 | 610 ms | 9.4 |
| Qwen3 0.6B | q4 | 928 MB | 100% | 92.1% | 84.2% | **81.6%** | 80% / 83.3% | 4 | 4105 ms | 7.7 |
| Qwen3 0.6B | q8 | 627 MB | 100% | 94.7% | 89.5% | 81.6% | 80% / 83.3% | 5 | 2634 ms | 6 |
| SmolLM2 360M Instruct | q4 | 390 MB | 100% | 92.1% | 42.1% | 28.9% | 25% / 33.3% | 6 | 2323 ms | 16.2 |
| SmolLM2 360M Instruct | q8 | 367 MB | 100% | 60.5% | 47.4% | 23.7% | 30% / 16.7% | 7 | 1717 ms | 13 |
| SmolLM2 135M Instruct | q4 | 184 MB | 100% | 84.2% | 18.4% | 13.2% | 15% / 11.1% | 0 | 973 ms | 27.3 |
| SmolLM2 135M Instruct | q8 | 139 MB | 94.7% | 10.5% | 28.9% | 2.6% | 0% / 5.6% | 1 | 1291 ms | 18.8 |
| Gemma 3 270M IT | q4 | 344 MB | 100% | 76.3% | 39.5% | 18.4% | 20% / 16.7% | 4 | 1589 ms | 22.8 |
| Gemma 3 270M IT | q8 | 566 MB | 94.7% | 84.2% | 44.7% | 31.6% | 30% / 33.3% | 7 | 4013 ms | 2.7 |

Node timings were measured **without** the prefix cache (added afterwards). Prompt v1 results
(before the prompt revision) are kept in `docs/benchmarks/prompt-v1/` (Qwen2.5 q4: 68.4 % exact).

⚠️ **Qwen2.5 q8 is broken on onnxruntime-node CPU** (degenerate text) but works in the browser
(WASM) with lower quality: Node results are **not** a reliable proxy for q8. For q4, Node and
browser gave exactly the same scores.

### Browser (Chromium, WASM, cross-origin isolated → multithreaded, prefix cache on)

| Model | dtype | files | exact | schema valid | wrong-but-valid | median inference | tok/s | init |
|---|---|---|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct | q4 | 793 MB | **73.7%** | 81.6% | **2** | 4607 ms | 3.2 | 25.4 s* |
| Qwen2.5 0.5B Instruct | q8 | 519 MB | 34.2% | 44.7% | 4 | 2897 ms | 9.3 | 3.7 s |
| Qwen3 0.6B | q8 | 627 MB | 76.3% | 97.4% | 7 | 4041 ms | 5.0 | 3.6 s |

\* Initialization of the q4 session varied between 4.8 s and 25 s across runs.

## Prompt v3: mentioned layers only + converted distance + one repair (2026-11-30, D27)

Node, CPU, q4, same 38-item development corpus. "v2" = previous prompt (full layer list).
`repair ok/tried`: items where the second chance was used / ended correct.

| Model | v2 exact | v3 exact (no repair) | v3 exact (repair) | FR / EN (v3) | wrong-but-valid v2 → v3 | repair ok/tried |
|---|---|---|---|---|---|---|
| Qwen2.5 0.5B | 73.7% | 71.1% | 71.1% | 65% / 77.8% | 2 → **1** | 0/8 |
| Qwen3 0.6B | 81.6% | 81.6% | 81.6% | 85% / 77.8% | 4 → 5 | 0/2 |
| SmolLM2 360M | 28.9% | — | **52.6%** | 45% / 61.1% | ? → 8 | 0/8 |
| Gemma 3 270M | 18.4% | — | 23.7% | 20% / 27.8% | 0 → 0 | 0/27 |

Observations:
- Unknown layers are now refused ("Show the hospitals", "Affiche les hôpitaux": `unsupported`
  instead of a hallucinated or substituted layer). Weaker models gain the most (SmolLM2-360M ×1.8).
- The second chance never produced a correct command (0 of 45 attempts). With an explicit
  "or unsupported" option the models always took it; without it they repeat the same answer or
  answer `unsupported`. It costs one more generation and makes no wrong command executable.
- Remaining Qwen2.5 errors: unit kept as km while the distance is already in meters (4 items),
  invented layer ids in two-layer requests (`bushes`, `parcs`), "Cache les écoles" → show,
  unknown operations (`center_on_layer`, `delete_layer`, correctly rejected).
- An intermediate run without the `Distance:` hint gave Qwen2.5 68.4%, Qwen3 81.6%,
  SmolLM2-360M 44.7%, Gemma 28.9% (`docs/benchmarks/` files were overwritten by the final run).

## Code-specialized models (2026-11-30, prompt v3, Node CPU q4)

Question: does a code model handle "logic + JSON" better? Same family, controlled by size.

| Model | files | exact | FR / EN | wrong-but-valid | median inference |
|---|---|---|---|---|---|
| Qwen2.5 0.5B Instruct (general) | 793 MB | 71.1% | 65% / 77.8% | 1 | 1115 ms |
| Qwen2.5 Coder 0.5B Instruct | 874 MB | 63.2% | 60% / 66.7% | 2 | 860 ms |
| Qwen2.5 1.5B Instruct (general) | 1795 MB | 81.6% | 80% / 83.3% | 2 | 3503 ms |
| Qwen2.5 Coder 1.5B Instruct | 1927 MB | **89.5%** | 95% / 83.3% | 1 | 1300 ms |

- At 0.5B the code variant is worse (more invalid JSON, weaker French); at 1.5B it is better
  than the general model, mainly on refusals: the general 1.5B forces a command with
  `"layer": ""` / `"none"` for unknown layers, the Coder answers `unsupported`.
- Coder 1.5B is faster than general 1.5B here because it writes compact JSON (fewer tokens).
- Remaining Coder 1.5B errors: distance units (2 km → 5000 m, 1000 "kilometers") and two
  `select_within_distance` requests answered `unsupported`.
- 38 items: one item = 2.6 points; differences of < 3 items are not significant.
- 1.9 GB download; at ~3× the 0.5B compute, WebGPU is required for comfortable latency.

## Latency in the browser (WASM)

Measured with Playwright on the production build (`tests/e2e/model.spec.ts`), fresh browser
profile (weights downloaded from Hugging Face):

| Configuration | Download | TTFT (1st request) | TTFT (next requests) | Decoding |
|---|---|---|---|---|
| SmolLM2-135M q4, 1 thread (no isolation) | 184 MB / 16 s | 32 s | 32 s | 3.5 tok/s |
| SmolLM2-135M q4, multithreaded (COOP/COEP) | 184 MB / 15 s | 11 s | 11 s | 10 tok/s |
| Qwen2.5-0.5B q4, multithreaded + prefix cache | 793 MB / 60 s | 9–11 s | **0.53 s** | 3.2 tok/s |
| Qwen2.5-0.5B q8, multithreaded + prefix cache | 519 MB | 5.4 s | **0.27 s** | 9.1 tok/s |

- The prompt is ~790–930 tokens (tool signatures, layers, 8 few-shot turns). Reusing the KV
  cache of this constant prefix makes later requests process only the user's sentence
  (outputs verified identical with and without cache for all 5 models, 40 prompts, in Node).
- With q4 on WASM a typical command (15–25 tokens) takes about 5–8 s end to end.

## Prefix cache effect (Node, CPU, mean TTFT over 8 prompts)

| Model | full prompt | with reused prefix |
|---|---|---|
| Qwen2.5-0.5B q4 | 2062 ms | 123 ms |
| Qwen3-0.6B q4 | 2245 ms | 191 ms |
| SmolLM2-360M q4 | 1658 ms | 112 ms |
| Gemma 3 270M q4 | 1230 ms | 140 ms |
| SmolLM2-135M q4 | 685 ms | 73 ms |

## WebGPU

**Real GPU report (user, 2026-11-30, GTX 1660 Ti):** with q4f16 (selected because the adapter
supports `shader-f16`) Qwen2.5 produced degenerate output. WebGPU now uses **q4** (fp32
activations) by default, and a post-load self-test flags such failures (DECISIONS D24).
Performance and correctness of q4 on the real GPU remain to be confirmed.


Headless Chromium on this machine exposes only a **software** WebGPU adapter (SwiftShader,
`isFallbackAdapter: true`, no `shader-f16`); the GTX 1660 Ti is unreachable without a display.
The WebGPU code path was therefore validated **functionally only** (SmolLM2-135M, q4: load,
generation, same output as WASM) — at ~0.3 tok/s and 80 s of prompt processing, far slower than
WASM, which is why Auto mode ignores software adapters. **Real WebGPU performance remains to be
measured in a desktop browser** (open the app, choose WebGPU, load a model; metrics are shown in
the panel). On WebGPU the prefix cache is disabled (D20).

## How to reproduce

```bash
npm run eval:models -- qwen2.5-0.5b,qwen3-0.6b [--dtype q8]              # Node, CPU
GEOLLM_EVAL_MODEL=qwen2.5-0.5b GEOLLM_DTYPE=q4 npx playwright test browser-eval --project=chromium
GEOLLM_REAL_MODEL=qwen2.5-0.5b GEOLLM_DEVICE=wasm npx playwright test model.spec --project=chromium
npx tsx scripts/check-prefix-cache.ts qwen2.5-0.5b                       # cache equivalence
```
