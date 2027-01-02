// Merging one job into another. Pure functions, tested in tests/merge-jobs.test.js.
//
// The job that stays (`keep`) takes over everything recorded on the other one (`from`): time, stock
// pulls, costs, tasks, time blocks, deliveries, ScratchPad files, phases and change orders. Quotes and estimates add up.
// `from` is then deleted, and keep.mergedFrom remembers what it was:
//   [{ id, name, number, startDate, quoteCents, materialsEstimateCents, estMinutes, at }]

import { combinedMoney, estimatedMinutes, phaseEstimate } from './profit.js';
import { nextPhaseNumber, isUnbilledPhase } from './phases.js';
import { jobSpan, makesLoop } from './schedule.js';

const fold = (s) => String(s || '').trim().toLowerCase();
const samePhase = (a, b) => fold(a.name) === fold(b.name) && (a.billable !== false) === (b.billable !== false);
const noDates = ({ start, end, ...p }) => p;

/**
 * One list of phases from two. Phases with the same name become one, with both jobs' tasks and hours.
 * The rest keep their place in the order, with numbers nothing on `keep` has used.
 *   used: phase numbers anything on `keep` points at;  recorded: those anything on `from` points at
 *   dates: true to bring the dates of from's phases along;  title(n, text): a task's title in phase n of `keep`
 * Returns { phases, map: from's phase number -> keep's, added: [names] }.
 */
export function mergePhases(keep = [], from = [], { used = [], recorded = [], dates = false, title = (n, t) => t } = {}) {
  const phases = keep.map((p) => ({ ...p }));
  const map = new Map();
  const added = [];
  const has = new Set(recorded);
  let next = nextPhaseNumber(keep, used);
  // Until one of its phases is found on `keep`, new ones go last, but before Close-out.
  let at = phases.length && isUnbilledPhase(phases.at(-1).name) && phases.length > 1 ? phases.length - 2 : phases.length - 1;
  for (const p of from) {
    const on = p.on !== false;
    const i = phases.findIndex((x) => samePhase(x, p) && ![...map.values()].includes(x.n));
    if (i >= 0) {
      const k = phases[i];
      map.set(p.n, k.n);
      at = i;
      if (!on) continue;
      const wasOn = k.on !== false;
      const done = !wasOn ? p.done : k.done === true && p.done !== true ? false : k.done;
      phases[i] = {
        ...k, on: true, estMinutes: phaseEstimate(k) + phaseEstimate(p),
        steps: [...(wasOn ? k.steps || [] : []), ...(p.steps || []).map((t) => title(k.n, t))],
        ...(done != null ? { done } : {}),
        ...(dates && p.start && !k.start ? { start: p.start, end: p.end } : {}),
      };
      continue;
    }
    if (!on && !has.has(p.n)) continue; // switched off and never used: nothing to keep
    const lead = p.n === 0 && p.billable === false && !phases.some((x) => x.n === 0) && !used.includes(0);
    const n = lead ? 0 : next++;
    map.set(p.n, n);
    phases.splice(++at, 0, { ...(dates ? p : noDates(p)), n });
    if (on) added.push(p.name);
  }
  return { phases, map, added };
}

/**
 * Work out a merge without writing anything.
 *   keep, from: jobs as the screens see them;  name: what the merged job is called
 *   jobs: all jobs (for what follows what on the Schedule)
 *   mine: { tasks, used } of keep;  theirs: from's { timeEntries, leadEntries, stockMoves, jobCosts, tasks, blocks, deliveries, scratchFiles }
 *   myBlocks: keep's blocks, renamed along with it;  jobMap: settings.tsheetsJobMap
 * Returns { ops (for store.batch), job (merged), records (from's, moved), added, renamed, schedule, unlinked }.
 *   schedule: 'keep' | 'from' | null, whose dates the job has;  unlinked: jobs that no longer follow `from`
 */
