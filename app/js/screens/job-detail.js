// The job page: everything on a job, edited in place and saved with one Save button.
//
// What you change is kept in an edit session (S) until Save writes it all as one undo step: the job's
// fields, its phases and tasks, and any time entries, costs, stock pulls and client details changed on
// the tabs. While nothing is unsaved, the session is rebuilt from the store on every draw, so changes
// from other screens and devices show at once.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, mapsUrl, shortDate, parseMoney, moneyInput, parseHours, hoursInput, HOURS_LIKE } from '../lib/format.js';
import * as store from '../data/store.js';
import { BOOKED_STATUSES, isDone } from '../lib/job-lists.js';
import { profitText, profitChip } from '../ui/bits.js';
import { navigate, currentPath } from '../lib/router.js';
import { confirmSheet, openSheet } from '../ui/sheet.js';
import { menuFrom } from '../ui/menu.js';
import { toast } from '../ui/toast.js';
import { guardUnsaved } from '../ui/unsaved.js';
import { jobFields, templateButtons } from '../ui/job-fields.js';
import { planTree, phaseHoursField } from '../ui/plan-tree.js';
import { openPullSheet, openJobCostSheet, stepper } from '../ui/stock-sheets.js';
import { openEntrySheet as openStockEntrySheet } from '../ui/stock-entry-sheet.js';
import * as stock from '../data/stock.js';
import { qtyText, unitInfo, pullQty, isFullyReturned } from '../lib/inventory.js';
import { jobMatcher, airtableUses, useCostCents } from '../lib/history.js';
import { phaseActuals, jobProfit, estimatedMinutes, changeOrderTotals, originalQuote, withChangeOrders } from '../lib/profit.js';
import { toDraft, fromDraft, taskChanges, nextPhaseNumber, phaseMinutes } from '../lib/phases.js';
import { entryMinutes, isRunning, isBilled, editEntry, localDate, minuteOfDay, atMinute } from '../lib/time.js';
import { openClockSheet, openEntrySheet, taskChoices } from '../ui/time-sheets.js';
import { entryMenu, catOf } from './time.js';
import * as planner from '../data/planner.js';
import { deliveryRow } from '../ui/deliveries.js';
import { openScheduleSheet } from '../ui/plan-editors.js';
import { openMergeSheet, mergeChoices } from '../ui/merge-sheet.js';
import { duplicatePath } from '../ui/job-menu.js';
import { jobFiles } from '../ui/scratch-files.js';
import { newId } from '../lib/ids.js';

// ---------- The edit session ----------
let S = null;
const FIELDS = ['clientId', 'name', 'jobType', 'status', 'endDate', 'estMinutes', 'materialsEstimateCents', 'quoteCents', 'notes', 'changeOrders'];
const EMPTY = { notes: '', name: '', clientId: '', changeOrders: [] };
/** A change order added and left blank isn't one. */
const realChanges = (list) => list.filter((c) => c.description.trim() || c.amountCents != null || c.estMinutes || c.materialsCents);
const clientFields = (c) => ({ phone: c?.phone || '', email: c?.email || '', gate: c?.siteCard?.gate || '', parking: c?.siteCard?.parking || '', notes: c?.siteCard?.notes || '' });

function newSession(job, keep = {}) {
  const tasks = store.tasksForJob(job.id);
  const fields = Object.fromEntries(FIELDS.map((k) => [k, job[k] ?? EMPTY[k] ?? null]));
  fields.estMinutes = estimatedMinutes(job);
  const s = {
    id: job.id, tab: keep.tab || 'overview', folded: keep.folded || new Set(), allTime: keep.allTime || false,
    job: { ...fields, jobTypeGuessed: job.jobTypeGuessed, wasStatus: job.wasStatus }, was: fields, text: {},
    tasks, phases: toDraft(job.phases, tasks),
    client: clientFields(store.client(job.clientId)),
    entries: {}, costs: {}, moves: {}, // id -> the fields changed
    bad: {}, // key -> { tab, text, msg }: a number that can't be read yet
  };
  s.wasPhases = JSON.stringify(fromDraft(s.phases));
  s.base = snapshot(s);
  return s;
}

/** Everything that counts as an edit, as text. A task or phase added and left blank doesn't. */
function snapshot(s) {
  const plan = s.phases.map((p) => [p.n, p.name.trim(), p.on !== false, p.billable !== false, p.estMinutes || 0, p.hoursText, p.items.filter((i) => i.title.trim()).map((i) => [i.title.trim(), i.done, i.task?.id])])
    .filter((p) => p[1] || p[6].length);
  const some = (o) => Object.entries(o).filter(([, v]) => Object.keys(v).length).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([FIELDS.map((k) => (k === 'changeOrders' ? realChanges(s.job[k]) : s.job[k])), s.text, plan, s.client, some(s.entries), some(s.costs), some(s.moves), Object.keys(s.bad)]);
}
const isDirty = () => !!S && snapshot(S) !== S.base;

/** Keep `value` as an edit of doc `id`, or drop it when it's back to what it was. */
function setEdit(bag, id, key, value, was) {
  const e = (S[bag][id] ||= {});
  if (value === was) delete e[key]; else e[key] = value;
  if (!Object.keys(e).length) delete S[bag][id];
}
const edited = (bag, doc, key) => (S[bag][doc.id] && key in S[bag][doc.id] ? S[bag][doc.id][key] : doc[key]);

const TABS = [['overview', 'Overview'], ['tasks', 'Phases and tasks'], ['time', 'Time'], ['materials', 'Materials'], ['changes', 'Change orders'], ['scratch', 'ScratchPad'], ['notes', 'Notes']];

