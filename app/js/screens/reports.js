// Reports. Three of them, on tabs: the Project Report (hours and timesheets for a job, as in TSheets),
// Deep and Shallow Work (the pie charts), and the shop rate (report-shop-rate.js). Maths in
// lib/reports.js and lib/activities.js. Reports and dates picked are remembered on this device.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { hours, plural, clientShort } from '../lib/format.js';
import * as store from '../data/store.js';
import * as clock from '../data/clock.js';
import { navigate } from '../lib/router.js';
import { localDate, minuteOfDay, isRunning } from '../lib/time.js';
import { clockLabelAmPm } from '../lib/plan.js';
import { isTracked, workSplit } from '../lib/activities.js';
import { oldWorkType } from '../lib/job-lists.js';
import { PERIODS, periodRange, rangeText, projectReport, comparedToJobPage } from '../lib/reports.js';
import { pie, share } from '../ui/pie.js';
import { openEntrySheet, openRunningSheet } from '../ui/time-sheets.js';
import { catOf, entryMenu } from './time.js';
import { renderShopRate } from './report-shop-rate.js';

const TABS = [['project', 'Project Report', '/reports'], ['work', 'Deep and Shallow Work', '/reports/work'], ['rate', 'Shop rate', '/reports/shop-rate']];

const KEY = 'hub-reports';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const dates = (d, period) => (PERIODS.some(([id]) => id === d?.period) ? { period: d.period, from: d.from || null, to: d.to || null } : { period, from: null, to: null });
const view = { project: { target: 'jobs', ...saved.project, ...dates(saved.project, 'all') }, work: dates(saved.work, 'quarter') };
let sheetsOpen = false; // timesheets of several jobs together; one job's always show
const remember = () => localStorage.setItem(KEY, JSON.stringify(view));

export function renderReports(root, { tab = 'project' } = {}) {
  root.append(h('div.tabs.report-tabs.no-print', { role: 'tablist', 'aria-label': 'Reports' }, TABS.map(([id, label, path]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === tab), onclick: () => navigate(path) }, label))));
  const body = h('div');
  root.append(body);
  ({ project: projectTab, work: workTab, rate: renderShopRate })[tab](body);
}

/**
 * Pick a period, or type any two dates. The fields stay put while the report under them redraws, so
 * typing a date is never interrupted. `v` is { period, from, to } and is changed in place.
 */
function datePicker(v, onChange) {
  const from = h('input.input', { type: 'date', onchange: () => typed() });
  const to = h('input.input', { type: 'date', onchange: () => typed() });
  const err = h('p.err', { role: 'alert' });
  const pick = h('select.input', { onchange: () => {
    // Custom dates start from the ones already showing.
    if (pick.value === 'custom') Object.assign(v, range());
    v.period = pick.value;
    show(); done();
    if (v.period === 'custom') from.focus();
  } }, PERIODS.map(([id, label]) => h('option', { value: id }, label)));
  const range = () => periodRange(v.period, localDate(), v);
  const show = () => { const r = range(); pick.value = v.period; from.value = r.from || ''; to.value = r.to || ''; check(); };
  const check = () => {
    const bad = !!from.value && !!to.value && from.value > to.value;
    err.textContent = bad ? 'The first date is after the last one.' : '';
    for (const el of [from, to]) if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    return !bad;
  };
  function typed() {
    // Part-typed: no date yet, or a year still being keyed in ("0002").
    if ([from, to].some((el) => el.validity.badInput || (el.value && el.value < '1990')) || !check()) return;
    pick.value = 'custom';
    Object.assign(v, { period: 'custom', from: from.value || null, to: to.value || null });
    done();
  }
  const done = () => { remember(); onChange(); };
  show();
  return { range, el: [h('label.field', 'Dates', pick), h('label.field', 'From', from), h('label.field', 'To', to), err] };
}

