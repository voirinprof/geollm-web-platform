/**
 * Engine-agnostic contract for a local language model. Implementations:
 *  - TransformersProvider        (Transformers.js in a Web Worker — browser)
 *  - DirectTransformersProvider  (Transformers.js in the current thread — Node evaluation, debugging)
 *  - MockLanguageModelProvider   (predefined answers — tests, demos without download)
 * Planned: WebLLM, wllama (GGUF), custom fine-tuned models.
 */

/** Execution backend. 'cpu' is only available in Node (onnxruntime-node). */
export type Device = 'webgpu' | 'wasm' | 'cpu';

export type ModelDType = 'q4' | 'q4f16' | 'fp16' | 'fp32' | 'int8' | 'uint8' | 'q8';

export interface ModelSpec {
  /** Short stable id used in the UI and in benchmark results. */
  id: string;
  label: string;
  /** Hugging Face repository containing an `onnx/` folder. */
  repo: string;
  /** Approximate parameter count, as published by the model authors. */
  parameters: string;
  /** Quantization per device. */
  dtype: Record<Device, ModelDType>;
  /** Extra variables passed to the chat template (e.g. Qwen3 `enable_thinking: false`). */
  chatTemplateOptions?: Record<string, unknown>;
  license: string;
  notes?: string;
  /** Measured suitability for this task (docs/MODELS.md, development corpus). */
  quality?: { level: 'recommended' | 'experimental'; exactMatch: number };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LoadProgress {
  /** 'files': downloading or reading weights from cache; 'init': creating the inference session. */
  phase: 'files' | 'init';
  file?: string;
  loadedBytes: number;
  totalBytes: number;
}

export interface LoadOptions {
  model: ModelSpec;
  device: Device;
  /** Overrides the model's default quantization for this device. */
  dtype?: ModelDType;
  onProgress?: (p: LoadProgress) => void;
}

export interface LoadMetrics {
  modelId: string;
  device: Device;
  dtype: ModelDType;
  /** Size of the files reported by the loader (bytes), whether downloaded or read from cache. */
  filesBytes: number;
  /** True when the browser cache already contained files of this model before loading. */
  cachedBeforeLoad: boolean | null;
  /** Time spent fetching files (network or cache). */
  filesMs: number;
  /** Time spent after the files were available (session creation, warm-up). */
  initMs: number;
  totalMs: number;
}

export interface GenerateOptions {
  maxNewTokens?: number;
  /** Text appended after the generation prompt, as if the model had written it (prefill). */
  prefill?: string;
  /** Stop as soon as a complete top-level JSON object has been produced. */
  stopWhenJsonComplete?: boolean;
  signal?: AbortSignal;
  /**
   * Shared flag (Int32Array over a SharedArrayBuffer): when its first element
   * becomes 1, generation stops at the next token. Used by the worker provider,
   * because a busy worker cannot process an "interrupt" message mid-generation.
   */
  interruptFlag?: Int32Array;
  /** Reuse the KV cache of the constant prompt prefix when possible (default true). */
  reusePrefixCache?: boolean;
  /** Called on each new text chunk with the full text so far (prefill included). */
  onText?: (fullText: string) => void;
}

export type FinishReason = 'eos' | 'length' | 'json_complete' | 'aborted';

export interface GenerationMetrics {
  promptTokens: number;
  /** Prompt tokens served from the reused prefix KV cache (not recomputed). */
  cachedPromptTokens?: number;
  /** True when the prefix cache was (re)built during this call (its cost is included). */
  prefixCacheBuilt?: boolean;
  generatedTokens: number;
  timeToFirstTokenMs: number | null;
  totalMs: number;
  /** generatedTokens / decoding time (after the first token). */
  tokensPerSecond: number | null;
}

export interface GenerationResult {
  /** Full answer, prefill included. */
  text: string;
  finishReason: FinishReason;
  metrics: GenerationMetrics;
}

export type ProviderStatus = 'idle' | 'loading' | 'ready' | 'generating' | 'error' | 'disposed';

export interface LanguageModelProvider {
  readonly kind: string;
  readonly status: ProviderStatus;
  readonly model: ModelSpec | null;
  load(options: LoadOptions): Promise<LoadMetrics>;
  generate(messages: ChatMessage[], options?: GenerateOptions): Promise<GenerationResult>;
  /** Releases the model and its backend resources. */
  dispose(): Promise<void>;
}