export function renderJobDetail(root, { id }) {
  const job = store.job(id);
  if (!job) {
    if (S?.id === id) S = null;
    const into = store.jobs().find((j) => j.mergedFrom?.some((m) => m.id === id));
    root.append(h('div.card.empty', h('h2', 'Job not found'), into ? h('p', 'It was merged into ', h('a', { href: `#/jobs/${into.id}` }, into.name), '.') : h('p', 'It may have been deleted.'), h('a.btn', { href: '#/jobs' }, 'Back to jobs')));
    return;
  }
  // Just saved: keep showing the edit until the store has it, so nothing flickers back.
  const waiting = S?.savedOver && job.updatedAt === S.savedOver;
  if (S?.id !== id) S = newSession(job);
  // A change order just added, still blank, isn't an edit yet but mustn't vanish either.
  else if (!isDirty() && !waiting && realChanges(S.job.changeOrders).length === S.job.changeOrders.length) S = newSession(job, S);

  const client = store.client(S.job.clientId);
  const settings = store.settings();
  const address = job.address || client?.address || '';
  const redraw = () => { clear(root); renderJobDetail(root, { id }); };
  const goTab = (tab) => { S.tab = tab; redraw(); };

  // ---- Save ----
  const saveBtn = h('button.btn.primary.lg.job-save', { type: 'button', onclick: () => save() }, icon('check', { size: 18 }), 'Save');
  const statsHost = h('div');
  const changed = () => { saveBtn.disabled = !isDirty(); };
  const recount = () => {
    clear(statsHost).append(statsCard(S.job, jobProfit(S.job, store.actualsFor(job), settings), settings));
  };
  const ctx = { job, client, changed, redraw, goTab, recount, save, profit: () => jobProfit(S.job, store.actualsFor(job), settings) };

  async function save() {
    document.activeElement?.blur?.(); // finish what's being typed
    if (!isDirty()) return true;
    if (!fields.check()) {
      if (S.tab !== 'overview') { goTab('overview'); toast('Something at the top needs fixing first.'); }
      return false;
    }
    S.phases = S.phases.filter((p) => p.loose || p.name.trim() || p.items.some((i) => i.title.trim()));
    if (S.phases.some((p) => p.on !== false && !p.name.trim())) { S.focus = 'badPhase'; goTab('tasks'); toast('Give this phase a name, or delete it.'); return false; }
    if (S.phases.some((p) => p.on !== false && p.hoursText != null)) { S.focus = 'badHours'; goTab('tasks'); toast('Use hours for the phase, like 8, 8.5 or 1h45m.'); return false; }
    // A number that can't be read doesn't matter once its row is gone.
    const rows = { entries: store.timeEntry, costs: store.jobCost, moves: (x) => store.movesForJob(id).some((m) => m.id === x), changes: (x) => S.job.changeOrders.some((c) => c.id === x) };
    for (const k of Object.keys(S.bad)) { const [bag, doc] = k.split('.'); if (!rows[bag](doc)) delete S.bad[k]; }
    const bad = Object.values(S.bad)[0];
    if (bad) { goTab(bad.tab); toast(bad.msg); document.querySelector('#job-tab [aria-invalid="true"]')?.focus(); return false; }

    S.job.changeOrders = realChanges(S.job.changeOrders);
    if (S.job.changeOrders.some((c) => c.amountCents == null)) { S.focus = 'noAmount'; goTab('changes'); toast('Give the change order an amount. Use 0 if there is no charge.'); return false; }

    const patch = {};
    for (const k of FIELDS) if (k === 'changeOrders' ? JSON.stringify(S.job[k]) !== JSON.stringify(S.was[k]) : S.job[k] !== S.was[k]) patch[k] = S.job[k];
    if (patch.changeOrders) patch.changeOrders = patch.changeOrders.map((c) => ({ ...c, description: c.description.trim() }));
    if (patch.name) patch.name = patch.name.trim();
    const phases = fromDraft(S.phases);
    const planEdited = JSON.stringify(phases) !== S.wasPhases;
    // Phase dates belong to the Schedule, which may have moved them since this page was opened.
    if (planEdited) patch.phases = phases.map(({ start, end, done, ...p }) => {
      const now = job.phases?.find((x) => x.n === p.n);
      return { ...p, ...(now?.start ? { start: now.start, end: now.end } : {}), ...(now?.done != null ? { done: now.done } : {}) };
    });
    // Finished: from now on its start date is a record, and no longer follows the Schedule.
    if (isDone(S.job) && !isDone(S.was) && job.startDate) patch.startDate = job.startDate;
    // From here on the job has its own estimate, and hours on phases mean just that phase.
    if (planEdited || 'estMinutes' in patch) { patch.estMinutes = S.job.estMinutes; patch.phaseHours = true; }

    // A job that's going ahead has its whole list on the Tasks screen, from when it's booked or its
    // list is next edited. Changing only a price doesn't bring a long list in.
    const booked = BOOKED_STATUSES.has(S.job.status) && (planEdited || !BOOKED_STATUSES.has(S.was.status) || S.tasks.some((t) => t.source === 'template'));
    const plan = taskChanges(S.phases, S.tasks, { booked });
    const kept = plan.remove.map((t) => store.task(t.id)).filter((t) => t && (t.done || t.due || planner.sittings(t).length || planner.workedMinutes(t)));
    if (kept.length && !(await confirmSheet({
      title: kept.length === 1 ? 'Delete this task?' : `Delete ${kept.length} tasks?`,
      message: `You took ${kept.length === 1 ? 'a task' : 'tasks'} off the job that ${kept.length === 1 ? 'is' : 'are'} finished, scheduled or due: ${kept.slice(0, 8).map((t) => t.title).join(', ')}${kept.length > 8 ? ` and ${kept.length - 8} more` : ''}. Saving also takes coming calendar blocks made for ${kept.length === 1 ? 'it' : 'them'} off. Time worked stays on the job.`,
      confirmLabel: 'Save and delete',
    }))) return false;

    S.savedOver = job.updatedAt;
    planner.saveJob(id, patch, plan, otherOps(), `Saved ${S.job.name.trim()}${plan.add.length > 1 ? `, ${plan.add.length} tasks added to Tasks` : ''}`);
    S.base = snapshot(S);
    saveBtn.disabled = true;
    return true;
  }

  /** The other docs edited on the page. */
  function otherOps() {
    const ops = [];
    const c = store.client(S.job.clientId);
    if (c && JSON.stringify(S.client) !== JSON.stringify(clientFields(c))) {
      const { phone, email, ...siteCard } = S.client;
      ops.push({ type: 'merge', coll: 'clients', id: c.id, data: { phone: phone.trim(), email: email.trim(), siteCard } });
    }
    for (const [eid, e] of Object.entries(S.entries)) {
      const t = store.timeEntry(eid);
      if (!t) continue;
      const { date, minutes, ...rest } = e;
      ops.push({ type: 'merge', coll: 'timeEntries', id: eid, data: { ...rest, ...editEntry(t, { date, minutes }), ...('phase' in e ? { phaseGuessed: false } : {}) } });
    }
    for (const [cid, e] of Object.entries(S.costs)) if (store.jobCost(cid)) ops.push({ type: 'merge', coll: 'jobCosts', id: cid, data: e });
    const moves = store.movesForJob(id);
    const qtys = [];
    for (const [mid, e] of Object.entries(S.moves)) {
      const move = moves.find((m) => m.id === mid);
      if (!move) continue;
      if (e.pulled != null) qtys.push({ move, qty: e.pulled });
      if (e.date) ops.push({ type: 'merge', coll: 'stockMoves', id: mid, data: { at: atMinute(e.date, minuteOfDay(move.at)) } });
    }
    return [...ops, ...stock.pullEditOps(qtys)];
  }

  guardUnsaved({ what: () => S.job.name, dirty: () => S?.id === id && isDirty(), save, discard: () => { S = null; } });

  // ---- Page ----
  const title = h('h1', S.job.name || 'Job');
  const fields = jobFields({ saved: job, draft: S.job, text: S.text, onChange: (key) => {
    if (key === 'name') title.textContent = S.job.name || 'Job';
    if (key === 'clientId') { S.client = clientFields(store.client(S.job.clientId)); redraw(); return; }
    recount(); tab?.refresh?.(); changed();
  } });
  ctx.fields = fields;
  fields.el.classList.add('job-fields');
  if (S.tab !== 'overview') fields.el.classList.add('not-overview');

  const more = h('button.icon-btn', { type: 'button', 'aria-label': 'More actions', 'aria-haspopup': 'menu', onclick: (e) => menuFrom(e.currentTarget, [
    { label: 'Duplicate job', icon: 'duplicate', onClick: () => navigate(duplicatePath(job)) },
    mergeChoices(job).length ? { label: 'Merge with another job', icon: 'merge', onClick: async () => {
      if (isDirty()) {
        if (!(await confirmSheet({ title: 'Save the job first?', message: 'You have changes that aren\'t saved. Save them, then choose the job to merge.', confirmLabel: 'Save and go on', danger: false })) || !(await save())) return;
      }
      openMergeSheet(id, { onMerged: (keptId) => { S = null; if (keptId === id) redraw(); else navigate(`/jobs/${keptId}`); } });
    } } : null,
    { label: 'Delete job', icon: 'trash', danger: true, onClick: async () => {
      if (await confirmSheet({ title: 'Delete this job?', message: `${job.name} will be removed. You can undo for a few seconds afterwards.` })) {
        S = null;
        store.remove('jobs', id, `Deleted ${job.name}`);
        navigate('/jobs');
      }
    } }]) }, icon('more'));

  const changeCount = h('span.num');
  ctx.countChanges = () => { const n = realChanges(S.job.changeOrders).length; changeCount.textContent = n ? ` (${n})` : ''; };
  ctx.countChanges();
  const fileCount = store.scratchForJob(id).length;
  const host = h('div', { id: 'job-tab' });
  root.append(
    h('nav.crumbs', { 'aria-label': 'Breadcrumb' },
      h('a', { href: '#/jobs' }, 'Jobs'), icon('chevronRight'),
      client ? h('a', { href: `#/clients/${client.id}` }, client.name) : h('span', 'No client')),
    h('div.page-head.job-head',
      h('div.grow',
        job.number ? h('p.eyebrow', `Job ${job.number}`) : null,
        title),
      saveBtn, more),
    address ? h('p', { style: { margin: '0 0 16px' } }, h('a', { href: mapsUrl(address), target: '_blank', rel: 'noopener', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } },
      icon('pin', { size: 18 }), address.split('\n')[0])) : '',
    h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' } }, fields.el, statsHost),
    h('div.tabs', { role: 'tablist' }, TABS.map(([tid, label]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === tid), onclick: () => goTab(tid) }, label, tid === 'changes' ? changeCount : tid === 'scratch' && fileCount ? h('span.num', ` (${fileCount})`) : null))),
    host);
  root.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && currentPath() === `/jobs/${id}`) { e.preventDefault(); save(); } };

  recount();
  changed();
  const tab = ({ overview: overviewTab, tasks: tasksTab, time: timeTab, materials: materialsTab, changes: changesTab, scratch: (el) => { el.append(jobFiles(job)); }, notes: notesTab })[S.tab](host, ctx);
}