export function planMerge({ keep, from, name = keep.name, jobs = [], mine = {}, theirs = {}, myBlocks = [], jobMap = {}, now = new Date().toISOString() }) {
  const get = (k) => theirs[k] || [];
  const merge = (coll, id, data) => ({ type: 'merge', coll, id, data });
  const live = (t) => !t.carriedTo;

  const spanKeep = jobSpan(keep); const spanFrom = jobSpan(from);
  const adopt = !spanKeep && !!spanFrom;

  // A task both jobs have in the same phase gets the job's name behind it, to tell the two apart.
  const taken = new Set([
    ...(keep.phases || []).filter((p) => p.on !== false).flatMap((p) => (p.steps || []).map((t) => `${p.n}|${fold(t)}`)),
    ...(mine.tasks || []).filter(live).map((t) => `${t.phase ?? null}|${fold(t.title)}`)]);
  const title = (n, t) => (taken.has(`${n}|${fold(t)}`) ? `${t} (${from.name})` : t);

  const recorded = [...get('timeEntries'), ...get('stockMoves'), ...get('jobCosts'), ...get('tasks'), ...get('blocks')].map((x) => x.phase).filter((n) => n != null);
  if (get('leadEntries').length) recorded.push(0);
  const { phases, map, added } = mergePhases(keep.phases, from.phases, { used: mine.used, recorded, dates: adopt, title });
  // A number for a phase that was deleted mustn't land on one of keep's: it goes to "No phase".
  const phaseOf = (x) => (x.phase == null ? null : map.get(x.phase) ?? null);
  const place = (x) => ({ jobId: keep.id, ...(x.phase != null ? { phase: phaseOf(x) } : {}) });

  const records = {};
  for (const k of ['timeEntries', 'stockMoves', 'jobCosts']) records[k] = get(k).map((x) => ({ ...x, ...place(x) }));

  let renamed = 0;
  const ops = [];
  for (const k of ['timeEntries', 'stockMoves', 'jobCosts']) for (const x of get(k)) ops.push(merge(k, x.id, place(x)));
  for (const t of get('leadEntries')) ops.push(merge('timeEntries', t.id, { aboutJobId: keep.id }));
  for (const t of get('tasks')) {
    const to = title(phaseOf(t), t.title);
    if (to !== t.title) renamed++;
    ops.push(merge('tasks', t.id, { ...place(t), ...(to !== t.title ? { title: to } : {}) }));
  }
  for (const b of get('blocks')) ops.push(merge('blocks', b.id, { ...place(b), ...(b.title === from.name && name !== b.title ? { title: name } : {}) }));
  if (name !== keep.name) for (const b of myBlocks) if (b.title === keep.name) ops.push(merge('blocks', b.id, { title: name }));
  for (const d of get('deliveries')) ops.push(merge('deliveries', d.id, { jobId: keep.id }));
  for (const f of get('scratchFiles')) ops.push(merge('scratchFiles', f.id, { jobId: keep.id, clientId: keep.clientId ?? null }));

  // The Schedule: keep's own dates, or from's when it had none. Nobody else's dates move.
  const patch = {
    name, phases, ...combinedMoney(keep, from), phaseHours: true,
    mergedFrom: [...(keep.mergedFrom || []), ...(from.mergedFrom || []), {
      id: from.id, name: from.name, number: from.number ?? null, startDate: from.startDate || null, quoteCents: from.quoteCents ?? null,
      materialsEstimateCents: from.materialsEstimateCents ?? null, estMinutes: estimatedMinutes(from), at: now,
    }],
  };
  const formerNames = [...new Set([...(keep.formerNames || []), ...(from.formerNames || []), ...(name !== keep.name ? [keep.name] : [])])];
  if (formerNames.length) patch.formerNames = formerNames;
  if (from.notes?.trim()) patch.notes = [keep.notes?.trim(), `From ${from.name}:\n${from.notes.trim()}`].filter(Boolean).join('\n\n');
  for (const k of ['address', 'siteAddress']) if (!keep[k] && from[k]) patch[k] = from[k];
  if (from.startDate && (!keep.startDate || from.startDate < keep.startDate) && !spanKeep) patch.startDate = from.startDate;
  if (from.legacy) {
    patch.legacy = { ...from.legacy, ...(keep.legacy || {}) };
    for (const k of ['ownerMinutes', 'materialsCents', 'hiredLaborCents', 'hiredMinutes']) if (keep.legacy?.[k] || from.legacy[k]) patch.legacy[k] = (keep.legacy?.[k] || 0) + (from.legacy[k] || 0);
  }
  const loops = (id, parent) => makesLoop(jobs, id, parent);
  if (adopt) {
    const after = from.plan?.after;
    patch.plan = { afterType: 'finish', ...from.plan, after: after && after !== keep.id && !loops(keep.id, after) ? after : null };
  } else if (keep.plan?.after === from.id) patch.plan = { ...keep.plan, after: null };
  const unlinked = [];
  for (const j of jobs) {
    if (j.id === keep.id || j.plan?.after !== from.id) continue;
    if (adopt && !loops(keep.id, j.id)) ops.push(merge('jobs', j.id, { plan: { ...j.plan, after: keep.id } }));
    else { ops.push(merge('jobs', j.id, { plan: { ...j.plan, after: null } })); unlinked.push(j.name); }
  }

  // TSheets imports remember which hub job each TSheets job went to.
  const sheets = Object.fromEntries(Object.entries(jobMap || {}).filter(([, id]) => id === from.id).map(([k]) => [k, keep.id]));
  if (Object.keys(sheets).length) ops.push(merge('settings', 'main', { tsheetsJobMap: { ...jobMap, ...sheets } }));

  ops.push(merge('jobs', keep.id, patch), { type: 'delete', coll: 'jobs', id: from.id });
  return { ops, job: { ...keep, ...patch }, records, added, renamed, schedule: spanKeep ? 'keep' : adopt ? 'from' : null, unlinked };
}
