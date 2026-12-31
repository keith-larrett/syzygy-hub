// Gantt schedule maths (Phase 5). Pure functions, no DOM, so they run under `node --test`.
//
// The schedule lives on the jobs themselves, so it can never drift from them:
//   job.plan   = { start, end, after, afterType, order, ganttId }
//                start/end 'YYYY-MM-DD' (inclusive); after = jobId this job follows;
//                afterType 'finish' (starts the next working day after it ends) or 'start' (starts with it).
//   job.phases[i].start / .end  optional dates for that phase's bar; phases[i].done marks it finished.
// When a job's phases have dates, the job's own start/end are the span of its phases.
// All lengths are counted in working days (Settings > working days, Mon–Fri by default).

import { addDays, localDate, weekStart } from './time.js';
import { phaseEstimate } from './profit.js';
import { isDone, statusRank, SCHEDULE_STATUSES } from './job-lists.js';

const DEFAULT_DAYS = [1, 2, 3, 4, 5];
const dow = (d) => new Date(`${d}T12:00:00`).getDay();

export const isWorkday = (d, workDays = DEFAULT_DAYS) => workDays.includes(dow(d));
/** The day itself if it's a working day, else the next one. */
export function onOrAfterWorkday(d, workDays = DEFAULT_DAYS) {
  let x = d;
  for (let i = 0; i < 7 && !isWorkday(x, workDays); i++) x = addDays(x, 1);
  return x;
}
/** The day itself if it's a working day, else the one before. */
export function onOrBeforeWorkday(d, workDays = DEFAULT_DAYS) {
  let x = d;
  for (let i = 0; i < 7 && !isWorkday(x, workDays); i++) x = addDays(x, -1);
  return x;
}
/** Working days from a to b, both included (0 when b is before a). */
export function workdaysBetween(a, b, workDays = DEFAULT_DAYS) {
  if (!a || !b || b < a) return 0;
  let n = 0;
  for (let d = a, i = 0; d <= b && i < 4000; d = addDays(d, 1), i++) if (isWorkday(d, workDays)) n++;
  return n;
}
/** Move n working days from a working day (n may be negative). */
export function addWorkdays(d, n, workDays = DEFAULT_DAYS) {
  let x = d;
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n), i = 0; left > 0 && i < 4000; i++) {
    x = addDays(x, step);
    if (isWorkday(x, workDays)) left--;
  }
  return x;
}
/** End date for a bar of `len` working days starting on `start`. */
export const endFor = (start, len, workDays = DEFAULT_DAYS) => addWorkdays(onOrAfterWorkday(start, workDays), Math.max(1, len) - 1, workDays);
/** Signed working-day distance from a to b (both working days). */
export function workdayDelta(a, b, workDays = DEFAULT_DAYS) {
  if (a === b) return 0;
  return b > a ? workdaysBetween(a, b, workDays) - 1 : -(workdaysBetween(b, a, workDays) - 1);
}
/** Calendar days from a to b. */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/**
 * The stretch of days the Schedule draws: every job's dates, today and the day being looked at (`at`),
 * with `pad` days to spare on both sides, and never less than it has already grown to (`reach`).
 * Starts on the first day of a week. A job dated years off by mistake doesn't stretch it (scrolling still gets there).
 */
export function timelineRange(spans, { today, at = today, pad, reach = null }) {
  const lo = addDays(today, -3 * 365);
  const hi = addDays(today, 3 * 365);
  let a = at < today ? at : today;
  let b = at > today ? at : today;
  for (const sp of spans) {
    if (sp.start >= lo && sp.start < a) a = sp.start;
    if (sp.end <= hi && sp.end > b) b = sp.end;
  }
  let from = weekStart(addDays(a, -pad));
  let to = addDays(b, pad);
  if (reach && reach.from < from) from = weekStart(reach.from);
  if (reach && reach.to > to) to = reach.to;
  return { from, to };
}