/** What the numbers come to. Worked out from the fields as you type, never typed in. */
function statsCard(job, p, s) {
  const extra = changeOrderTotals(job);
  const stat = (label, value, note) => h('div.stat', h('p.eyebrow', label), h('div.val', value), note ? h('div.note', note) : null);
  return h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '20px' } },
    extra.count && job.quoteCents != null ? stat('Quote now', money(job.quoteCents), `${money(originalQuote(job))} ${extra.amountCents < 0 ? '−' : '+'} ${money(Math.abs(extra.amountCents))} change orders`) : null,
    stat('Hours', `${hours(p.minutes)} / ${p.estMinutes ? hours(p.estMinutes) : '—'}`, [p.percentOfEstimate != null ? `${Math.round(p.percentOfEstimate * 100)}% of estimate` : null, p.unbilledMinutes ? `${hours(p.unbilledMinutes)} h more not billed` : null].filter(Boolean).join(' · ') || null),
    stat(`Labor at ${money(s.shopRateCents, { whole: true })}`, money(p.laborCents)),
    stat('Materials', money(p.materialsCents)),
    stat(job.status === 'closed' ? 'Profit' : 'Running profit', profitText(job.quoteCents == null ? null : p.runningProfitCents)),
    h('div.stat', h('p.eyebrow', job.status === 'closed' ? 'Final rate' : 'Projected rate'), h('div.val', p.projectedRate == null ? '—' : rate(p.projectedRate)),
      h('div', { style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } }, profitChip(p),
        job.status === 'closed' ? (p.minutes ? null : h('span.muted', { style: { fontSize: '12.5px' } }, 'No hours entered')) : p.rateSoFar != null ? h('span.muted', { style: { fontSize: '12.5px' } }, `So far ${rate(p.rateSoFar)}`) : null)));
}

/** Estimate vs actual hours for each phase, with lead and design (overhead) on phase 0. */
export function phaseHours(job) {
  return phaseActuals(job, [...store.entriesForJob(job.id), ...store.leadEntriesFor(job.id)]);
}

/** Two thin bars: estimate (muted) over actual (brass, red when over). */
export function estActualBars(row, max) {
  const w = (m) => `${Math.min(100, (m / (max || 1)) * 100)}%`;
  const over = row.estMinutes && row.minutes > row.estMinutes;
  return h('div.ea-bars', { 'aria-hidden': 'true' },
    h('i.est', { style: { width: w(row.estMinutes) } }),
    h(`i.act${over ? '.over' : ''}`, { style: { width: w(row.minutes) } }));
}

