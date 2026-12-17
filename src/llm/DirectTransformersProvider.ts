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
import { configureTransformers, TransformersEngine, type EngineConfig } from './TransformersEngine';

/**
 * Runs Transformers.js in the current thread. Used for Node evaluation
 * (scripts/eval-models.ts). In the browser, prefer TransformersProvider (worker).
 */
export class DirectTransformersProvider implements LanguageModelProvider {
  readonly kind = 'transformers-direct';
  status: ProviderStatus = 'idle';
  private readonly engine = new TransformersEngine();

  constructor(config: EngineConfig = {}) {
    configureTransformers(config);
  }

  get model(): ModelSpec | null {
    return this.engine.loadedModel;
  }

  /** Exact prompt string (chat template applied) — for inspection and token counting. */
  renderPrompt(messages: ChatMessage[], prefill = ''): string {
    return this.engine.renderPrompt(messages, prefill);
  }

  async load(options: LoadOptions): Promise<LoadMetrics> {
    this.status = 'loading';
    try {
      const m = await this.engine.load(options.model, options.device, options.onProgress, options.dtype);
      this.status = 'ready';
      return m;
    } catch (err) {
      this.status = 'error';
      throw err;
    }
  }

  async generate(messages: ChatMessage[], options?: GenerateOptions): Promise<GenerationResult> {
    if (this.status !== 'ready') throw new Error(`Model not ready (status: ${this.status})`);
    this.status = 'generating';
    try {
      return await this.engine.generate(messages, options);
    } finally {
      this.status = 'ready';
    }
  }

  async dispose(): Promise<void> {
    await this.engine.dispose();
    this.status = 'disposed';
  }
}