/** Phases that get bars: switched on, and not lead and design (phase 0 happens before the job is booked). */
export const barPhases = (job) => (job.phases || []).filter((p) => p.on !== false && p.n !== 0);
export const phasesDated = (job) => barPhases(job).some((p) => p.start && p.end);

/** The job's span on the schedule, or null when it isn't placed yet. */
export function jobSpan(job) {
  const dated = barPhases(job).filter((p) => p.start && p.end);
  if (dated.length) {
    return { start: dated.reduce((m, p) => (p.start < m ? p.start : m), dated[0].start), end: dated.reduce((m, p) => (p.end > m ? p.end : m), dated[0].end) };
  }
  const p = job.plan;
  return p?.start && p?.end ? { start: p.start, end: p.end } : null;
}

// ---------- The order jobs are listed in, on the Schedule and on the Jobs list ----------

/**
 * Rows { j, sp } as the Schedule lists them: earliest start first, with a client's jobs kept together
 * where the first of them falls. `clientKey(job)` says whose job it is. Returns a Map of key -> rows.
 */
export function scheduleGroups(placed, clientKey) {
  const groups = new Map();
  for (const x of [...placed].sort((a, b) => a.sp.start.localeCompare(b.sp.start) || (a.j.plan?.order ?? 0) - (b.j.plan?.order ?? 0))) {
    const key = clientKey(x.j);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  return groups;
}
/** Jobs under "Not yet placed": most active status first, then newest. */
export const unplacedOrder = (jobs) => [...jobs].sort((a, b) => statusRank(a.status) - statusRank(b.status) || (b.startDate || '').localeCompare(a.startDate || ''));

/** Ids of the unfinished jobs on the Schedule, top to bottom, those not yet placed last. */
export function scheduleOrder(jobs, clientKey) {
  const open = jobs.filter((j) => !isDone(j) && jobState(j)).map((j) => ({ j, sp: jobSpan(j) }));
  return [...scheduleGroups(open.filter((x) => x.sp), clientKey).values()].flat().map((x) => x.j)
    .concat(unplacedOrder(open.filter((x) => !x.sp).map((x) => x.j))).map((j) => j.id);
}

/** Working days a job needs from its estimate, at so many shop hours a day. */
export function daysFromEstimate(job, hoursPerDay = 6) {
  const min = job.estMinutes ?? barPhases(job).filter((p) => p.billable !== false).reduce((n, p) => n + (p.estMinutes || 0), 0);
  return min ? Math.max(1, Math.ceil(min / 60 / hoursPerDay)) : 0;
}

/**
 * Split a job's dates across its phases (in order), each getting a share of the working days
 * in proportion to its estimated hours, when it has them. Otherwise phases already on the
 * schedule keep their proportions, and phases placed for the first time get equal shares. Every phase
 * gets at least one day; with more phases than days, short phases share a day.
 * Returns a new phases array.
 */
export function spreadPhases(job, start, end, workDays = DEFAULT_DAYS) {
  const s = onOrAfterWorkday(start, workDays);
  const total = Math.max(1, workdaysBetween(s, end, workDays));
  const bars = barPhases(job);
  const est = bars.map((p) => phaseEstimate(p));
  const weights = est.some((x) => x > 0) ? est : bars.map((p) => (p.start && p.end ? workdaysBetween(p.start, p.end, workDays) : 0));
  const anyWeight = weights.some((w) => w > 0);
  const w = anyWeight ? weights.map((x) => x || Math.max(...weights) * 0.05) : bars.map(() => 1);
  const sum = w.reduce((a, b) => a + b, 0);
  const edge = [0];
  for (let i = 0, cum = 0; i < bars.length; i++) { cum += w[i]; edge.push(Math.round((cum / sum) * total)); }
  const dates = new Map();
  for (let i = 0; i < bars.length; i++) {
    const from = Math.min(total - 1, edge[i]);
    const to = Math.max(from, Math.min(total - 1, edge[i + 1] - 1));
    dates.set(bars[i].n, { start: addWorkdays(s, from, workDays), end: addWorkdays(s, to, workDays) });
  }
  return (job.phases || []).map((p) => (dates.has(p.n) ? { ...p, ...dates.get(p.n) } : p));
}

/** Take the phase dates off (the job keeps its overall dates). */
export function joinPhases(job) {
  const sp = jobSpan(job);
  return { plan: { ...(job.plan || {}), ...(sp || {}) }, phases: (job.phases || []).map(({ start, end, ...p }) => p) };
}

/** Shift a whole job (its dates and any phase dates) by n working days. Returns { plan, phases }. */
export function shiftJob(job, n, workDays = DEFAULT_DAYS) {
  const mv = (d) => (d ? addWorkdays(onOrAfterWorkday(d, workDays), n, workDays) : d);
  const phases = (job.phases || []).map((p) => (p.start && p.end ? { ...p, start: mv(p.start), end: mv(p.end) } : p));
  const sp = job.plan?.start ? { start: mv(job.plan.start), end: mv(job.plan.end) } : {};
  const plan = { ...(job.plan || {}), ...sp };
  const next = { ...job, plan, phases };
  return { plan: { ...plan, ...(jobSpan(next) || {}) }, phases };
}

/** Place a job's span at start..end. Dated phases are re-spread over the new dates. */
export function setJobDates(job, start, end, workDays = DEFAULT_DAYS) {
  const s = onOrAfterWorkday(start, workDays);
  const e = end < s ? s : onOrBeforeWorkday(end, workDays) < s ? s : onOrBeforeWorkday(end, workDays);
  const phases = phasesDated(job) ? spreadPhases(job, s, e, workDays) : (job.phases || []);
  return { plan: { ...(job.plan || {}), start: s, end: e }, phases };
}

/**
 * Move or stretch one phase bar to start..end. With push, every phase that started after it
 * shifts by the same number of working days as its end moved (spec 7, push later).
 * Returns { plan, phases } with the job's span updated.
 */
export function setPhaseDates(job, n, start, end, { push = false, workDays = DEFAULT_DAYS } = {}) {
  const me = (job.phases || []).find((p) => p.n === n);
  if (!me) return { plan: job.plan, phases: job.phases };
  const s = onOrAfterWorkday(start, workDays);
  const e = Math.max(0, workdaysBetween(s, end, workDays)) ? onOrBeforeWorkday(end, workDays) : s;
  const delta = me.end ? workdayDelta(me.end, e, workDays) : 0;
  const phases = (job.phases || []).map((p) => {
    if (p.n === n) return { ...p, start: s, end: e };
    if (push && delta && me.start && p.start && p.end && p.on !== false && p.start > me.start) {
      return { ...p, start: addWorkdays(onOrAfterWorkday(p.start, workDays), delta, workDays), end: addWorkdays(onOrAfterWorkday(p.end, workDays), delta, workDays) };
    }
    return p;
  });
  const next = { ...job, phases };
  return { plan: { ...(job.plan || {}), ...(jobSpan(next) || {}) }, phases };
}

/** When a job that another follows changes, where must the follower start? */
export function followerStart(parentSpan, afterType = 'finish', workDays = DEFAULT_DAYS) {
  return afterType === 'start' ? onOrAfterWorkday(parentSpan.start, workDays) : addWorkdays(onOrBeforeWorkday(parentSpan.end, workDays), 1, workDays);
}

/**
 * Dependent bars follow (screen 25): after jobs change, move every job that starts after one of
 * them (directly or down a chain) so it starts on time, keeping its length in working days.
 * jobs: all jobs; changed: Map(jobId -> { plan, phases }) of edits already made.
 * Returns a Map of every job that changed (the edits plus the followers). Loops are ignored.
 */
export function cascade(jobs, changed, workDays = DEFAULT_DAYS) {
  const out = new Map(changed);
  const cur = (j) => (out.has(j.id) ? { ...j, ...out.get(j.id) } : j);
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const followers = new Map();
  for (const j of jobs) {
    const a = j.plan?.after;
    if (!a || !byId.has(a) || isDone(j)) continue;
    if (!followers.has(a)) followers.set(a, []);
    followers.get(a).push(j);
  }
  const queue = [...changed.keys()];
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const parent = byId.get(id) && cur(byId.get(id));
    const ps = parent && jobSpan(parent);
    if (!ps) continue;
    for (const f of followers.get(id) || []) {
      if (seen.has(f.id) && changed.has(f.id)) continue;
      const fj = cur(f);
      const fs = jobSpan(fj);
      const want = followerStart(ps, fj.plan.afterType, workDays);
      if (!fs) continue;
      const n = workdayDelta(onOrAfterWorkday(fs.start, workDays), want, workDays);
      if (n) out.set(f.id, shiftJob(fj, n, workDays));
      queue.push(f.id);
    }
  }
  return out;
}

