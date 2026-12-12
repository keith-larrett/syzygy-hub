// Sections that arrive in later phases. Each says what it will do and when.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { SECTIONS } from '../ui/shell.js';

const ABOUT = {
  today: 'Your day at a glance: the running clock, the current block, next tasks and jobs that need a look.',
  calendar: 'Day and week time blocking with drag, resize, push-later, duplicate and copy to tomorrow, synced two ways with your Google Calendar.',
  tasks: 'Every Todoist project, including personal ones, with tasks tied to jobs and phases.',
  inventory: 'Wood, finishes and hardware with weighted average cost, low-stock alerts and pull to job.',
  schedule: 'The Gantt view, built from job phases, replacing the old Gantt app.',
  profit: 'Every open job\'s running profit and projected rate, plus job profit detail.',
  time: 'Clock in and out by job and phase, timesheets, and your TSheets history.',
  equipment: 'Machines, purchase prices, maintenance schedules and logs.',
  reports: 'Plain-language monthly, year-end and end-of-job reports, and the shop-rate report.',
  estimates: 'Estimates built from similar past jobs. A later phase.',
};
const WHEN = { 2: 'Phase 2 · from about 11 January', 3: 'Phase 3 · from about 25 January', 4: 'Phase 4 · from about 8 February', 5: 'Phase 5 · from about 1 March' };

export function renderPlaceholder(root, sectionId) {
  const s = SECTIONS.find((x) => x.id === sectionId);
  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', s.later ? 'Later' : WHEN[s.phase] || ''), h('h1', s.label))),
    h('div.card.empty',
      h('div', { style: { color: 'var(--brass)', marginBottom: '12px' } }, icon(s.icon, { size: 40 })),
      h('h2', 'Coming soon'),
      h('p', ABOUT[sectionId] || ''),
      h('a.btn', { href: '#/jobs' }, 'Go to Jobs')));
}

export function renderMore(root) {
  const items = SECTIONS.filter((s) => !s.sep && !['today', 'calendar', 'tasks', 'jobs'].includes(s.id));
  root.append(h('div.card', items.map((s, i) => h('a', {
    href: `#/${s.id}`,
    style: { display: 'flex', alignItems: 'center', gap: '14px', minHeight: '56px', padding: '0 16px', textDecoration: 'none', color: 'var(--ink)', borderTop: i ? '1px solid var(--line)' : '0' },
  }, icon(s.icon), h('span', { style: { flex: 1 } }, s.label), s.phase || s.later ? h('span.muted', { style: { fontSize: '12.5px' } }, s.later ? 'Later' : `Phase ${s.phase}`) : null, icon('chevronRight')))));
}
