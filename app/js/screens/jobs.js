// Jobs list (screens/19-JobsListLaptop.png).
import { h, clear, append } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money } from '../lib/format.js';
import * as store from '../data/store.js';
import { JOB_STATUSES, OPEN_STATUSES, JOB_SORTS, OLD_WORK_TYPES, filterJobRows, sortJobRows, nextSort, workTypeLabel } from '../lib/job-lists.js';
import { scheduleOrder } from '../lib/schedule.js';
import { rateChip, jobStatusChip, jobTypeText, profitText, hoursBar } from '../ui/bits.js';
import { navigate } from '../lib/router.js';
import { jobMenu } from '../ui/job-menu.js';

// Tabs and sorting are remembered on this device. The first visit starts with the open statuses picked.
// No sort means Schedule order. A sort saved before that was the default (no `v`) is dropped once.
const saved = (() => { try { return JSON.parse(localStorage.getItem('hub-jobs')) || {}; } catch { return {}; } })();
const view = {
  statuses: new Set(Array.isArray(saved.statuses) ? saved.statuses.filter((id) => JOB_STATUSES.some((s) => s.id === id)) : OPEN_STATUSES),
  types: new Set(Array.isArray(saved.types) ? saved.types : []),
  sort: saved.v === 2 && JOB_SORTS.some((s) => s.id === saved.sort) ? saved.sort : null,
  desc: !!saved.desc, q: '', limit: 100,
};
const remember = () => localStorage.setItem('hub-jobs', JSON.stringify({ v: 2, statuses: [...view.statuses], types: [...view.types], sort: view.sort, desc: view.desc }));

const phone = () => matchMedia('(max-width: 819px)').matches;

export function renderJobs(root) {
  const all = store.jobs().map((job) => ({ job, client: store.client(job.clientId) }));
  const openCount = all.filter((r) => OPEN_STATUSES.has(r.job.status)).length;
  const workTypes = store.settings().workTypes;
  // The old types only have a tab while some job still has one.
  const tabTypes = [...workTypes, ...OLD_WORK_TYPES.filter((t) => all.some((r) => r.job.jobType === t.id))];
  for (const id of view.types) if (!tabTypes.some((t) => t.id === id)) view.types.delete(id);

  const { statuses, types, q } = view;
  const rows = sortJobRows(filterJobRows(all, view, workTypes), view.sort, view.desc, workTypes,
    view.sort ? [] : scheduleOrder(store.jobs(), (j) => store.client(j.clientId)?.id || 'none'));
  const shown = rows.slice(0, view.limit).map((r) => ({ ...r, p: store.profitFor(r.job) }));

  // A tab counts the jobs it would show given the other row and the search box.
  const forStatus = filterJobRows(all, { types, q }, workTypes);
  const forType = filterJobRows(all, { statuses, q }, workTypes);

  // Redraws in place, keeping keyboard focus and how far a row of tabs is scrolled on the phone.
  function rerender() {
    const key = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const scrolled = [...root.querySelectorAll('.chips')].map((el) => el.scrollLeft);
    clear(root);
    renderJobs(root);
    root.querySelectorAll('.chips').forEach((el, i) => { el.scrollLeft = scrolled[i] || 0; });
    if (key) root.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  }
  const change = (fn) => () => { fn(); view.limit = 100; remember(); rerender(); };
  const toggle = (set, id) => change(() => { if (!set.delete(id)) set.add(id); });
  const clearFilters = change(() => { statuses.clear(); types.clear(); view.q = ''; });
  const bySchedule = change(() => Object.assign(view, { sort: null, desc: false }));
  const sortBy = (id) => change(() => Object.assign(view, nextSort(view, id)));

  const tab = (set, id, label, count) => h('button.filter', {
    type: 'button', 'data-key': `tab-${id}`, 'aria-pressed': String(set.has(id)), onclick: toggle(set, id),
  }, set.has(id) ? icon('check', { size: 16 }) : null, `${label} ${count}`);

  const table = rows.length ? jobsTable(shown, sortBy, scheduleButton(bySchedule)) : emptyState(all.length === 0, clearFilters);
  const more = rows.length > view.limit
    ? h('div', { style: { textAlign: 'center', marginTop: '16px' } },
        h('button.btn', { type: 'button', onclick: () => { view.limit += 200; rerender(); } }, `Show more (${rows.length - view.limit} left)`))
    : null;

  append(root, [
    h('div.page-head',
      h('div.grow',
        h('p.eyebrow', `${all.length} jobs · ${openCount} open`),
        h('h1', 'Jobs')),
      h('a.btn.primary.lg', { href: '#/jobs/new' }, icon('plus', { size: 18 }), 'New job from template')),
    h('div.jobs-tools',
      h('div.chips.scroll-phone', { role: 'group', 'aria-label': 'Job status, pick one or more' },
        JOB_STATUSES.map((s) => tab(statuses, s.id, s.label, forStatus.filter((r) => r.job.status === s.id).length))),
      h('div.chips.scroll-phone', { role: 'group', 'aria-label': 'Job type, pick one or more' },
        tabTypes.map((t) => tab(types, t.id, workTypeLabel(t.id, workTypes), forType.filter((r) => r.job.jobType === t.id).length))),
      h('div.jobs-find',
        h('label.search', icon('search', { size: 18 }),
          h('input', { type: 'search', placeholder: 'Filter jobs', 'aria-label': 'Filter jobs', value: q,
            oninput: (e) => { view.q = e.target.value; const pos = e.target.selectionStart; rerender(); const i = root.querySelector('input[aria-label="Filter jobs"]'); i.focus(); i.setSelectionRange(pos, pos); } })),
        h('span.muted', { role: 'status' }, `Showing ${rows.length} of ${all.length}`),
        phone() ? null : scheduleButton(bySchedule),
        statuses.size || types.size || q ? h('button.btn', { type: 'button', onclick: clearFilters }, 'Show all jobs') : null)),
    table, more]);
}