/** Would making `id` follow `parentId` create a loop? */
export function makesLoop(jobs, id, parentId) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  for (let x = parentId, i = 0; x && i < 500; x = byId.get(x)?.plan?.after, i++) if (x === id) return true;
  return false;
}

/** The dates the job page and lists show: the bar's, for a job the Schedule shows. Otherwise null. */
export const scheduledDates = (job) => (SCHEDULE_STATUSES.has(job.status) ? jobSpan(job) : null);

/**
 * The filter group a job belongs to on the Schedule, from its status alone: 'notstarted' (both
 * Scheduled statuses), 'progress', 'complete', or null for one that isn't shown there.
 */
export function jobState(job) {
  if (!SCHEDULE_STATUSES.has(job.status)) return null;
  return job.status === 'closed' ? 'complete' : job.status === 'in-progress' ? 'progress' : 'notstarted';
}
/**
 * How a bar looks. A job's one bar goes by its status. When it's split into phases, a phase marked
 * done is complete, and the phases of a job in progress show where the plan says the work is today.
 */
export function barState(job, phase = null, today = localDate()) {
  const st = jobState(job);
  if (!phase || st === 'complete') return st;
  if (phase.done) return 'complete';
  if (st !== 'progress') return st;
  return phase.end < today ? 'complete' : phase.start <= today ? 'progress' : 'notstarted';
}

