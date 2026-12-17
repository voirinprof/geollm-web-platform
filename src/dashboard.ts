/** Local development dashboard: renders docs/status.json (kept up to date at each phase). */
import status from '../docs/status.json';
import { el } from './ui/dom';

interface Task { title: string; status: string }
interface Phase { id: number; title: string; status: string; tasks: Task[] }

const root = document.getElementById('root')!;
const phases = status.phases as Phase[];
const all = phases.flatMap((p) => p.tasks);
const done = all.filter((t) => t.status === 'done').length;

root.append(
  el('p', {}, `Updated ${status.updated} · current phase: ${status.current_phase} · ${done}/${all.length} planned tasks done`),
  el('div', { class: 'bar' }, el('div', { style: `width:${all.length ? (100 * done) / all.length : 0}%` })),
  el('div', { class: 'tests' },
    ...Object.entries(status.tests).map(([k, v]) =>
      el('div', {}, el('strong', {}, `${k} tests`), ` ${v.passed} passed · ${v.failed} failed `, el('code', {}, v.command)))),
  ...phases.map((p) =>
    el('section', { class: 'phase' },
      el('h2', {}, `Phase ${p.id} — ${p.title}`, el('span', { class: `badge ${p.status}` }, p.status.replace('_', ' '))),
      p.tasks.length ? el('ul', {}, ...p.tasks.map((t) => el('li', { class: t.status }, t.title))) : null)),
  el('section', { class: 'phase' }, el('h2', {}, 'Known issues'), el('ul', {}, ...status.issues.map((i) => el('li', {}, i)))),
);
