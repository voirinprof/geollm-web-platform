import { InstructionInterpreter, type InterpretationResult } from '../assistant/InstructionInterpreter';
import { runSelfTest, type SelfTestResult } from '../assistant/selfTest';
import type { CommandExecutor } from '../commands/CommandExecutor';
import type { ExecutionReport } from '../commands/Diagnostics';
import type { LanguageModelProvider, LoadMetrics, ModelDType, ModelSpec } from '../llm/LanguageModelProvider';
import { MOCK_MODEL, MockLanguageModelProvider } from '../llm/MockLanguageModelProvider';
import { MODEL_CATALOG } from '../llm/models';
import type { PromptBuilder } from '../llm/PromptBuilder';
import { TransformersProvider } from '../llm/TransformersProvider';
import { chooseBackend, detectWebGPU, type DevicePreference, type WebGPUSupport } from '../llm/webgpu';
import type { MapContextBuilder } from '../map/MapContextBuilder';
import { el } from './dom';
import { getLang, onLangChange, t, translateDom } from './i18n';
import { ms, renderReportParts } from './ReportView';

const INSTRUCTION_EXAMPLES = {
  // Each example is checked against the default model (scripts/check-examples.ts).
  fr: ['Affiche les parcs', 'Masque les bâtiments', 'Zoome sur les écoles', 'Combien y a-t-il d’écoles ?', 'Crée une zone tampon de 300 m autour des écoles', 'Quels parcs sont à moins de 400 m des écoles ?'],
  en: ['Show the parks', 'Hide the buildings', 'Zoom to the schools', 'How many schools are there?', 'Make a 300 m buffer around schools', 'Which parks are within 400 m of schools?'],
};

const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const AUTO_EXECUTE_KEY = 'geollm.autoExecute';

export interface ModelPanelDeps {
  executor: CommandExecutor;
  prompts: PromptBuilder;
  context: MapContextBuilder;
  /** Called when the user wants to send the proposed command to the JSON console. */
  onUseCommand: (json: string) => void;
  /** Model selected initially (e.g. from ?model= or ?llm=mock). */
  initialModelId?: string;
}

/**
 * Phase 2 "model lab": choose a model and a backend, load it (with progress),
 * then turn an instruction into a *validated* command. Nothing is executed
 * from here: the user explicitly sends the command to the JSON console.
 */
export class ModelPanel {
  private provider: LanguageModelProvider | null = null;
  private interpreter: InstructionInterpreter | null = null;
  private support: WebGPUSupport | null = null;
  private abort: AbortController | null = null;
  private lastLoad: LoadMetrics | null = null;
  private lastResult: InterpretationResult | null = null;
  /** Report of the automatic execution of the last interpreted command, if any. */
  private lastExecution: ExecutionReport | null = null;
  private readonly autoExecute = el('input', { type: 'checkbox', 'data-testid': 'auto-execute' });

  private readonly modelSelect = el('select', { 'data-testid': 'model-select' });
  private readonly deviceSelect = el('select', { 'data-testid': 'device-select' });
  private readonly gpuStatus = el('p', { class: 'muted small', 'data-testid': 'webgpu-status' });
  private readonly loadBtn = el('button', { type: 'button', class: 'btn', 'data-i18n': 'model.load', 'data-testid': 'model-load' });
  private readonly disposeBtn = el('button', { type: 'button', class: 'btn', 'data-i18n': 'model.dispose', 'data-testid': 'model-dispose' });
  private readonly progress = el('progress', { max: '1', value: '0', class: 'progress', hidden: '' });
  private readonly status = el('p', { class: 'model-state', 'data-testid': 'model-state', 'data-state': 'idle' });
  private readonly loadInfo = el('dl', { class: 'metrics', 'data-testid': 'load-metrics' });
  private readonly selfTestLine = el('p', { class: 'self-test', 'data-testid': 'self-test', hidden: '' });
  private lastSelfTest: SelfTestResult | null = null;
  private readonly instruction = el('textarea', { rows: '2', 'data-i18n-placeholder': 'model.instruction_placeholder', 'data-testid': 'instruction-input' });
  private readonly generateBtn = el('button', { type: 'button', class: 'btn primary', 'data-i18n': 'model.generate', 'data-testid': 'generate-btn', disabled: '' });
  private readonly stopBtn = el('button', { type: 'button', class: 'btn', 'data-i18n': 'model.stop', 'data-testid': 'stop-btn', disabled: '' });
  private readonly chips = el('div', { class: 'chips' });
  private readonly raw = el('pre', { class: 'json raw', 'data-testid': 'raw-output' });
  private readonly result = el('div', { class: 'report', 'data-testid': 'model-report' });
  private readonly genInfo = el('dl', { class: 'metrics', 'data-testid': 'generation-metrics' });
  private readonly promptPre = el('pre', { class: 'json small' });