// ---------- Overview ----------
function overviewTab(host, { job, client, changed }) {
  const minutes = new Map(phaseHours(job).map((r) => [r.n, r.minutes]));
  const rows = S.phases.filter((p) => !p.loose && p.on !== false);
  const other = minutes.get(null);
  const phaseList = h('div.card.pad',
    h('div', { style: { display: 'flex', alignItems: 'baseline', marginBottom: '8px' } },
      h('h2.section-title', { style: { flex: 1 } }, 'Phases'),
      h('span.muted', { style: { fontSize: '13px' } }, 'Worked, of estimate')),
    rows.length ? h('div', rows.map((p) => {
      const done = minutes.get(p.n) || 0;
      return h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '12px', alignItems: 'center', padding: '4px 0', borderTop: '1px solid var(--line)' } },
        h('span', p.name || 'Unnamed phase', p.billable === false ? h('span.muted', { style: { fontSize: '13px' } }, ' · not billed') : null),
        h('span.pt-hours.num', h(`span${p.estMinutes && done > p.estMinutes ? '.neg' : ''}`, `${hours(done)} of`), phaseHoursField(p, changed), 'h'));
    }))
      : h('p.muted', 'No phases yet. Add them under Phases and tasks.'),
    other ? h('div', { style: { display: 'flex', padding: '10px 0', borderTop: '1px solid var(--line)' } }, h('span', { style: { flex: 1 } }, 'No phase'), h('span.num.muted', `${hours(other)} h`)) : null);

  const side = h('div', { style: { display: 'grid', gap: '16px', alignContent: 'start' } });
  if (client) {
    const field = (key, label, attrs = {}) => h('label.field', label, h('input.input', { value: S.client[key], ...attrs, oninput: (e) => { S.client[key] = e.target.value; changed(); } }));
    side.append(h('div.card.pad', { style: { display: 'grid', gap: '12px' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
        h('div', { style: { flex: 1 } }, h('p.eyebrow', { style: { marginBottom: '4px' } }, 'Client'), h('a', { href: `#/clients/${client.id}`, style: { fontWeight: 600, fontSize: '16px' } }, client.name)),
        client.phone ? h('a.btn', { href: `tel:${client.phone}` }, 'Call') : null,
        client.email ? h('a.btn', { href: `mailto:${client.email}` }, 'Email') : null),
      h('div.grid.cols-2', { style: { gap: '12px' } }, field('phone', 'Phone', { type: 'tel' }), field('email', 'Email', { type: 'email' }),
        field('gate', 'Gate code'), field('parking', 'Parking')),
      field('notes', 'Site notes', { placeholder: 'Pets, access, power' })));
  }
  const coming = store.deliveries().filter((d) => d.jobId === job.id && !d.done).sort((a, b) => store.deliveryDay(a).localeCompare(store.deliveryDay(b)));
  if (coming.length) side.append(h('div.card.pad.today-look', h('div.card-head', h('h2.section-title', 'Waiting on'), h('a.linkish', { href: '#/deliveries' }, 'All deliveries')), coming.map((d) => deliveryRow(d, { job: false }))));
  if (job.mergedFrom?.length) side.append(mergedCard(job));
  if (job.legacy?.source === 'airtable') side.append(legacyCard(job));

  host.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: '20px' }, class: 'detail-grid' }, phaseList, side));
}

/** What was merged into this job. The amounts are already in its own. */
function mergedCard(job) {
  return h('div.card.pad',
    h('p.eyebrow', { style: { marginBottom: '8px' } }, 'Merged into this job'),
    job.mergedFrom.map((m) => h('div', { style: { padding: '4px 0', overflowWrap: 'anywhere' } }, h('strong', m.name),
      h('span.sub.muted', { style: { display: 'block', fontSize: '13px' } }, [m.quoteCents == null ? 'No quote' : `Quote ${money(m.quoteCents)}`, m.estMinutes ? `${hours(m.estMinutes)} h estimated` : null, `merged ${shortDate(m.at)}`].filter(Boolean).join(' · ')))));
}

function legacyCard(job) {
  const L = job.legacy;
  const row = (k, v) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', padding: '3px 0' } }, h('span', k), h('span.num', v));
  return h('div.card.pad',
    h('p.eyebrow', { style: { marginBottom: '8px' } }, 'From Airtable'),
    row('Revenue', money(job.quoteCents)),
    row('Job cost (materials)', money(L.materialsCents)),
    row('Hired labor', money(L.hiredLaborCents)),
    row('Owner hours', hours(L.ownerMinutes)),
    L.hiredMinutes ? row('Hired hours', hours(L.hiredMinutes)) : null,
    row('Owner net rate (Airtable)', L.ownerNetRateCents ? rate(L.ownerNetRateCents) : '—'),
    L.status ? row('Airtable status', L.status) : null,
    h('p.muted', { style: { fontSize: '12.5px', margin: '8px 0 0' } }, 'Imported totals. Hub profit values your hours at the shop rate, so it can differ from Airtable\'s net rate.'));
}

// ---------- Phases and tasks ----------
function tasksTab(host, { job, changed, recount, fields, save }) {
  const clocked = new Map(phaseHours(job).map((r) => [r.n, r.minutes]));
  /** Phase numbers that something recorded on the job points at. */
  const used = () => [...(job.phases || []), ...store.allBlocks().filter((b) => b.jobId === job.id).map((b) => ({ n: b.phase })),
    ...[...store.entriesForJob(job.id), ...store.tasksForJob(job.id), ...store.movesForJob(job.id), ...store.costsForJob(job.id)].map((x) => ({ n: x.phase }))].map((x) => x.n);
  const setEstimate = (m) => { S.job.estMinutes = m; delete S.text.estMinutes; fields.setEstimate(); recount(); changed(); };

  const tree = planTree({
    phases: () => S.phases,
    closed: S.folded,
    hoursEditable: true,
    newNumber: () => nextPhaseNumber(S.phases, used()),
    clockedHours: (n) => (n != null && clocked.get(n) ? `${hours(clocked.get(n))} h` : ''),
    onChange: changed,
    actions: templateButtons({
      plan: { get: () => S.phases, set: (p) => { S.phases = p; changed(); } },
      canAdd: () => S.phases.some((p) => p.on !== false),
      used, keep: (p) => clocked.get(p.n) > 0,
      suggest: () => S.job.name.trim(),
      onEstimate: (m) => {
        if (S.job.estMinutes || !m) return null;
        setEstimate(m);
        return () => setEstimate(0);
      },
      tree: () => tree,
    }),
    tasks: {
      timeText: (item) => { const t = item.task && store.task(item.task.id); return t ? planner.taskTimeText({ ...t, done: item.done }) : ''; },
      onTime: async (p, item) => {
        // The calendar needs the task as it will be saved.
        if (isDirty()) {
          if (!(await confirmSheet({ title: 'Save the job first?', message: 'You have changes that aren\'t saved. Save them, then schedule this task.', confirmLabel: 'Save and schedule', danger: false })) || !(await save())) return;
        }
        const t = item.task && store.task(item.task.id);
        openScheduleSheet(t || { id: item.task?.id, title: item.title.trim(), jobId: job.id, phase: p.n, estMinutes: null });
      },
    },
    summary: () => {
      const sum = phaseMinutes(S.phases);
      if (!sum) return null;
      const est = S.job.estMinutes || 0;
      return [h('span.num', sum === est ? `The phases add up to ${hours(sum)} h, the same as the time estimate.` : `The phases add up to ${hours(sum)} h. The job's time estimate is ${hours(est)} h.`),
        sum === est ? null : h('button.btn.small', { type: 'button', style: { minHeight: '44px' }, onclick: () => { setEstimate(sum); tree.refresh(); } }, `Make the estimate ${hours(sum)} h`)];
    },
  });
  host.append(h('div.card.pad', tree.el));
  if (S.focus) { const f = S.focus; delete S.focus; tree[f]?.(); }
  return tree;
}

