// Jobs list (screens/19-JobsListLaptop.png).
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money } from '../lib/format.js';
import * as store from '../data/store.js';
import { JOB_STATUSES, OPEN_STATUSES, statusRank, workTypeLabel } from '../lib/job-lists.js';
import { rateChip, jobStatusChip, jobTypeText, profitText, hoursBar } from '../ui/bits.js';
import { navigate } from '../lib/router.js';

// Remembered between visits in this session.
const view = { filter: 'open', type: '', sort: 'start', q: '', limit: 100 };

const typeRank = (j) => { const i = store.settings().workTypes.findIndex((t) => t.id === j.jobType); return i < 0 ? 99 : i; };
const SORTS = {
  start: { label: 'Start date', fn: (a, b) => (b.job.startDate || b.job.createdAt || '').localeCompare(a.job.startDate || a.job.createdAt || '') },
  profit: { label: 'Running profit', fn: (a, b) => (a.p.runningProfitCents ?? Infinity) - (b.p.runningProfitCents ?? Infinity) },
  rate: { label: 'Projected rate', fn: (a, b) => (a.p.projectedRate ?? Infinity) - (b.p.projectedRate ?? Infinity) },
  type: { label: 'Job type', fn: (a, b) => typeRank(a.job) - typeRank(b.job) || SORTS.start.fn(a, b) },
  status: { label: 'Status', fn: (a, b) => statusRank(a.job.status) - statusRank(b.job.status) || SORTS.start.fn(a, b) },
  name: { label: 'Name', fn: (a, b) => a.job.name.localeCompare(b.job.name) },
};

export function renderJobs(root) {
  const all = store.jobs().map((job) => ({ job, client: store.client(job.clientId), p: store.profitFor(job) }));
  const counts = Object.fromEntries(JOB_STATUSES.map((s) => [s.id, 0]));
  for (const r of all) counts[r.job.status] = (counts[r.job.status] || 0) + 1;
  const openCount = all.filter((r) => OPEN_STATUSES.has(r.job.status)).length;

  const types = store.settings().workTypes;
  const q = view.q.trim().toLowerCase();
  let rows = all.filter((r) => view.filter === 'open' ? OPEN_STATUSES.has(r.job.status) : view.filter === 'all' ? true : r.job.status === view.filter);
  if (view.type) rows = rows.filter((r) => (r.job.jobType || 'none') === view.type);
  if (q) rows = rows.filter((r) => [r.job.name, r.job.legacyName, workTypeLabel(r.job.jobType, types), r.client?.name].some((v) => v?.toLowerCase().includes(q)));
  rows.sort(SORTS[view.sort].fn);

  const filters = [
    ['open', `Open ${openCount}`],
    ...JOB_STATUSES.filter((s) => s.id !== 'closed').map((s) => [s.id, `${s.label} ${counts[s.id] || 0}`]),
    ['closed', `Complete ${counts.closed || 0}`],
    ['all', `All ${all.length}`],
  ];

  const table = rows.length ? jobsTable(rows.slice(0, view.limit)) : emptyState(all.length === 0);
  const more = rows.length > view.limit
    ? h('div', { style: { textAlign: 'center', marginTop: '16px' } },
        h('button.btn', { type: 'button', onclick: () => { view.limit += 200; rerender(); } }, `Show more (${rows.length - view.limit} left)`))
    : null;

  function rerender() { clear(root); renderJobs(root); }

  root.append(
    h('div.page-head',
      h('div.grow',
        h('p.eyebrow', `${all.length} jobs · ${openCount} open`),
        h('h1', 'Jobs')),
      h('a.btn.primary.lg', { href: '#/jobs/new' }, icon('plus', { size: 18 }), 'New job from template')),
    h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '16px' } },
      h('div.chips.scroll-phone', { role: 'group', 'aria-label': 'Filter by status' }, filters.map(([id, label]) =>
        h('button.filter', { type: 'button', 'aria-pressed': String(view.filter === id), onclick: () => { view.filter = id; view.limit = 100; rerender(); } }, label))),
      h('div', { style: { flex: 1 } }),
      h('label.search', { style: { width: '220px' } }, icon('search', { size: 18 }),
        h('input', { type: 'search', placeholder: 'Filter jobs', 'aria-label': 'Filter jobs', value: view.q,
          oninput: (e) => { view.q = e.target.value; const pos = e.target.selectionStart; rerender(); const i = root.querySelector('input[aria-label="Filter jobs"]'); i.focus(); i.setSelectionRange(pos, pos); } })),
      h('select.input', { 'aria-label': 'Job type', style: { width: 'auto', minHeight: '44px' }, onchange: (e) => { view.type = e.target.value; view.limit = 100; rerender(); } },
        h('option', { value: '' }, 'All job types'), [...types.map((t) => [t.id, workTypeLabel(t.id, types)]), ['none', 'Not set']].map(([id, l]) => h('option', { value: id, selected: view.type === id }, l))),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', color: 'var(--secondary)' } }, 'Sort',
        h('select.input', { style: { width: 'auto', minHeight: '44px' }, onchange: (e) => { view.sort = e.target.value; rerender(); } },
          Object.entries(SORTS).map(([id, s]) => h('option', { value: id, selected: view.sort === id }, s.label))))),
    table, more);
}

