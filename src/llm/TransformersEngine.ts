import {
  AutoModelForCausalLM,
  AutoTokenizer,
  DynamicCache,
  Tensor,
  InterruptableStoppingCriteria,
  TextStreamer,
  env,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type ProgressInfo,
} from '@huggingface/transformers';
import { extractJsonObject } from '../commands/CommandParser';
import type {
  ChatMessage,
  Device,
  FinishReason,
  GenerateOptions,
  GenerationResult,
  LoadMetrics,
  LoadProgress,
  ModelDType,
  ModelSpec,
} from './LanguageModelProvider';

const now = () => performance.now();
const BROWSER_CACHE_NAME = 'transformers-cache';

export interface EngineConfig {
  /** Self-hosted ONNX Runtime WASM files (browser), instead of the default CDN. */
  wasmPaths?: { mjs: string; wasm: string };
  /** Model cache directory (Node only). */
  cacheDir?: string;
}

/** Applies global Transformers.js settings. Call once before loading. */
export function configureTransformers(config: EngineConfig): void {
  env.allowLocalModels = false;
  if (config.cacheDir) env.cacheDir = config.cacheDir;
  const wasm = env.backends.onnx?.wasm;
  if (config.wasmPaths && wasm) wasm.wasmPaths = { ...config.wasmPaths };
}

/** True when the browser Cache API already holds files of this repository. */
async function isCachedInBrowser(repo: string): Promise<boolean | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(BROWSER_CACHE_NAME);
    const keys = await cache.keys();
    return keys.some((r) => r.url.includes(`/${repo}/`) && r.url.includes('.onnx'));
  } catch {
    return null;
  }
}

/**
 * Transformers.js text generation, independent of the execution context
 * (Web Worker, main thread or Node). Greedy decoding for reproducible commands.
 */
export class TransformersEngine {
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: PreTrainedModel | null = null;
  private spec: ModelSpec | null = null;
  private device: Device | null = null;
  private readonly stopping = new InterruptableStoppingCriteria();
  /**
   * KV cache of the constant prompt prefix (system prompt + few-shot turns).
   * Reused across requests on CPU/WASM, where prompt processing dominates latency.
   * Not used on WebGPU: Transformers.js disposes replaced GPU cache tensors in place.
   */
  private prefix: { text: string; ids: BigInt64Array; entries: Record<string, Tensor> } | null = null;

  get loadedModel(): ModelSpec | null {
    return this.spec;
  }

  async load(spec: ModelSpec, device: Device, onProgress?: (p: LoadProgress) => void, dtypeOverride?: ModelDType): Promise<LoadMetrics> {
    await this.dispose();
    const t0 = now();
    const cachedBeforeLoad = await isCachedInBrowser(spec.repo);
    const dtype = dtypeOverride ?? spec.dtype[device];
    const files = new Map<string, { loaded: number; total: number }>();
    let filesDoneAt = t0;
    const progress_callback = (p: ProgressInfo) => {
      if (p.status === 'progress') {
        files.set(p.file, { loaded: p.loaded, total: p.total });
        filesDoneAt = now();
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) { loaded += f.loaded; total += f.total; }
        onProgress?.({ phase: 'files', file: p.file, loadedBytes: loaded, totalBytes: total });
      } else if (p.status === 'done') {
        filesDoneAt = now();
      }
    };