// ---------- Cells that are fields ----------
const phaseOptions = (cur) => [h('option', { value: '', selected: cur == null }, 'No phase'),
  ...S.phases.filter((p) => !p.loose && (p.on !== false || p.n === cur)).map((p) => h('option', { value: p.n, selected: p.n === cur }, p.name || 'Unnamed phase'))];

function dateCell(bag, doc, was, label, changed) {
  const cur = edited(bag, { id: doc.id, date: was }, 'date');
  return h('input.input.num.w-date', { type: 'date', value: cur || '', 'aria-label': label, onchange: (e) => { if (!e.target.value) { e.target.value = cur || was; return; } setEdit(bag, doc.id, 'date', e.target.value, was); changed(); } });
}
function textCell(bag, doc, key, label, changed, attrs = {}) {
  return h('input.input.w-note', { value: edited(bag, doc, key) || '', 'aria-label': label, ...attrs, oninput: (e) => { setEdit(bag, doc.id, key, e.target.value, doc[key] || ''); changed(); } });
}
/** A number: what's typed is kept while it can't be read, and stops the save with `msg`. */
function numberCell({ bag, id, key, was, show, parse, mode = 'decimal', label, tab, msg, changed, after }) {
  const k = `${bag}.${id}.${key}`;
  const cur = edited(bag, { id, [key]: was }, key);
  return h('input.input.num.w-num', { inputmode: mode, value: S.bad[k]?.text ?? show(cur), 'aria-label': label, 'aria-invalid': S.bad[k] ? 'true' : null, oninput: (e) => {
    const v = parse(e.target.value);
    if (v == null || Number.isNaN(v)) { S.bad[k] = { tab, msg, text: e.target.value }; e.target.setAttribute('aria-invalid', 'true'); } else {
      delete S.bad[k]; e.target.removeAttribute('aria-invalid');
      setEdit(bag, id, key, v, was);
      after?.(v);
    }
    changed();
  } });
}

// ---------- Time ----------
function timeTab(host, ctx) {
  const { job, changed } = ctx;
  const rows = phaseHours({ ...job, phases: S.phases.filter((x) => !x.loose) }).filter((r) => r.on || r.minutes);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.estMinutes, r.minutes)));
  const entries = [...store.entriesForJob(job.id), ...store.leadEntriesFor(job.id)]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.start || '').localeCompare(a.start || ''));
  const lead = store.leadEntriesFor(job.id).reduce((a, t) => a + entryMinutes(t), 0);
  const guessed = store.entriesForJob(job.id).filter((t) => t.phaseGuessed).length;
  const shown = S.allTime ? entries : entries.slice(0, 40);
  const r = store.running();
  const onThis = r && r.jobId === job.id;
  const shopRate = store.settings().shopRateCents;

  const byPhase = h('div.card.pad',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '10px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, 'Hours by phase'),
      h('span.legend', h('i.est'), 'Est', h('i.act'), 'Actual')),
    rows.length ? h('div', rows.map((row) => h(`div.ph-row${row.estMinutes && row.minutes > row.estMinutes ? '.over' : ''}`,
      h('span.num.muted', row.n ?? '–'),
      h('div', h('div', row.name, row.billable ? null : h('span.muted', ' · not billed')), estActualBars(row, max)),
      h('span.num', `${hours(row.minutes)}/${row.estMinutes ? hours(row.estMinutes) : '–'} h`,
        row.overMinutes ? h('span.sub.neg', `+${hours(row.overMinutes)} h`) : null))))
      : h('p.muted', 'This job has no phases. Hours still count toward profit.'),
    guessed ? h('p.muted', { style: { fontSize: '13px', margin: '12px 0 0' } }, `${guessed} TSheets entries have a phase guessed from the note. Pick another below to fix one; money isn't affected.`) : null);

  function row(t) {
    const actions = h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': 'Entry actions', onclick: (e) => entryMenu(t, { from: e.currentTarget }) }, icon('more')));
    if (isRunning(t)) {
      return h('tr', h('td.num', shortDate(t.date)), h('td', S.phases.find((x) => x.n === t.phase)?.name || h('span.muted', 'No phase')), h('td', store.task(t.taskId)?.title || ''), h('td', t.note || ''),
        h('td.r', h('span.chip.st-warn', 'Running')), h('td'), actions);
    }
    const value = h('td.r.num');
    const showValue = (m) => { value.replaceChildren(!t.jobId ? h('span.muted', 'overhead') : isBilled({ jobId: job.id, phase: edited('entries', t, 'phase') }, { phases: S.phases }) ? money(Math.round((m / 60) * shopRate)) : h('span.muted', 'not billed')); };
    const revalue = () => showValue(edited('entries', { id: t.id, minutes: entryMinutes(t) }, 'minutes'));
    const taskCell = h('td');
    const drawTask = () => {
      const cur = edited('entries', t, 'taskId') || null;
      const list = taskChoices({ jobId: job.id, phase: edited('entries', t, 'phase') ?? null, taskId: cur }, true);
      taskCell.replaceChildren(list.length ? h('select.input.w-pick', { 'aria-label': 'Task', onchange: (e) => {
        const task = store.task(e.target.value);
        setEdit('entries', t.id, 'taskId', e.target.value || null, t.taskId || null);
        if (task?.phase != null) { setEdit('entries', t.id, 'phase', task.phase, t.phase ?? null); phase.value = String(task.phase); drawTask(); revalue(); }
        changed();
      } }, h('option', { value: '' }, 'No task'), list.map((x) => h('option', { value: x.id, selected: x.id === cur }, x.title))) : h('span.muted', { style: { paddingLeft: '12px' } }, '—'));
    };
    const phase = h('select.input.w-pick', { 'aria-label': 'Phase', onchange: (e) => {
      const n = e.target.value === '' ? null : Number(e.target.value);
      setEdit('entries', t.id, 'phase', n, t.phase ?? null);
      const cur = edited('entries', t, 'taskId');
      if (cur && store.task(cur)?.phase !== n) setEdit('entries', t.id, 'taskId', null, t.taskId || null);
      drawTask(); revalue(); changed();
    } }, phaseOptions(edited('entries', t, 'phase')));
    if (t.jobId) drawTask();
    revalue();
    return h('tr', { oncontextmenu: (e) => { if (e.target.matches('input')) return; e.preventDefault(); entryMenu(t, { x: e.clientX, y: e.clientY }); } },
      h('td', dateCell('entries', t, t.date, 'Date', changed)),
      h('td', t.jobId ? phase : h('span', { style: { paddingLeft: '12px', whiteSpace: 'nowrap' } }, h(`span.cat-dot.cat-${catOf(t)}`), ' Lead and design'), t.phaseGuessed ? h('span.sub', { style: { paddingLeft: '12px' } }, 'guessed') : null),
      taskCell,
      h('td', textCell('entries', t, 'note', 'Note', changed, { placeholder: 'Note' })),
      h('td.r', numberCell({ bag: 'entries', id: t.id, key: 'minutes', was: entryMinutes(t), show: hoursInput, parse: (x) => { const m = parseHours(x); return m > 0 && m <= 1440 ? m : NaN; }, mode: null, label: 'Hours', tab: 'time', msg: `Use a length for the time entry, ${HOURS_LIKE}, up to a day.`, changed, after: showValue })),
      value, actions);
  }

  const table = entries.length ? h('div', { style: { overflowX: 'auto' } }, h('table.table.edit-table',
    h('thead', h('tr', h('th', 'Date'), h('th', 'Phase'), h('th', 'Task'), h('th', 'Note'), h('th.r', 'Hours'), h('th.r', `At ${money(shopRate, { whole: true })}`), h('th', h('span.sr-only', 'Actions')))),
    h('tbody', shown.map(row))))
    : h('p.muted', { style: { margin: 0 } }, 'No time on this job yet.');

  host.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px' } },
    h('div.card.pad', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' } },
      lead ? h('div.stat', h('p.eyebrow', 'Lead and design'), h('div.val', `${hours(lead)} h`), h('div.note', 'Overhead, not billed')) : null,
      onThis ? h('span.chip.st-warn', icon('time'), 'Clock running on this job')
        : !isDone(job) ? h('button.btn.primary.lg.clock-go', { type: 'button', onclick: () => openClockSheet({ jobId: job.id }) }, icon('play', { size: 20 }), r ? 'Switch clock here' : 'Start clock') : null,
      h('button.btn', { type: 'button', onclick: () => openEntrySheet({ jobId: job.id }) }, icon('plus', { size: 18 }), 'Add time'),
      h('a.btn', { href: `#/profit/${job.id}` }, icon('profit', { size: 18 }), 'Profit detail')),
    h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' } },
      h('div', { style: { display: 'flex', alignItems: 'baseline' } }, h('h2.section-title', { style: { flex: 1 } }, 'Entries'), h('span.muted.num', `${entries.length}`)),
      table,
      entries.length > shown.length ? h('button.btn', { type: 'button', onclick: () => { S.allTime = true; ctx.redraw(); } }, `Show all ${entries.length}`) : null),
    byPhase));
}