// ---------- The old Gantt app (syzygywoodworks.com/apps/gantt) ----------

const OLD_STATUS = { 'In Progress': 'in-progress', 'Not Started': 'production', 'On Hold': 'production', Complete: 'closed' };
export const oldStatus = (s) => OLD_STATUS[s] || 'production';

/**
 * The old app's projects with their dates resolved the way it drew them: a project that runs
 * "after finish of" another starts the next working day after it ends and keeps its length in
 * working days (its stored dates can be stale). Returns [{ ...project, start, end, days }].
 */
export function resolveOldGantt(projects, workDays = DEFAULT_DAYS) {
  const res = new Map(projects.map((p) => {
    const start = onOrAfterWorkday(p.start, workDays);
    const days = Math.max(1, workdaysBetween(start, p.end, workDays));
    return [p.id, { ...p, start, end: endFor(start, days, workDays), days }];
  }));
  for (let pass = 0; pass < projects.length; pass++) {
    let moved = false;
    for (const p of projects) {
      if (!p.dependsOn || p.concurrent) continue;
      const parent = res.get(p.dependsOn);
      if (!parent) continue;
      const me = res.get(p.id);
      const start = followerStart(parent, p.dependsOnType === 'start' ? 'start' : 'finish', workDays);
      if (start !== me.start) { me.start = start; me.end = endFor(start, me.days, workDays); moved = true; }
    }
    if (!moved) break;
  }
  return projects.map((p) => res.get(p.id));
}