    this.tokenizer = await AutoTokenizer.from_pretrained(spec.repo, { progress_callback });
    this.model = await AutoModelForCausalLM.from_pretrained(spec.repo, {
      dtype,
      // Node uses onnxruntime-node ('cpu'); browsers use 'webgpu' or 'wasm'.
      device,
      progress_callback: (p: ProgressInfo) => {
        progress_callback(p);
        if (p.status === 'done' && p.file.endsWith('.onnx')) {
          const bytes = [...files.values()].reduce((s, f) => s + f.total, 0);
          onProgress?.({ phase: 'init', loadedBytes: bytes, totalBytes: bytes });
        }
      },
    });
    this.spec = spec;
    this.device = device;
    const t1 = now();
    const filesBytes = [...files.values()].reduce((s, f) => s + f.total, 0);
    const filesMs = Math.max(0, filesDoneAt - t0);
    return {
      modelId: spec.id,
      device,
      dtype,
      filesBytes,
      cachedBeforeLoad,
      filesMs: Math.round(filesMs),
      initMs: Math.round(t1 - t0 - filesMs),
      totalMs: Math.round(t1 - t0),
    };
  }

  /** Renders the chat template (+ optional prefill) to the exact prompt string fed to the model. */
  renderPrompt(messages: ChatMessage[], prefill = ''): string {
    if (!this.tokenizer || !this.spec) throw new Error('No model loaded');
    const text = this.tokenizer.apply_chat_template(messages, {
      tokenize: false,
      add_generation_prompt: true,
      ...this.spec.chatTemplateOptions,
    }) as string;
    return text + prefill;
  }

  /** Token ids of a text rendered by the chat template (special tokens already present). */
  private encode(text: string): { input_ids: Tensor; attention_mask: Tensor } {
    return this.tokenizer!(text, { add_special_tokens: false }) as { input_ids: Tensor; attention_mask: Tensor };
  }

  /**
   * Returns a fresh cache holding the KV of the constant prefix — the rendered
   * prompt up to the content of the last user message — computing it when that
   * prefix changed. Cutting the *rendered* prompt (rather than rendering fewer
   * messages) is template-independent (e.g. Qwen3 renders the last assistant turn
   * differently). Returns null when reuse is not possible.
   */
  private async prefixCache(messages: ChatMessage[], prompt: string, promptIds: BigInt64Array): Promise<{ cache: DynamicCache; tokens: number; built: boolean } | null> {
    if (this.device === 'webgpu' || !this.model || !this.tokenizer) return null;
    const last = messages.at(-1);
    if (!last || last.role !== 'user' || !last.content) return null;
    const cut = prompt.lastIndexOf(last.content);
    if (cut <= 0) return null;
    const prefixText = prompt.slice(0, cut);
    let built = false;
    // A cached prefix that is itself a prefix of the new one is reused as is: a
    // repair turn (request + rejected answer + feedback) must not evict the
    // system/few-shot cache that every normal request needs.
    if (!this.prefix || !prefixText.startsWith(this.prefix.text)) {
      this.prefix = null;
      const enc = this.encode(prefixText);
      const ids = enc.input_ids.data as BigInt64Array;
      const out = (await this.model.generate({
        ...enc,
        max_new_tokens: 1,
        do_sample: false,
        return_dict_in_generate: true,
      })) as unknown as { past_key_values: Record<string, Tensor> };
      const entries: Record<string, Tensor> = {};
      for (const [k, v] of Object.entries(out.past_key_values)) if (v instanceof Tensor) entries[k] = v;
      this.prefix = { text: prefixText, ids, entries };
      built = true;
    }
    const { ids, entries } = this.prefix;
    // Reuse only if the prefix tokens are exactly the first tokens of the full prompt.
    if (ids.length >= promptIds.length) return null;
    for (let i = 0; i < ids.length; i++) if (ids[i] !== promptIds[i]) return null;
    return { cache: new DynamicCache({ ...entries }), tokens: ids.length, built };
  }

  async generate(messages: ChatMessage[], options: GenerateOptions = {}): Promise<GenerationResult> {
    if (!this.tokenizer || !this.model) throw new Error('No model loaded');
    const tokenizer = this.tokenizer;
    const prefill = options.prefill ?? '';
    const prompt = this.renderPrompt(messages, prefill);
    // The chat template already contains the special tokens (BOS, role markers).
    const inputs = this.encode(prompt);
    const promptTokens = Number(inputs.input_ids.dims.at(-1) ?? 0);

    this.stopping.reset();
    const t0 = now();
    const reuse = options.reusePrefixCache === false ? null : await this.prefixCache(messages, prompt, inputs.input_ids.data as BigInt64Array);
    let firstTokenAt: number | null = null;
    let generatedTokens = 0;
    let text = prefill;
    let finish: FinishReason | null = null;

    const onAbort = () => { finish = 'aborted'; this.stopping.interrupt(); };
    if (options.signal?.aborted) onAbort();
    options.signal?.addEventListener('abort', onAbort, { once: true });

    const streamer = new TextStreamer(tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (chunk: string) => {
        text += chunk;
        options.onText?.(text);
        if (options.stopWhenJsonComplete && !finish && extractJsonObject(text)?.complete) {
          finish = 'json_complete';
          this.stopping.interrupt();
        }
      },
      token_callback_function: (tokens: bigint[]) => {
        firstTokenAt ??= now();
        generatedTokens += tokens.length;
        if (options.interruptFlag && Atomics.load(options.interruptFlag, 0) === 1 && !finish) onAbort();
      },
    });

    const maxNewTokens = options.maxNewTokens ?? 160;
    try {
      await this.model.generate({
        ...inputs,
        ...(reuse ? { past_key_values: reuse.cache } : {}),
        max_new_tokens: maxNewTokens,
        do_sample: false,
        streamer,
        stopping_criteria: this.stopping,
      });
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
    }
    const t1 = now();
    finish ??= generatedTokens >= maxNewTokens ? 'length' : 'eos';
    const decodeMs = firstTokenAt !== null ? t1 - firstTokenAt : 0;
    return {
      text,
      finishReason: finish,
      metrics: {
        promptTokens,
        cachedPromptTokens: reuse?.tokens ?? 0,
        prefixCacheBuilt: reuse?.built ?? false,
        generatedTokens,
        timeToFirstTokenMs: firstTokenAt !== null ? Math.round(firstTokenAt - t0) : null,
        totalMs: Math.round(t1 - t0),
        tokensPerSecond: decodeMs > 0 && generatedTokens > 1 ? +((generatedTokens - 1) / (decodeMs / 1000)).toFixed(2) : null,
      },
    };
  }

  interrupt(): void {
    this.stopping.interrupt();
  }

  async dispose(): Promise<void> {
    const model = this.model;
    this.model = null;
    this.tokenizer = null;
    this.spec = null;
    this.device = null;
    this.prefix = null;
    if (model) await model.dispose();
  }
}