  constructor(container: HTMLElement, private readonly deps: ModelPanelDeps) {
    this.renderModelOptions();
    this.modelSelect.value = deps.initialModelId ?? MODEL_CATALOG[0]!.id;
    for (const d of ['auto', 'webgpu', 'wasm']) this.deviceSelect.append(el('option', { value: d }, d === 'auto' ? 'Auto' : d === 'webgpu' ? 'WebGPU' : 'WASM (CPU)'));

    this.loadBtn.addEventListener('click', () => void this.load());
    this.disposeBtn.addEventListener('click', () => void this.dispose());
    this.generateBtn.addEventListener('click', () => void this.generate());
    this.stopBtn.addEventListener('click', () => this.abort?.abort());
    this.instruction.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !this.generateBtn.disabled) { e.preventDefault(); void this.generate(); }
    });

    const promptDetails = el('details', {}, el('summary', { 'data-i18n': 'model.prompt' }), this.promptPre);
    // Automatic mode (default): a valid command is executed right away; it is re-validated
    // against the current layers just before execution. Unchecked = Preview mode.
    this.autoExecute.checked = localStorage.getItem(AUTO_EXECUTE_KEY) !== 'false';
    this.autoExecute.addEventListener('change', () => localStorage.setItem(AUTO_EXECUTE_KEY, String(this.autoExecute.checked)));
    container.append(
      el('section', { class: 'model-panel' },
        el('h3', { class: 'section-title', 'data-i18n': 'model.title' }),
        el('div', { class: 'form-row' }, el('label', { 'data-i18n': 'model.model' }), this.modelSelect),
        el('div', { class: 'form-row' }, el('label', { 'data-i18n': 'model.device' }), this.deviceSelect),
        this.gpuStatus,
        el('div', { class: 'button-row' }, this.disposeBtn, this.loadBtn),
        this.progress,
        this.status,
        this.selfTestLine,
        this.loadInfo,
        el('label', { class: 'section-title', 'data-i18n': 'model.instruction' }),
        this.instruction,
        this.chips,
        el('label', { class: 'auto-exec' }, this.autoExecute, el('span', { 'data-i18n': 'model.auto_execute' })),
        el('div', { class: 'button-row' }, this.stopBtn, this.generateBtn),
        this.raw,
        this.genInfo,
        this.result,
        promptDetails,
      ),
    );
    this.renderChips();
    this.setState('idle');
    onLangChange(() => { this.renderModelOptions(); this.renderChips(); this.setState(this.state); this.renderLoad(); this.renderSelfTest(); this.renderResult(); });
    translateDom(container);
    void detectWebGPU().then((s) => { this.support = s; this.renderSupport(); });
  }

  private state = 'idle';

  private setState(state: string, detail = ''): void {
    this.state = state;
    this.status.dataset.state = state;
    this.status.textContent = t(`model.state.${state}`) + (detail ? ` — ${detail}` : '');
    const busy = state === 'loading' || state === 'generating' || state === 'testing' || state === 'executing';
    this.loadBtn.disabled = busy;
    this.modelSelect.disabled = busy;
    this.deviceSelect.disabled = busy;
    this.disposeBtn.disabled = busy || !this.provider;
    this.generateBtn.disabled = state !== 'ready';
    this.stopBtn.disabled = state !== 'generating';
  }

  private renderSupport(): void {
    const s = this.support;
    if (!s) return;
    this.gpuStatus.textContent = s.available
      ? t(s.fallbackAdapter ? 'model.webgpu_software' : 'model.webgpu_yes', { adapter: s.adapter ?? '?', f16: s.shaderF16 ? 'shader-f16' : 'no shader-f16' })
      : t('model.webgpu_no', { reason: s.reason ?? '' });
  }

  /** Model list with the measured quality tag, re-rendered on language change. */
  private renderModelOptions(): void {
    const selected = this.modelSelect.value;
    this.modelSelect.replaceChildren(
      ...[...MODEL_CATALOG, MOCK_MODEL].map((m) => {
        const tag = m.quality ? ` — ${t(`model.quality.${m.quality.level}`, { exact: m.quality.exactMatch })}` : '';
        return el('option', { value: m.id }, `${m.label} · ${m.parameters}${tag}`);
      }),
    );
    if (selected) this.modelSelect.value = selected;
  }

  private renderChips(): void {
    this.chips.replaceChildren(
      ...INSTRUCTION_EXAMPLES[getLang()].map((text) => {
        const b = el('button', { type: 'button', class: 'chip' }, text);
        b.addEventListener('click', () => { this.instruction.value = text; void this.run(); });
        return b;
      }),
    );
  }

  private selectedModel(): ModelSpec {
    const id = this.modelSelect.value;
    return id === MOCK_MODEL.id ? MOCK_MODEL : MODEL_CATALOG.find((m) => m.id === id)!;
  }

  async load(): Promise<void> {
    await this.dispose();
    const model = this.selectedModel();
    const support = this.support ?? (this.support = await detectWebGPU());
    const backend = chooseBackend(model, this.deviceSelect.value as DevicePreference, support);
    // Experiments: ?dtype=q8|int8|q4|fp16… overrides the quantization (must exist in the repo's onnx/ folder).
    const dtypeOverride = new URLSearchParams(location.search).get('dtype');
    if (dtypeOverride && /^(q4|q4f16|q8|int8|uint8|fp16|fp32)$/.test(dtypeOverride)) backend.dtype = dtypeOverride as ModelDType;
    this.provider = model.id === MOCK_MODEL.id ? new MockLanguageModelProvider(undefined, 8) : new TransformersProvider();
    this.interpreter = new InstructionInterpreter(this.provider, this.deps.prompts, this.deps.context, this.deps.executor);
    this.progress.hidden = false;
    this.progress.removeAttribute('value');
    this.setState('loading', `${backend.device}/${backend.dtype}${backend.fallback ? ` (${t('model.fallback')})` : ''}`);
    try {
      this.lastLoad = await this.provider.load({
        model,
        device: backend.device,
        dtype: backend.dtype,
        onProgress: (p) => {
          if (p.phase === 'files' && p.totalBytes) {
            this.progress.max = p.totalBytes;
            this.progress.value = p.loadedBytes;
            this.status.textContent = `${t('model.state.loading')} — ${mb(p.loadedBytes)} / ${mb(p.totalBytes)}`;
          } else if (p.phase === 'init') {
            this.progress.removeAttribute('value');
            this.status.textContent = t('model.initializing');
          }
        },
      });
      this.progress.hidden = true;
      this.renderLoad();
      // Self-test: detects backends producing degenerate output; also warms the prefix cache.
      this.setState('testing');
      this.lastSelfTest = await runSelfTest(this.interpreter, this.deps.context.build('en').layers.some((l) => l.id === 'schools'));
      this.renderSelfTest();
      this.setState('ready');
    } catch (err) {
      this.progress.hidden = true;
      const message = (err as Error).message ?? String(err);
      // ONNX Runtime reports allocation failures during session creation as std::bad_alloc.
      const outOfMemory = /bad_alloc|out of memory|Array buffer allocation failed/i.test(message);
      this.setState('error', outOfMemory ? `${t('model.error_memory')} (${message})` : message);
      this.provider = null;
      this.interpreter = null;
    }
  }

  private renderSelfTest(): void {
    const r = this.lastSelfTest;
    this.selfTestLine.hidden = !r;
    if (!r) return;
    this.selfTestLine.dataset.result = r.passed ? 'passed' : 'failed';
    this.selfTestLine.textContent = r.passed
      ? t('model.selftest_ok', { ms: Math.round(r.durationMs) })
      : t(r.failure === 'wrong_answer' ? 'model.selftest_wrong' : 'model.selftest_failed', { raw: r.raw.replace(/\s+/g, ' ').slice(0, 120) });
  }

  private renderLoad(): void {
    const m = this.lastLoad;
    const model = this.provider?.model;
    if (!m || !model) { this.loadInfo.replaceChildren(); return; }
    const rows: Array<[string, string]> = [
      [t('metric.model'), `${model.label} (${model.repo})`],
      [t('metric.parameters'), model.parameters],
      [t('metric.backend'), `${m.device} · ${m.dtype}`],
      [t('metric.files'), m.filesBytes ? mb(m.filesBytes) : '—'],
      [t('metric.cached'), m.cachedBeforeLoad === null ? '—' : m.cachedBeforeLoad ? t('yes') : t('no')],
      [t('metric.files_time'), ms(m.filesMs)],
      [t('metric.init_time'), ms(m.initMs)],
    ];
    this.loadInfo.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
  }

  /** One-click flow: load the selected model if needed, then interpret (and execute in automatic mode). */
  async run(): Promise<void> {
    if (this.state === 'loading' || this.state === 'testing' || this.state === 'generating') return;
    if (!this.interpreter) await this.load();
    if (this.state === 'ready') await this.generate();
  }

  async generate(): Promise<void> {
    if (!this.interpreter) return;
    this.lastExecution = null;
    this.abort = new AbortController();
    this.raw.textContent = '';
    this.result.replaceChildren();
    this.genInfo.replaceChildren();
    this.setState('generating');
    try {
      this.lastResult = await this.interpreter.interpret(this.instruction.value, {
        signal: this.abort.signal,
        onText: (text) => { this.raw.textContent = text; },
      });
    } finally {
      this.abort = null;
    }
    const r = this.lastResult;
    if (this.autoExecute.checked && r?.report?.status === 'validated' && r.report.command) {
      this.setState('executing');
      this.lastExecution = await this.deps.executor.run(JSON.stringify(r.report.command), { source: 'model', instruction: r.instruction, allowedLayers: r.prompt?.layers });
    }
    this.setState(this.provider ? 'ready' : 'idle');
    this.renderResult();
  }

  private renderResult(): void {
    const r = this.lastResult;
    if (!r) return;
    this.raw.textContent = r.generation?.text ?? '';
    this.promptPre.textContent = r.prompt
      ? [
          ...r.prompt.messages,
          ...(r.repair ? [{ role: 'assistant', content: r.repair.firstGeneration.text }, { role: 'user', content: r.repair.feedback }] : []),
        ].map((m) => `### ${m.role}\n${m.content}`).join('\n\n') + `\n\n### assistant (prefill)\n${r.prompt.prefill}`
      : '';
    const g = r.generation?.metrics;
    const rows: Array<[string, string]> = [
      [t('metric.prompt_tokens'), g ? `${g.promptTokens}${g.cachedPromptTokens ? ` (${t('metric.cached_tokens', { n: g.cachedPromptTokens })}${g.prefixCacheBuilt ? `, ${t('metric.cache_built')}` : ''})` : ''}` : '—'],
      [t('metric.ttft'), ms(g?.timeToFirstTokenMs)],
      [t('metric.generated_tokens'), String(g?.generatedTokens ?? '—')],
      [t('metric.tps'), g?.tokensPerSecond != null ? g.tokensPerSecond.toFixed(1) : '—'],
      [t('metric.inference'), ms(r.timings.inferenceMs)],
      [t('metric.validation'), ms(r.timings.validationMs)],
      ...(this.lastExecution ? [[t('metric.geoprocessing'), ms(this.lastExecution.timings.executeMs)] as [string, string]] : []),
      [t('metric.total'), ms(r.timings.totalMs + (this.lastExecution?.timings.totalMs ?? 0))],
      [t('metric.finish'), r.generation?.finishReason ?? r.outcome],
    ];
    this.genInfo.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));

    const parts: Node[] = [];
    if (r.prompt) {
      parts.push(el('p', { class: 'notes', 'data-testid': 'model-layers' },
        t('model.layers_given', { layers: r.prompt.layers.join(', ') || t('model.layers_none') })));
    }
    if (r.repair) {
      parts.push(el('p', { class: 'notes', 'data-testid': 'model-repair' },
        t('model.repaired', { first: r.repair.firstGeneration.text.slice(0, 200) })));
    }
    if (r.outcome === 'command' && this.lastExecution) {
      parts.push(...renderReportParts(this.lastExecution, 'model-report'));
    } else if (r.outcome === 'command' && r.report) {
      parts.push(...renderReportParts(r.report, 'model-report'));
      if (r.report.status === 'validated' && r.report.command) {
        const use = el('button', { type: 'button', class: 'btn small', 'data-testid': 'use-command' }, t('model.use_command'));
        const json = JSON.stringify(r.report.command, null, 2);
        use.addEventListener('click', () => this.deps.onUseCommand(json));
        parts.push(use);
      }
    } else {
      parts.push(el('p', { class: r.outcome === 'unsupported' ? 'notes' : 'error', 'data-testid': 'model-outcome', 'data-outcome': r.outcome },
        t(`model.outcome.${r.outcome}`) + (r.error ? ` — ${r.error}` : '')));
    }
    this.result.replaceChildren(...parts);
  }

  /** Current interpreter and load metrics (debug / in-browser evaluation). */
  get session(): { interpreter: InstructionInterpreter; load: LoadMetrics | null; model: ModelSpec | null } | null {
    return this.interpreter ? { interpreter: this.interpreter, load: this.lastLoad, model: this.provider?.model ?? null } : null;
  }

  async dispose(): Promise<void> {
    this.abort?.abort();
    const p = this.provider;
    this.provider = null;
    this.interpreter = null;
    this.lastLoad = null;
    this.lastSelfTest = null;
    this.lastExecution = null;
    this.renderLoad();
    this.renderSelfTest();
    if (p) await p.dispose();
    this.setState('idle');
  }
}