// ---------- Materials ----------
// Addendum B: "From stock" pulls at the average cost when pulled, plus "Other costs" that never pass
// through inventory. Both count in running profit.
function materialsTab(host, ctx) {
  const { job, changed } = ctx;
  const p = ctx.profit();
  const moves = store.movesForJob(job.id);
  const uses = airtableUses(store.stockMoves(), job.id, { matchJob: jobMatcher(store.jobs(), store.clients()), costs: store.jobCosts().filter((c) => store.job(c.jobId)) });
  const inUses = new Set(uses.map((u) => u.cost?.id));
  const costs = store.costsForJob(job.id).filter((c) => !inUses.has(c.id)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const stockCents = moves.reduce((s, m) => s + Math.round(-(m.qty || 0) * (m.unitCostCents || 0)), 0);
  const otherCents = costs.reduce((s, c) => s + (c.amountCents || 0), 0);
  const legacy = (job.legacy?.materialsCents || 0) + (job.legacy?.hiredLaborCents || 0);
  const returned = new Map();
  for (const m of moves) if (m.kind === 'return' && m.returnOf) returned.set(m.returnOf, (returned.get(m.returnOf) || 0) + m.qty);

  const stockRows = moves.map((m) => {
    const it = store.item(m.itemId);
    const unit = m.unit || it?.unit || '';
    const back = returned.get(m.id) || 0;
    const left = m.kind === 'pull' ? -m.qty - back : 0;
    const day = localDate(new Date(m.at));
    const total = h('td.r.num', money(Math.round(-(m.qty || 0) * (m.unitCostCents || 0))));
    const name = h('td', it ? h('a', { href: `#/inventory/${it.id}` }, it.name) : (m.itemName || 'Deleted item'), m.kind === 'return' ? h('span.sub', 'Returned to stock') : null);
    if (m.kind !== 'pull') return h('tr', h('td.num', { style: { paddingLeft: '18px' } }, shortDate(m.at)), name, h('td.r.num', `${qtyText(-m.qty)} ${unit}`), h('td.r.num', money(Math.round(m.unitCostCents || 0))), total, h('td'));
    return h('tr',
      h('td', dateCell('moves', m, day, 'Date', changed)), name,
      h('td.r', h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        numberCell({ bag: 'moves', id: m.id, key: 'pulled', was: -m.qty, show: (v) => String(v), label: `Quantity of ${m.itemName || it?.name || 'item'}`, tab: 'materials',
          msg: back ? `Quantity can't be less than the ${qtyText(back)} already returned.` : 'Use a quantity above zero.',
          parse: (x) => { const v = /^\s*\d*\.?\d+\s*$/.test(x) ? pullQty(unit, Number(x)) : NaN; return v > 0 && v >= back ? v : NaN; },
          changed, after: (v) => { total.textContent = money(Math.round(v * (m.unitCostCents || 0))); } }), h('span.num', unit))),
      h('td.r.num', money(Math.round(m.unitCostCents || 0))), total,
      h('td.r', left > 0 ? h('button.btn', { type: 'button', onclick: () => returnSheet(m, left) }, 'Return')
        : isFullyReturned(m, moves.filter((x) => x.returnOf === m.id)) ? h('button.icon-btn', { type: 'button', 'aria-label': `Remove pull and return of ${it?.name || m.itemName || 'item'}`, title: 'Remove pull and return', onclick: async () => {
          if (!(await confirmSheet({ title: 'Remove this pull and its return?', message: `They cancel out, so ${job.name}'s cost and the stock count of ${it?.name || m.itemName || 'this item'} stay the same.`, confirmLabel: 'Remove both' }))) return;
          delete S.moves[m.id]; delete S.bad[`moves.${m.id}.pulled`];
          stock.removeReturnedPull(m);
        } }, icon('trash', { size: 18 })) : null));
  });
  const costRows = costs.map((c) => h('tr',
    h('td', dateCell('costs', c, c.date || '', 'Date', changed)),
    h('td', textCell('costs', c, 'vendor', 'Vendor', changed, { placeholder: 'Vendor' })),
    h('td', textCell('costs', c, 'description', 'What for', changed, { placeholder: 'What for' })),
    h('td', h('select.input.w-pick', { 'aria-label': 'Phase', onchange: (e) => { setEdit('costs', c.id, 'phase', e.target.value === '' ? null : Number(e.target.value), c.phase ?? null); changed(); } }, phaseOptions(edited('costs', c, 'phase')))),
    h('td.r', numberCell({ bag: 'costs', id: c.id, key: 'amountCents', was: c.amountCents, show: moneyInput, parse: parseMoney, label: 'Amount', tab: 'materials', msg: 'Use a number for the cost, like 850 or 850.00.', changed })),
    h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': `Delete ${c.vendor || c.description || 'cost'}`, title: 'Delete', onclick: async () => {
      if (await confirmSheet({ title: 'Delete this cost?', message: `${c.vendor || c.description} · ${money(c.amountCents)} comes off ${job.name}.` })) { delete S.costs[c.id]; delete S.bad[`costs.${c.id}.amountCents`]; store.remove('jobCosts', c.id, `Deleted ${c.vendor || 'cost'} from ${job.name}`); }
    } }, icon('trash', { size: 18 })))));

  const section = (title, total, table, empty) => h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, title), h('span.num', { style: { fontWeight: 600 } }, money(total))),
    table || h('p.muted', { style: { margin: 0 } }, empty));
  const sheet = (heads, rows) => h('div', { style: { overflowX: 'auto' } }, h('table.table.edit-table', h('thead', h('tr', heads, h('th', h('span.sr-only', 'Actions')))), h('tbody', rows)));

  host.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px' } },
    h('div.card.pad', { style: { display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' } },
      h('div.stat', h('p.eyebrow', 'Materials so far'), h('div.val', money(p.materialsCents)),
        S.job.materialsEstimateCents ? h('div.note', `${Math.round((p.materialsCents / S.job.materialsEstimateCents) * 100)}% of the ${money(S.job.materialsEstimateCents)} estimate`) : null),
      legacy ? h('div.stat', h('p.eyebrow', 'From Airtable'), h('div.val', money(legacy)), h('div.note', 'Imported totals')) : null,
      h('div', { style: { flex: 1 } }),
      h('button.btn.primary', { type: 'button', onclick: () => openPullSheet({ jobId: job.id }) }, icon('box', { size: 18 }), 'Pull from stock'),
      h('button.btn', { type: 'button', onclick: () => openJobCostSheet({ jobId: job.id }) }, icon('plus', { size: 18 }), 'Other cost')),
    section('From stock', stockCents,
      stockRows.length ? sheet([h('th', 'Date'), h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'Unit cost'), h('th.r', 'Cost')], stockRows) : null,
      'Nothing pulled yet. Use Pull from stock after a CNC run or when you take finish off the shelf.'),
    section('Other costs', otherCents,
      costRows.length ? sheet([h('th', 'Date'), h('th', 'Vendor'), h('th', 'What for'), h('th', 'Phase'), h('th.r', 'Amount')], costRows) : null,
      'Outsourced finishing (e.g. Roberts Refinishing), one-off purchases, delivery fees and subcontractors go here.'),
    airtableUseSection(job, uses, changed)));
}

