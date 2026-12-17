import type {
  ChatMessage,
  GenerateOptions,
  GenerationResult,
  LanguageModelProvider,
  LoadMetrics,
  LoadOptions,
  ModelSpec,
  ProviderStatus,
} from './LanguageModelProvider';
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import type { EngineConfig } from './TransformersEngine';
import type { WorkerRequest, WorkerResponse } from './workerProtocol';

interface Pending {
  resolve: (v: never) => void;
  reject: (e: Error) => void;
  onProgress?: LoadOptions['onProgress'];
  onText?: GenerateOptions['onText'];
}

/**
 * Self-hosted ONNX Runtime WASM runtime: Vite emits these files with the app
 * (hashed URLs), so no executable code is fetched from a third-party CDN.
 * The onnxruntime-web version is pinned to the one Transformers.js expects
 * (checked by tests/unit/dependencies.test.ts).
 */
export function defaultEngineConfig(): EngineConfig {
  return {
    wasmPaths: {
      mjs: new URL(ortMjsUrl, location.href).href,
      wasm: new URL(ortWasmUrl, location.href).href,
    },
  };
}

/**
 * Browser provider: Transformers.js runs inside LLMWorker. Cancellation is
 * cooperative (the worker interrupts generation at the next token).
 */
export class TransformersProvider implements LanguageModelProvider {
  readonly kind = 'transformers-worker';
  status: ProviderStatus = 'idle';
  model: ModelSpec | null = null;
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly config: EngineConfig = defaultEngineConfig()) {}

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./LLMWorker.ts', import.meta.url), { type: 'module', name: 'geollm-llm' });
    worker.addEventListener('message', (e: MessageEvent<WorkerResponse>) => this.onMessage(e.data));
    worker.addEventListener('error', (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'Worker error'));
      this.pending.clear();
      this.status = 'error';
    });
    this.worker = worker;
    return worker;
  }

  private onMessage(msg: WorkerResponse): void {
    const p = this.pending.get(msg.id);
    if (!p) return;
    switch (msg.type) {
      case 'progress': p.onProgress?.(msg.progress); break;
      case 'text': p.onText?.(msg.text); break;
      case 'loaded': this.pending.delete(msg.id); p.resolve(msg.metrics as never); break;
      case 'generated': this.pending.delete(msg.id); p.resolve(msg.result as never); break;
      case 'disposed': this.pending.delete(msg.id); p.resolve(undefined as never); break;
      case 'error': this.pending.delete(msg.id); p.reject(new Error(msg.message)); break;
    }
  }

  private request<T>(req: WorkerRequest & { id: number }, hooks: Omit<Pending, 'resolve' | 'reject'> = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.set(req.id, { resolve: resolve as (v: never) => void, reject, ...hooks });
      this.ensureWorker().postMessage(req);
    });
  }

  async load(options: LoadOptions): Promise<LoadMetrics> {
    this.status = 'loading';
    try {
      const metrics = await this.request<LoadMetrics>(
        { type: 'load', id: this.nextId++, model: options.model, device: options.device, dtype: options.dtype, config: this.config },
        { onProgress: options.onProgress },
      );
      this.model = options.model;
      this.status = 'ready';
      return metrics;
    } catch (err) {
      this.status = 'error';
      throw err;
    }
  }

  async generate(messages: ChatMessage[], options: GenerateOptions = {}): Promise<GenerationResult> {
    if (this.status !== 'ready') throw new Error(`Model not ready (status: ${this.status})`);
    const { signal, onText, ...rest } = options;
    this.status = 'generating';
    // A busy worker only reads messages between generations, so cancellation goes
    // through shared memory when the page is cross-origin isolated.
    const flag = typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated
      ? new Int32Array(new SharedArrayBuffer(4))
      : undefined;
    const onAbort = () => {
      if (flag) Atomics.store(flag, 0, 1);
      this.worker?.postMessage({ type: 'interrupt' } satisfies WorkerRequest);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await this.request<GenerationResult>(
        { type: 'generate', id: this.nextId++, messages, options: { ...rest, interruptFlag: flag } },
        { onText },
      );
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (this.status === 'generating') this.status = 'ready';
    }
  }

  /** Releases the model in the worker, then terminates the worker (frees WASM/GPU memory). */
  async dispose(): Promise<void> {
    if (this.worker) {
      try {
        await this.request<void>({ type: 'dispose', id: this.nextId++ });
      } finally {
        this.worker.terminate();
        this.worker = null;
      }
    }
    this.model = null;
    this.status = 'disposed';
  }
}