function jobsTable(rows) {
  const phone = matchMedia('(max-width: 819px)').matches;
  if (phone) {
    return h('div.card', rows.map((r, i) => h('a', {
      href: `#/jobs/${r.job.id}`,
      style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '12px 16px', minHeight: '64px', textDecoration: 'none', color: 'inherit', borderTop: i ? '1px solid var(--line)' : '0' },
    },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontWeight: 600, color: 'var(--heading)' } }, r.job.name),
        h('div.muted', { style: { fontSize: '13px' } }, r.client?.name || '—', ' · ', jobTypeText(r.job), ' ', jobStatusChip(r.job.status))),
      h('div', { style: { textAlign: 'right', display: 'grid', gap: '4px', justifyItems: 'end' } },
        profitText(r.p.minutes || r.p.materialsCents ? r.p.runningProfitCents : null), rateChip(r.p)))));
  }
  return h('table.table',
    h('thead', h('tr',
      h('th', { scope: 'col' }, 'Job'), h('th', { scope: 'col' }, 'Type'), h('th', { scope: 'col' }, 'Status'), h('th.r', { scope: 'col' }, 'Quoted'),
      h('th', { scope: 'col' }, 'Hours vs estimate'), h('th.r', { scope: 'col' }, 'Running profit'), h('th.r', { scope: 'col' }, 'Projected rate'))),
    h('tbody', rows.map((r) => h('tr.link', { onclick: (e) => { if (!e.target.closest('a')) navigate(`/jobs/${r.job.id}`); } },
      h('td', h('a.title', { href: `#/jobs/${r.job.id}` }, r.job.name), h('span.sub', r.client?.name || '—', r.job.startDate ? ` · ${r.job.startDate.slice(0, 4)}` : '')),
      h('td', jobTypeText(r.job)),
      h('td', jobStatusChip(r.job.status)),
      h('td.r.num', money(r.job.quoteCents)),
      h('td', hoursBar(r.p)),
      h('td.r', profitText(r.p.minutes || r.p.materialsCents ? r.p.runningProfitCents : null)),
      h('td.r', rateChip(r.p))))));
}

function emptyState(noJobsAtAll) {
  return h('div.card.empty',
    h('h2', noJobsAtAll ? 'No jobs yet' : 'No jobs match'),
    h('p', noJobsAtAll ? 'Start one from the 13-phase template, or import your Airtable Job Base from Settings.' : 'Try another filter.'),
    noJobsAtAll ? h('a.btn.primary', { href: '#/jobs/new' }, icon('plus', { size: 18 }), 'New job') : null);
}
