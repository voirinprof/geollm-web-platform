import type { ExecutionReport } from '../commands/Diagnostics';
import type { Message } from '../tools/types';
import { el } from './dom';
import { t } from './i18n';

const fmt = (m: Message) => t(m.key, m.params);
export const ms = (v: number | undefined | null) => (v == null ? '—' : `${v.toFixed(v < 100 ? 2 : 0)} ms`);

/** Renders a parse/validation/execution report (all text via textContent). */
export function renderReportParts(r: ExecutionReport, testPrefix = 'report'): Node[] {
  const parts: Node[] = [
    el('div', { class: `status status-${r.status}`, 'data-testid': `${testPrefix}-status`, 'data-status': r.status }, t(`status.${r.status}`)),
  ];
  if (r.error) parts.push(el('p', { class: 'error' }, fmt(r.error)));
  if (r.result) {
    parts.push(el('p', { class: 'result', 'data-testid': `${testPrefix}-result` }, fmt(r.result.summary)));
  }
  const notes: Message[] = [];
  if (r.parse.ok && r.parse.extracted) notes.push({ key: 'note.extracted' });
  if (r.parse.ok && r.parse.repaired) notes.push({ key: 'note.repaired' });
  notes.push(...(r.validation?.notes ?? []));
  if (r.validation?.issues.length) {
    parts.push(
      el('h4', {}, t('report.issues')),
      el('ul', { class: 'issues' }, ...r.validation.issues.map((i) => el('li', {}, `[${i.stage}] ${fmt(i)}`))),
    );
  }
  if (notes.length) parts.push(el('h4', {}, t('report.notes')), el('ul', { class: 'notes' }, ...notes.map((n) => el('li', {}, fmt(n)))));
  if (r.command) {
    parts.push(el('h4', {}, t('report.command')), el('pre', { class: 'json', 'data-testid': `${testPrefix}-command` }, JSON.stringify(r.command, null, 2)));
  }
  const tm = r.timings;
  parts.push(
    el('p', { class: 'timings' },
      `${t('report.timings')}: ${t('timing.parse')} ${ms(tm.parseMs)} · ${t('timing.validate')} ${ms(tm.validateMs)} · ` +
      `${t('timing.execute')} ${ms(tm.executeMs)} · ${t('timing.total')} ${ms(tm.totalMs)}`),
  );
  return parts;
}