// ---------- Project Report ----------
function projectTab(root) {
  const v = view.project;
  const entries = store.timeEntries();
  const name = (t) => targetName(t);
  const pick = h('select.input', { onchange: () => choose(pick.value) }, targetOptions(entries, v.target));
  if (![...pick.options].some((o) => o.value === v.target)) v.target = 'jobs';
  pick.value = v.target;
  const out = h('div');
  const picker = datePicker(v, draw);
  function choose(target) { v.target = target; pick.value = target; sheetsOpen = false; remember(); draw(); }

  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', 'Hours and timesheets'), h('h1', 'Project Report'))),
    h('div.card.pad.report-filters.no-print', h('label.field.wide', 'Report on', pick), picker.el),
    out);
  draw();

  function draw() {
    clear(out);
    const range = picker.range();
    const r = projectReport(entries, { target: v.target, range, jobOf: store.job });
    const single = /^[ja]:/.test(v.target);
    const job = v.target.startsWith('j:') ? store.job(v.target.slice(2)) : null;
    const sheets = single || sheetsOpen;
    out.append(h('section.card.pad.report-total',
      h('div.stat', h('div.val.big.num', (r.minutes / 60).toFixed(2)), h('div.note', 'Report hours')),
      h('div.grow', h('h2.section-title', name(v.target)),
        h('p.muted', `${rangeText(range)} · ${plural(r.rows.length, 'time entry', 'time entries')}`),
        job ? jobPageNote(job, range, r.minutes) : null),
      h('div.report-do.no-print',
        job ? h('a.btn', { href: `#/jobs/${job.id}` }, icon('jobs', { size: 18 }), 'Open job') : null,
        !single && r.rows.length ? h('button.btn.primary', { type: 'button', 'aria-expanded': String(sheets), onclick: () => { sheetsOpen = !sheetsOpen; draw(); } }, icon('time', { size: 18 }), sheets ? 'Hide timesheets' : 'View timesheets') : null,
        r.rows.length ? h('button.btn', { type: 'button', onclick: () => window.print() }, icon('download', { size: 18 }), 'Print or save PDF') : null)));
    if (!r.rows.length) { out.append(h('div.card.empty', h('h2', 'No time here'), h('p', 'Nothing was clocked on this in these dates. Try All dates.'))); return; }
    if (!single) out.append(byTarget(r));
    if (sheets) out.append(h('h2.section-title.report-h', 'Timesheets'), timesheets(r, single));
  }

  /** Hours for each job or activity. Pick one to see its timesheets. */
  function byTarget(r) {
    const go = (g) => { choose(g.target); window.scrollTo(0, 0); };
    return h('table.table.report-by',
      h('thead', h('tr', h('th', 'Job or activity'), h('th.r', 'Entries'), h('th.r', 'Hours'), h('th.r', 'Share'))),
      h('tbody', r.groups.map((g) => h('tr.link', { onclick: () => go(g) },
        h('td', h('button.linkish', { type: 'button', title: 'View its timesheets', onclick: (e) => { e.stopPropagation(); go(g); } }, name(g.target))),
        h('td.r.num', g.count), h('td.r.num', (g.minutes / 60).toFixed(2)), h('td.r.num', share(g.minutes, r.minutes))))),
      h('tfoot', h('tr', h('th', 'Total'), h('th.r.num', r.rows.length), h('th.r.num', (r.minutes / 60).toFixed(2)), h('th'))));
  }
}

const at = (iso) => (iso ? clockLabelAmPm(minuteOfDay(iso)) : '');
const usDate = (d) => `${d.slice(5, 7)}/${d.slice(8)}/${d.slice(0, 4)}`;
const weekday = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });

/** Every entry, oldest first, with a running total. `single`: one job or activity, so its name isn't repeated. */
function timesheets(r, single) {
  return h('table.table.sheets',
    h('thead', h('tr', h('th', 'Date'), h('th', 'Day'), h('th.r', 'In'), h('th.r', 'Out'), h('th.r', 'Hours'), h('th.r', 'Running total'),
      h('th', single ? 'Phase' : 'Job or activity'), h('th', 'Notes'), h('th.no-print', h('span.sr-only', 'Actions')))),
    h('tbody', r.rows.map(({ t, minutes, running }) => {
      const live = isRunning(t);
      const task = store.task(t.taskId)?.title;
      const phase = clock.phaseLabel(t);
      const sub = t.jobId ? phase : clock.overheadName(t.overhead, t.partId);
      return h('tr.link', {
        onclick: () => (live ? openRunningSheet() : openEntrySheet({ id: t.id })),
        oncontextmenu: (e) => { e.preventDefault(); entryMenu(t, { x: e.clientX, y: e.clientY }); },
      },
        h('td.num.s-date', usDate(t.date)), h('td.s-day', weekday(t.date)),
        h('td.r.num.s-in', at(t.start) || h('span.muted', '—')), h('td.r.num.s-out', live ? 'now' : at(t.end) || h('span.muted', '—')),
        h('td.r.num.s-hours', (minutes / 60).toFixed(2)), h('td.r.num.s-run', (running / 60).toFixed(2)),
        h('td.s-job', single ? sub : targetName(t.jobId ? `j:${t.jobId}` : `a:${t.overhead}`), !single && t.jobId && phase ? h('span.sub', phase) : null),
        h('td.s-note', task && task !== t.note ? h('div', task) : null, t.note || null),
        h('td.r.s-act.no-print', h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${usDate(t.date)} ${at(t.start)}`, onclick: (e) => { e.stopPropagation(); entryMenu(t, { from: e.currentTarget }); } }, icon('more'))));
    })),
    h('tfoot', h('tr', h('th', { colspan: 4 }, 'Total'), h('th.r.num', (r.minutes / 60).toFixed(2)), h('th', { colspan: 3 }), h('th.no-print'))));
}

/** The job page's hours, and what makes them differ from this report's. */
function jobPageNote(job, range, minutes) {
  const c = comparedToJobPage(job, store.entriesForJob(job.id), range);
  const more = [
    c.outside ? `${hours(c.outside)} h outside these dates` : null,
    c.imported ? `${hours(c.imported)} h imported from Airtable without dates` : null,
  ].filter(Boolean).join(' and ');
  const why = [c.unbilled ? `leaves out ${hours(c.unbilled)} h on phases that aren't billed` : null, more ? `includes ${more}` : null].filter(Boolean).join(', and ');
  if (!why) return c.page === minutes ? h('p.muted', 'Same hours as the Jobs page.') : null;
  return h('p.muted', `The Jobs page shows ${hours(c.page)} h. It ${why}.`);
}

/** "Adona Corporation › Order 101" */
function targetName(target) {
  const id = target.slice(2);
  if (target === 'all') return 'Jobs and activities';
  if (target === 'jobs') return 'All jobs';
  if (target.startsWith('c:')) return store.client(id)?.name || 'Client';
  if (target.startsWith('a:')) return clock.overheadName(id === 'undefined' || id === 'null' ? null : id);
  const j = store.job(id);
  const c = j && store.client(j.clientId);
  return [c?.name, j?.name || 'Deleted job'].filter(Boolean).join(' › ');
}

/** Everything with time on it: each client with their jobs, then the activities. */
function targetOptions(entries, current) {
  const jobs = new Set(entries.map((t) => t.jobId).filter(Boolean));
  const used = new Set(entries.filter((t) => !t.jobId).map((t) => t.overhead));
  const byClient = new Map();
  for (const j of store.jobs()) {
    if (!jobs.has(j.id) && current !== `j:${j.id}`) continue;
    if (!byClient.has(j.clientId)) byClient.set(j.clientId, []);
    byClient.get(j.clientId).push(j);
  }
  const az = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const groups = [...byClient].map(([id, list]) => ({ id, name: store.client(id)?.name || 'No client', short: clientShort(store.client(id)), list: list.sort((a, b) => az(a.name || '', b.name || '')) })).sort((a, b) => az(a.name, b.name));
  const acts = store.activities().filter((a) => isTracked(a) || used.has(a.id));
  return [
    h('option', { value: 'jobs' }, 'All jobs'), h('option', { value: 'all' }, 'Jobs and activities'),
    groups.map((g) => h('optgroup', { label: g.name },
      g.list.length > 1 && store.client(g.id) ? h('option', { value: `c:${g.id}` }, `All ${g.short || g.name} jobs`) : null,
      g.list.map((j) => h('option', { value: `j:${j.id}` }, j.name)))),
    h('optgroup', { label: 'Activities' }, acts.map((a) => h('option', { value: `a:${a.id}` }, a.name))),
  ];
}

// ---------- Deep and Shallow Work ----------
// Chart colours are their own set, picked to be told apart side by side (also when colour-blind). A
// type keeps its colour whatever the dates show; anything without one is grey.
const SLOTS = { 'email-and-admin': 1, 'designs-estimates-and-planning': 2, 'app-development': 3, 'workshop-improvement': 4, 'workshop-maintenance': 5, 'career-capital': 6, 'job-unbilled': 7 };
const colour = (id) => `var(--v${SLOTS[id] || 0})`;

function workTab(root) {
  const out = h('div');
  const picker = datePicker(view.work, draw);
  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', 'Where your time goes'), h('h1', 'Deep and Shallow Work'))),
    h('div.card.pad.report-filters', picker.el),
    out);
  draw();

  function draw() {
    clear(out);
    const range = picker.range();
    const w = workSplit(store.timeEntries(), { list: store.activities(), jobOf: store.job, ...range });
    out.append(h('p.muted.report-span', `${rangeText(range)} · ${hours(w.total)} h tracked`));
    if (!w.total) { out.append(h('div.card.empty', h('h2', 'No time here'), h('p', 'Nothing was tracked in these dates.'))); return; }
    out.append(h('div.work-split',
      h('section.card.pad', h('h2.section-title', `${share(w.deep, w.total)} Deep Work`),
        pie([{ name: 'Deep Work', minutes: w.deep, color: 'var(--v1)' }, { name: 'Shallow Work', minutes: w.shallow, color: 'var(--v2)' }].filter((x) => x.minutes), { label: 'Deep Work and Shallow Work' }),
        h('p.muted', { style: { fontSize: '12.5px', margin: '14px 0 0' } }, `Deep Work is time on jobs. Shallow Work is activities, Preliminaries and Closeout${store.jobs().some((j) => oldWorkType(j.jobType)) ? ', and older jobs typed Career Capital or Shallow Work' : ''}.`)),
      h('section.card.pad', h('h2.section-title', `Types of Shallow Work · ${hours(w.shallow)}\u00a0h`),
        w.types.length ? pie(w.types.map((t) => ({ ...t, color: colour(t.id) })), { label: 'Types of Shallow Work' }) : h('p.muted', 'None in these dates.'))));
  }
}