/** A heading that sorts. The arrow and aria-sort say which way. */
function sortButton({ id, label }, sortBy) {
  const on = view.sort === id;
  return h(`button.sort${on ? '.on' : ''}`, { type: 'button', 'data-key': `sort-${id}`, onclick: sortBy(id), title: `Sort by ${label.toLowerCase()}` },
    label, icon(!on ? 'sort' : view.desc ? 'down' : 'up', { size: 14 }));
}

/** The list's usual order: the same as the Schedule screen, top to bottom. */
function scheduleButton(onclick) {
  const on = !view.sort;
  return h('button.filter', { type: 'button', 'data-key': 'sort-schedule', 'aria-pressed': String(on), onclick, title: 'List jobs in the same order as the Schedule' },
    icon(on ? 'check' : 'schedule', { size: 16 }), 'Schedule order');
}

function jobsTable(rows, sortBy, scheduleBtn) {
  if (phone()) {
    const now = JOB_SORTS.find((s) => s.id === view.sort);
    return [h('div.jobs-sort', { role: 'group', 'aria-label': 'Sort jobs' }, scheduleBtn, JOB_SORTS.map((s) => sortButton(s, sortBy)),
      h('span.sr-only', { role: 'status' }, now ? `Sorted by ${now.label}, ${view.desc ? 'descending' : 'ascending'}` : 'In Schedule order')),
    h('div.card', rows.map((r, i) => h('a', {
      href: `#/jobs/${r.job.id}`, oncontextmenu: jobMenu(r.job),
      style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '12px 16px', minHeight: '64px', textDecoration: 'none', color: 'inherit', borderTop: i ? '1px solid var(--line)' : '0' },
    },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontWeight: 600, color: 'var(--heading)' } }, r.job.name),
        h('div.muted', { style: { fontSize: '13px' } }, r.client?.name || '—', ' · ', jobTypeText(r.job), view.sort === 'quote' && r.job.quoteCents != null ? [' · Quote ', h('span.num', money(r.job.quoteCents))] : null, ' ', jobStatusChip(r.job.status))),
      h('div', { style: { textAlign: 'right', display: 'grid', gap: '4px', justifyItems: 'end' } },
        profitText(r.p.minutes || r.p.materialsCents ? r.p.runningProfitCents : null), rateChip(r.p)))))];
  }
  const sortHead = (s) => h(`th.sorts${s.id === 'quote' ? '.r' : ''}`, { scope: 'col', 'aria-sort': view.sort === s.id ? (view.desc ? 'descending' : 'ascending') : 'none' }, sortButton(s, sortBy));
  return h('div.jobs-scroll', h('table.table',
    h('thead', h('tr',
      JOB_SORTS.map(sortHead),
      h('th', { scope: 'col' }, 'Hours vs estimate'), h('th.r', { scope: 'col' }, 'Running profit'), h('th.r', { scope: 'col' }, 'Projected rate'))),
    h('tbody', rows.map((r) => h('tr.link', { onclick: (e) => { if (!e.target.closest('a')) navigate(`/jobs/${r.job.id}`); }, oncontextmenu: jobMenu(r.job) },
      h('td', h('a.title', { href: `#/jobs/${r.job.id}` }, r.job.name), h('span.sub', r.client?.name || '—', r.job.startDate ? ` · ${r.job.startDate.slice(0, 4)}` : '')),
      h('td', jobTypeText(r.job)),
      h('td', jobStatusChip(r.job.status)),
      h('td.r.num', money(r.job.quoteCents)),
      h('td', hoursBar(r.p)),
      h('td.r', profitText(r.p.minutes || r.p.materialsCents ? r.p.runningProfitCents : null)),
      h('td.r', rateChip(r.p)))))));
}

function emptyState(noJobsAtAll, clearFilters) {
  return h('div.card.empty',
    h('h2', noJobsAtAll ? 'No jobs yet' : 'No jobs match'),
    h('p', noJobsAtAll ? 'Start one from the 13-phase template, or import your Airtable Job Base from Settings.' : 'Try other tabs, or clear them to see every job.'),
    noJobsAtAll ? h('a.btn.primary', { href: '#/jobs/new' }, icon('plus', { size: 18 }), 'New job') : h('button.btn', { type: 'button', onclick: clearFilters }, 'Show all jobs'));
}