// Airtable Job Orders that name this job. Only a record until "Count in job cost" makes a job cost of
// each one, at today's average (Airtable kept no old prices), which can be typed over. Never touches stock.
function airtableUseSection(job, uses, changed) {
  if (!uses.length) return null;
  const inTotals = !!job.legacy?.materialsCents; // 2016-2021 jobs: the imported totals already have these
  const open = uses.filter((u) => !u.cost);
  const counted = uses.filter((u) => u.cost);
  const today = (list) => list.reduce((s, { move }) => s + (useCostCents(move, store.item(move.itemId)) || 0), 0);
  const countedCents = counted.reduce((s, { cost }) => s + (cost.amountCents || 0), 0);
  const noPrice = uses.filter(({ move, cost }) => (cost ? !cost.amountCents : useCostCents(move, store.item(move.itemId)) == null)).length;

  const trs = uses.map(({ move: m, cost }) => {
    const it = store.item(m.itemId);
    const now = useCostCents(m, it);
    return h('tr',
      h('td.num', shortDate(m.at)),
      h('td', it ? h('a', { href: `#/inventory/${it.id}` }, it.name) : (m.itemName || 'Deleted item'), m.note ? h('span.sub', m.note) : null),
      h('td.r.num', `${qtyText(-(m.qty || 0))} ${m.unit || it?.unit || ''}`),
      h('td.r.num.muted', now != null ? money(now) : '—'),
      inTotals ? null : h('td.r', cost
        ? numberCell({ bag: 'costs', id: cost.id, key: 'amountCents', was: cost.amountCents, show: moneyInput, parse: parseMoney, label: `Job cost of ${it?.name || m.itemName || 'item'}`, tab: 'materials', msg: 'Use a number for the cost, like 850 or 850.00.', changed })
        : h('span.muted', 'Not counted')),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': `Edit entry for ${it?.name || m.itemName || 'item'}`, title: 'Edit entry', onclick: () => openStockEntrySheet(m.id, { onSave: () => {
        if (cost) { delete S.costs[cost.id]; delete S.bad[`costs.${cost.id}.amountCents`]; }
      } }) }, icon('edit', { size: 18 }))));
  });
  const labels = [...new Set(uses.map((u) => u.move.jobLabel).filter(Boolean))];
  const what = inTotals ? 'Already part of the imported Airtable totals above.'
    : open.length ? 'Not in the job\'s cost until you count it. Skip that if you already entered these materials under From stock or Other costs.'
      : 'Counted in the job\'s cost at the average price on the day you counted it. Type over an amount if you know what you paid.';
  const takeOut = () => {
    for (const { cost } of counted) { delete S.costs[cost.id]; delete S.bad[`costs.${cost.id}.amountCents`]; }
    stock.uncountAirtableUses(job.id, counted.map((u) => u.cost));
  };
  return h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, 'From Airtable inventory'),
      counted.length ? h('span.num', { style: { fontWeight: 600 } }, money(countedCents)) : h('span.num.muted', `≈ ${money(today(uses))} at today's prices`)),
    h('p.muted', { style: { margin: 0, fontSize: '13.5px' } }, labels.length ? `Airtable Job Orders for “${labels.join('”, “')}”. ` : '', `${what} Counting them never changes stock.`),
    !inTotals && noPrice ? h('p.muted', { style: { margin: 0, fontSize: '13.5px' } }, `${noPrice === 1 ? '1 item has' : `${noPrice} items have`} no price in the hub. ${open.length ? `Count ${noPrice === 1 ? 'it' : 'them'}, then type the cost.` : 'Type the cost in the last column.'}`) : null,
    h('div', { style: { overflowX: 'auto' } }, h(`table.table${counted.length ? '.edit-table' : ''}`,
      h('thead', h('tr', h('th', 'Date'), h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'At today\'s avg'), inTotals ? null : h('th.r', 'In job cost'), h('th', h('span.sr-only', 'Actions')))),
      h('tbody', trs))),
    inTotals ? null : h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' } },
      counted.length ? h('button.btn', { type: 'button', onclick: takeOut }, 'Take out of job cost') : null,
      open.length ? h('button.btn.primary', { type: 'button', onclick: () => stock.countAirtableUses(job.id, open.map((u) => u.move)) }, icon('plus', { size: 18 }), `Count in job cost · ${money(today(open))}`) : null));
}

