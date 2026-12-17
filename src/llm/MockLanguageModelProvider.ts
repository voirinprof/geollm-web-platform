import { normalizeLabel } from '../map/LayerResolver';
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

export const MOCK_MODEL: ModelSpec = {
  id: 'mock',
  label: 'Mock (predefined answers)',
  repo: 'none',
  parameters: '0',
  dtype: { webgpu: 'fp32', wasm: 'fp32', cpu: 'fp32' },
  license: 'n/a',
  notes: 'Deterministic answers for tests and offline demos; no download.',
};

export interface MockRule {
  /** Matched against the last user message (normalized: lowercase, no accents). */
  match: RegExp | string;
  /** Raw model output to return (may be invalid on purpose). */
  response: string;
}

/** Default rules covering the Phase 1 tools (French and English). */
export const DEFAULT_MOCK_RULES: MockRule[] = [
  // Most specific rules first: the first matching rule wins.
  { match: /(parc|park).*400.*(ecole|school)/, response: '{"operation":"select_within_distance","parameters":{"source_layer":"parks","reference_layer":"schools","distance":400,"unit":"meters"}}' },
  { match: /(tampon|buffer).*300.*(ecole|school)/, response: '{"operation":"buffer","parameters":{"layer":"schools","distance":300,"unit":"meters"}}' },
  { match: /(zoom).*(ecole|school)/, response: '{"operation":"zoom_to_layer","parameters":{"layer":"schools"}}' },
  { match: /(parc|park).*500.*(ecole|school)/, response: '{"operation":"select_within_distance","parameters":{"source_layer":"parks","reference_layer":"schools","distance":500,"unit":"meters"}}' },
  { match: /(tampon|buffer).*200.*(batiment|building)/, response: '{"operation":"buffer","parameters":{"layer":"buildings","distance":200,"unit":"meters"}}' },
  { match: /(affiche|montre|show|display).*(ecole|school)/, response: '{"operation":"show_layer","parameters":{"layer":"schools"}}' },
  { match: /(affiche|montre|show|display).*(parc|park)/, response: '{"operation":"show_layer","parameters":{"layer":"parks"}}' },
  { match: /(masque|cache|hide).*(batiment|building)/, response: '{"operation":"hide_layer","parameters":{"layer":"buildings"}}' },
  { match: /(zoom).*(parc|park)/, response: '{"operation":"zoom_to_layer","parameters":{"layer":"parks"}}' },
  { match: /(compte|combien|count|how many).*(ecole|school)/, response: '{"operation":"count_features","parameters":{"layer":"schools"}}' },
  { match: /(hopita|hospital)/, response: '{"operation":"show_layer","parameters":{"layer":"hospitals"}}' },
];

const UNSUPPORTED = '{"operation":"unsupported","parameters":{}}';

const delay = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

/**
 * Deterministic provider: answers from rules, streams the answer in small
 * chunks, supports prefill (the prefill is assumed to be a prefix of the answer)
 * and cancellation. Lets the whole pipeline be tested without any download.
 */
export class MockLanguageModelProvider implements LanguageModelProvider {
  readonly kind = 'mock';
  status: ProviderStatus = 'idle';
  model: ModelSpec | null = null;
  /** Messages received by the last generate() call (for assertions). */
  lastMessages: ChatMessage[] = [];

  constructor(
    private readonly rules: MockRule[] = DEFAULT_MOCK_RULES,
    private readonly chunkDelayMs = 0,
  ) {}

  async load(options: LoadOptions): Promise<LoadMetrics> {
    this.status = 'loading';
    options.onProgress?.({ phase: 'files', loadedBytes: 1, totalBytes: 1 });
    this.model = MOCK_MODEL;
    this.status = 'ready';
    return {
      modelId: MOCK_MODEL.id, device: options.device, dtype: 'fp32',
      filesBytes: 0, cachedBeforeLoad: null, filesMs: 0, initMs: 0, totalMs: 0,
    };
  }

  async generate(messages: ChatMessage[], options: GenerateOptions = {}): Promise<GenerationResult> {
    if (this.status !== 'ready') throw new Error(`Model not ready (status: ${this.status})`);
    this.status = 'generating';
    this.lastMessages = messages;
    const t0 = performance.now();
    const user = normalizeLabel([...messages].reverse().find((m) => m.role === 'user')?.content ?? '');
    const rule = this.rules.find((r) => (typeof r.match === 'string' ? user.includes(r.match) : r.match.test(user)));
    const answer = rule?.response ?? UNSUPPORTED;
    const prefill = options.prefill ?? '';
    let text = answer.startsWith(prefill) ? prefill : '';
    const rest = answer.slice(text.length);
    let tokens = 0;
    let finish: GenerationResult['finishReason'] = 'eos';
    for (let i = 0; i < rest.length; i += 4) {
      if (options.signal?.aborted) { finish = 'aborted'; break; }
      if (options.maxNewTokens !== undefined && tokens >= options.maxNewTokens) { finish = 'length'; break; }
      text += rest.slice(i, i + 4);
      tokens++;
      options.onText?.(text);
      if (this.chunkDelayMs) await delay(this.chunkDelayMs, options.signal);
    }
    this.status = 'ready';
    const totalMs = Math.round(performance.now() - t0);
    return {
      text,
      finishReason: finish,
      metrics: { promptTokens: 0, generatedTokens: tokens, timeToFirstTokenMs: 0, totalMs, tokensPerSecond: null },
    };
  }

  async dispose(): Promise<void> {
    this.model = null;
    this.status = 'disposed';
  }
}
