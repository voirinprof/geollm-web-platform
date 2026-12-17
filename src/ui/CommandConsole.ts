import type { CommandExecutor } from '../commands/CommandExecutor';
import type { ExecutionReport } from '../commands/Diagnostics';
import type { MapContextBuilder } from '../map/MapContextBuilder';
import type { ToolRegistry } from '../tools/ToolRegistry';
import { el } from './dom';
import { getLang, onLangChange, t, translateDom } from './i18n';
import { COMMAND_EXAMPLES } from './examples';
import { renderReportParts } from './ReportView';


/**
 * Right panel (Phase 1): manual JSON command console. In Phase 3 the same
 * pipeline will receive model output instead of typed JSON.
 */
export class CommandConsole {
  private readonly input: HTMLTextAreaElement;
  private readonly output: HTMLElement;
  private readonly history: HTMLElement;
  private readonly examples: HTMLElement;
  private readonly contextPre: HTMLElement;
  private readonly toolsPre: HTMLElement;
  private lastReport: ExecutionReport | undefined;

  constructor(
    container: HTMLElement,
    private readonly executor: CommandExecutor,
    private readonly registry: ToolRegistry,
    private readonly contextBuilder: MapContextBuilder,
  ) {
    this.input = el('textarea', {
      id: 'command-input',
      rows: '7',
      spellcheck: 'false',
      'data-i18n-placeholder': 'console.placeholder',
      'data-testid': 'command-input',
    });
    const validateBtn = el('button', { type: 'button', class: 'btn', 'data-i18n': 'console.validate', 'data-testid': 'validate-btn' });
    const executeBtn = el('button', { type: 'button', class: 'btn primary', 'data-i18n': 'console.execute', 'data-testid': 'execute-btn' });
    validateBtn.addEventListener('click', () => void this.run(true));
    executeBtn.addEventListener('click', () => void this.run(false));
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void this.run(false);
    });

    this.examples = el('div', { class: 'examples' });
    this.output = el('div', { class: 'report', 'data-testid': 'report', 'aria-live': 'polite' });
    this.history = el('ol', { class: 'history', 'data-testid': 'history' });
    this.contextPre = el('pre', { class: 'json small' });
    this.toolsPre = el('pre', { class: 'json small' });

    const exportBtn = el('button', { type: 'button', class: 'btn small', 'data-i18n': 'console.export' });
    exportBtn.addEventListener('click', () => this.exportDiagnostics());

    const contextDetails = el('details', {}, el('summary', { 'data-i18n': 'console.context' }), this.contextPre);
    contextDetails.addEventListener('toggle', () => this.refreshContext());
    const toolsDetails = el('details', {}, el('summary', { 'data-i18n': 'console.tools' }), this.toolsPre);
    toolsDetails.addEventListener('toggle', () => this.refreshTools());

    container.append(
      el('p', { class: 'model-status', 'data-i18n': 'model.status', 'data-testid': 'model-status' }),
      el('label', { for: 'command-input', class: 'section-title', 'data-i18n': 'console.title' }),
      this.input,
      el('div', { class: 'button-row' }, validateBtn, executeBtn),
      this.output,
      this.examples,
      el('h3', { class: 'section-title', 'data-i18n': 'console.history' }),
      this.history,
      exportBtn,
      contextDetails,
      toolsDetails,
    );

    this.renderExamples();
    this.renderHistory();
    executor.log.subscribe(() => this.renderHistory());
    onLangChange(() => {
      this.renderExamples();
      this.renderHistory();
      if (this.lastReport) this.renderReport(this.lastReport);
      this.refreshContext();
      this.refreshTools();
    });
    translateDom(container);
  }

  private async run(dryRun: boolean): Promise<void> {
    const report = await this.executor.run(this.input.value, { source: 'manual', dryRun });
    this.lastReport = report;
    this.renderReport(report);
    this.renderHistory();
    this.refreshContext();
  }

  private renderExamples(): void {
    const lang = getLang();
    const make = (invalid: boolean) =>
      COMMAND_EXAMPLES.filter((e) => !!e.invalid === invalid).map((ex) => {
        const b = el('button', { type: 'button', class: `chip${invalid ? ' invalid' : ''}` }, ex.label[lang]);
        b.addEventListener('click', () => {
          this.input.value = JSON.stringify(ex.command, null, 2);
          this.input.focus();
        });
        return b;
      });
    this.examples.replaceChildren(
      el('h3', { class: 'section-title' }, t('console.examples')),
      el('div', { class: 'chips', 'data-testid': 'examples' }, ...make(false)),
      el('h3', { class: 'section-title' }, t('console.examples_invalid')),
      el('div', { class: 'chips' }, ...make(true)),
    );
  }

  private renderReport(r: ExecutionReport): void {
    this.output.replaceChildren(...renderReportParts(r));
  }

  /** Puts a command into the editor (e.g. a command proposed by the model). */
  setInput(text: string): void {
    this.input.value = text;
    this.input.scrollIntoView({ block: 'nearest' });
    this.input.focus();
  }

  private renderHistory(): void {
    const reports = this.executor.log.list();
    if (!reports.length) {
      this.history.replaceChildren(el('li', { class: 'muted' }, t('console.empty_history')));
      return;
    }
    this.history.replaceChildren(
      ...reports.slice(0, 20).map((r) => {
        const label = r.command?.operation ?? (r.parse.ok ? String((r.parse.value as { operation?: unknown })?.operation ?? '?') : '—');
        const li = el('li', { class: `status-${r.status}` },
          el('span', { class: 'hist-op' }, `#${r.id} ${label}`),
          el('span', { class: 'hist-status' }, t(`status.${r.status}`)));
        li.addEventListener('click', () => { this.lastReport = r; this.renderReport(r); });
        return li;
      }),
    );
  }

  private refreshContext(): void {
    this.contextPre.textContent = JSON.stringify(this.contextBuilder.build(getLang()), null, 2);
  }

  private refreshTools(): void {
    this.toolsPre.textContent = JSON.stringify(this.registry.describeForModel(getLang()), null, 2);
  }

  private exportDiagnostics(): void {
    const blob = new Blob([JSON.stringify(this.executor.log.toJSON(), null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `geollm-diagnostics-${Date.now()}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
