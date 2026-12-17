import type { ModelSpec } from './LanguageModelProvider';

/**
 * Candidate models (all < 1B parameters) with ONNX weights on Hugging Face.
 * Availability checked 2026-11-29; runtime results are recorded in docs/MODELS.md.
 * WebGPU uses q4 (4-bit weights, fp32 activations): q4f16 computes activations in
 * fp16 on the GPU, which produced degenerate output for Qwen2.5 on a real GPU
 * (GTX 1660 Ti, 2026-11-30). q4f16 remains available through `?dtype=q4f16`.
 */
export const MODEL_CATALOG: ModelSpec[] = [
  {
    id: 'qwen2.5-0.5b',
    label: 'Qwen2.5 0.5B Instruct',
    repo: 'onnx-community/Qwen2.5-0.5B-Instruct',
    quality: { level: 'recommended', exactMatch: 74 },
    parameters: '0.49B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
  },
  {
    id: 'qwen3-0.6b',
    label: 'Qwen3 0.6B',
    repo: 'onnx-community/Qwen3-0.6B-ONNX',
    quality: { level: 'recommended', exactMatch: 82 },
    parameters: '0.6B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    chatTemplateOptions: { enable_thinking: false },
    license: 'Apache-2.0',
    notes: 'Thinking mode disabled through the chat template.',
  },
  {
    id: 'qwen2.5-coder-0.5b',
    label: 'Qwen2.5 Coder 0.5B Instruct',
    repo: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
    quality: { level: 'experimental', exactMatch: 63 },
    parameters: '0.49B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
    notes: 'Code-specialized variant of Qwen2.5 (same tokenizer and size).',
  },
  {
    id: 'qwen2.5-1.5b',
    label: 'Qwen2.5 1.5B Instruct',
    repo: 'onnx-community/Qwen2.5-1.5B-Instruct',
    quality: { level: 'experimental', exactMatch: 82 },
    parameters: '1.5B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
    notes: 'General-purpose control for the Coder 1.5B comparison.',
  },
  {
    id: 'qwen2.5-coder-1.5b',
    label: 'Qwen2.5 Coder 1.5B Instruct',
    repo: 'onnx-community/Qwen2.5-Coder-1.5B-Instruct',
    quality: { level: 'experimental', exactMatch: 89 },
    parameters: '1.5B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
    notes: 'Code-specialized; larger download, WebGPU recommended.',
  },
  {
    id: 'smollm2-360m',
    label: 'SmolLM2 360M Instruct',
    repo: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    quality: { level: 'experimental', exactMatch: 29 },
    parameters: '0.36B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
  },
  {
    id: 'smollm2-135m',
    label: 'SmolLM2 135M Instruct',
    repo: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    quality: { level: 'experimental', exactMatch: 13 },
    parameters: '0.135B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Apache-2.0',
  },
  {
    id: 'gemma3-270m',
    label: 'Gemma 3 270M IT',
    repo: 'onnx-community/gemma-3-270m-it-ONNX',
    quality: { level: 'experimental', exactMatch: 18 },
    parameters: '0.27B',
    dtype: { webgpu: 'q4', wasm: 'q4', cpu: 'q4' },
    license: 'Gemma Terms of Use',
  },
];

export function findModel(id: string): ModelSpec | undefined {
  return MODEL_CATALOG.find((m) => m.id === id);
}