function returnSheet(move, max) {
  const it = store.item(move.itemId);
  let q = it && !unitInfo(it.unit).whole ? max : 1;
  const { close } = openSheet({
    title: 'Return to stock',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p', { style: { margin: 0 } }, `Put ${it?.name || 'this item'} back on the shelf at ${money(Math.round(move.unitCostCents))} each, the cost it left at. The job is credited.`),
      stepper({ value: q, unit: move.unit || it?.unit, min: 0, onChange: (v) => { q = Math.min(v, max); } })),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { if (q > 0) stock.returnToStock(move, q); close(); } }, 'Return'),
    ],
  });
}

// ---------- Change orders ----------
// Agreed changes to the job's price. The quote and estimates on the job include them (lib/profit.js),
// so profit and every report count them once the job is saved.
function changesTab(host, { changed, recount, fields, countChanges }) {
  const list = h('div');
  const totals = h('div.co-totals');
  const apply = (next) => { Object.assign(S.job, withChangeOrders(S.job, next)); fields.refresh(); recount(); countChanges(); drawTotals(); changed(); };
  const set = (id, key, value) => apply(S.job.changeOrders.map((c) => (c.id === id ? { ...c, [key]: value } : c)));

  function drawTotals() {
    const t = changeOrderTotals(S.job);
    const line = (label, value, cls = '') => h(`div${cls}`, h('span', label), h('span.num', value));
    clear(totals).append(...(t.count ? [
      line('Original quote', money(originalQuote(S.job))),
      line('Change orders', money(t.amountCents)),
      line('Quote now', money(S.job.quoteCents), '.sum'),
      S.job.quoteCents == null ? h('p.muted', 'This job has no quote yet. Enter the original quote at the top, and these are added to it.') : ''] : []));
  }
  function row(c) {
    const name = c.description || 'change order';
    const num = (key, label, show, parse, msg, attrs = {}) => {
      const k = `changes.${c.id}.${key}`;
      return h('label.field', label, h('input.input.num', { value: S.bad[k]?.text ?? show(c[key]), placeholder: '0.00', ...attrs, 'aria-invalid': S.bad[k] ? 'true' : null, oninput: (e) => {
        const v = parse(e.target.value);
        if (Number.isNaN(v)) { S.bad[k] = { tab: 'changes', msg, text: e.target.value }; e.target.setAttribute('aria-invalid', 'true'); changed(); return; }
        delete S.bad[k]; e.target.removeAttribute('aria-invalid');
        set(c.id, key, v);
      } }));
    };
    return h('div.co-row', { 'data-co': c.id },
      h('label.field.co-date', 'Date', h('input.input.num', { type: 'date', value: c.date || '', onchange: (e) => set(c.id, 'date', e.target.value || null) })),
      h('label.field.co-desc', 'Description', h('textarea.input', { rows: 1, placeholder: 'e.g. Add two drawers to the left side', oninput: (e) => { set(c.id, 'description', e.target.value); } }, c.description)),
      num('amountCents', 'Amount', moneyInput, parseMoney, 'Use a number for the change order, like 600 or -150.', { 'data-amount': true }),
      num('estMinutes', 'Extra hours', hoursInput, (x) => parseHours(x) || (Number.isNaN(parseHours(x)) ? NaN : null), `Use a length for the extra hours, ${HOURS_LIKE}.`, { placeholder: 'Optional' }),
      num('materialsCents', 'Extra materials', moneyInput, parseMoney, 'Use a number for the extra materials, like 120.', { inputmode: 'text', placeholder: 'Optional' }),
      h('button.icon-btn', { type: 'button', 'aria-label': `Delete ${name}`, title: 'Delete', onclick: () => {
        const before = S.job.changeOrders;
        const at = before.findIndex((x) => x.id === c.id);
        const gone = before[at];
        for (const k of Object.keys(S.bad)) if (k.startsWith(`changes.${c.id}.`)) delete S.bad[k];
        apply(before.filter((x) => x.id !== c.id)); draw();
        if (!realChanges([gone]).length) return;
        const page = S.id;
        toast('Change order taken off. Save to keep it that way.', { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => {
          if (S?.id !== page || S.job.changeOrders.some((x) => x.id === gone.id)) return;
          const now = [...S.job.changeOrders]; now.splice(at, 0, gone); apply(now); draw(); toast('Put back');
        } }, 'Undo') });
      } }, icon('trash', { size: 18 })));
  }
  function draw() {
    clear(list).append(...(S.job.changeOrders.length ? S.job.changeOrders.map(row)
      : [h('p.muted', { style: { margin: '0 0 4px' } }, 'When the client agrees to a change, add it here. Its amount is added to the quote, and the original quote stays on record.')]));
    drawTotals();
  }
  draw();
  host.append(h('div.card.pad.co-card',
    h('h2.section-title', 'Change orders'),
    list,
    h('div', h('button.btn', { type: 'button', onclick: () => {
      apply([...S.job.changeOrders, { id: newId(), date: localDate(), description: '', amountCents: null, estMinutes: null, materialsCents: null }]);
      draw();
      list.lastElementChild.querySelector('textarea').focus();
    } }, icon('plus', { size: 18 }), 'Add change order')),
    totals,
    h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'For a credit, put a minus in front of the amount. Extra hours and materials are added to the job\'s estimates.')));
  if (S.focus === 'noAmount') {
    delete S.focus;
    const c = S.job.changeOrders.find((x) => x.amountCents == null);
    const el = list.querySelector(`[data-co="${c?.id}"] [data-amount]`);
    el?.setAttribute('aria-invalid', 'true'); el?.focus();
  }
}

// ---------- Notes ----------
function notesTab(host, { changed }) {
  host.append(h('div.card.pad', h('label.field', 'Notes', h('textarea.input', { rows: 14, oninput: (e) => { S.job.notes = e.target.value; changed(); } }, S.job.notes || ''))));
}
