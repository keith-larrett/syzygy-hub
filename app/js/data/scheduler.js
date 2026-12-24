// Schedule (Gantt) actions (Phase 5). Every change is one store.batch with an undo label, and jobs
// that follow a changed job (directly or down a chain) move in the same batch, so one Ctrl-Z puts
// the whole schedule back.
import * as store from './store.js';
import {
  cascade, shiftJob, setJobDates, setPhaseDates, spreadPhases, joinPhases, jobSpan, makesLoop, daysFromEstimate, scheduledDates,
  endFor, addWorkdays, onOrAfterWorkday, followerStart, workdaysBetween, workdayDelta,
} from '../lib/schedule.js';
import { localDate } from '../lib/time.js';
import { isDone } from '../lib/job-lists.js';

const wd = () => store.settings().workDays || [1, 2, 3, 4, 5];
export const hoursPerDay = () => store.settings().scheduleHoursPerDay || 6;
const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
export { fmt as dayLabel };

/** Write a set of job changes, plus every follower they move, as one undoable step. */
function commit(changed, label) {
  const all = cascade(store.jobs(), changed, wd());
  const ops = [...all].map(([id, { plan, phases }]) => ({ type: 'merge', coll: 'jobs', id, data: { plan: { after: null, afterType: 'finish', ...plan }, phases } }));
  const moved = all.size - changed.size;
  store.batch(ops, `${label}${moved > 0 ? `; ${moved} ${moved === 1 ? 'job' : 'jobs'} after it followed` : ''}`);
  return all;
}

/** A follower moved by hand stops following (its dates are now Keith's). */
const unlinkIfMoved = (j, r) => (j.plan?.after ? { ...r, plan: { ...r.plan, after: null } } : r);

export function moveJob(id, n) {
  const j = store.job(id);
  if (!j || !n) return;
  const r = unlinkIfMoved(j, shiftJob(j, n, wd()));
  commit(new Map([[id, r]]), `Moved ${j.name} to ${fmt(r.plan.start)}${j.plan?.after ? ' (no longer tied to the job before it)' : ''}`);
}
export function setDates(id, start, end) {
  const j = store.job(id);
  if (!j) return;
  const before = jobSpan(j);
  let r = setJobDates(j, start, end, wd());
  if (before && before.start !== r.plan.start) r = unlinkIfMoved(j, r);
  commit(new Map([[id, r]]), `${j.name} now ${fmt(r.plan.start)} to ${fmt(r.plan.end)}`);
}
export function setPhase(id, n, start, end, { push = false } = {}) {
  const j = store.job(id);
  if (!j) return;
  const r = setPhaseDates(j, n, start, end, { push, workDays: wd() });
  const p = r.phases.find((x) => x.n === n);
  commit(new Map([[id, r]]), `${j.name}: ${p?.name || 'phase'} ${fmt(p.start)} to ${fmt(p.end)}${push ? ', later phases pushed' : ''}`);
}
export function setPhaseDone(id, n, done = true) {
  const j = store.job(id);
  if (!j) return;
  const phases = (j.phases || []).map((p) => (p.n === n ? { ...p, done } : p));
  store.update('jobs', id, { phases }, `${j.name}: ${phases.find((p) => p.n === n)?.name} ${done ? 'done' : 'not done'}`);
}
/** Split the job's bar into one bar per phase, sized by estimated hours. */
export function splitIntoPhases(id) {
  const j = store.job(id);
  const sp = j && jobSpan(j);
  if (!sp) return;
  store.update('jobs', id, { phases: spreadPhases(j, sp.start, sp.end, wd()), plan: { after: null, afterType: 'finish', ...j.plan, ...sp } }, `${j.name} split into phases`);
}
export function joinIntoOne(id) {
  const j = store.job(id);
  if (!j) return;
  const r = joinPhases(j);
  store.update('jobs', id, r, `${j.name} shown as one bar`);
}
/**
 * Put an unplaced job on the schedule: from `start` (default: the next working day after the last
 * job on the schedule ends), as long as its estimate needs (default 10 working days).
 */
export function place(id, start = null) {
  const j = store.job(id);
  if (!j) return;
  const days = daysFromEstimate(j, hoursPerDay()) || 10;
  const from = onOrAfterWorkday(start || nextFreeDay(), wd());
  const end = endFor(from, days, wd());
  const phases = (j.phases || []).some((p) => p.start) ? spreadPhases(j, from, end, wd()) : j.phases;
  store.update('jobs', id, { plan: { after: null, afterType: 'finish', ...(j.plan || {}), start: from, end, order: Date.now() }, phases: phases || [] }, `${j.name} placed ${fmt(from)} to ${fmt(end)}`);
}
/** The first working day after every open job on the schedule ends (or today). */
export function nextFreeDay() {
  const today = localDate();
  let last = null;
  for (const j of store.jobs()) {
    const sp = isDone(j) ? null : scheduledDates(j);
    if (sp && (!last || sp.end > last)) last = sp.end;
  }
  return last && last >= today ? addWorkdays(last, 1, wd()) : onOrAfterWorkday(today, wd());
}
export function unplace(id) {
  const j = store.job(id);
  if (!j) return;
  const ops = [{ type: 'merge', coll: 'jobs', id, data: { plan: { start: null, end: null, after: null, afterType: 'finish' }, phases: (j.phases || []).map(({ start, end, ...p }) => p) } }];
  for (const f of store.jobs()) if (f.plan?.after === id) ops.push({ type: 'merge', coll: 'jobs', id: f.id, data: { plan: { ...f.plan, after: null } } });
  store.batch(ops, `${j.name} taken off the schedule`);
}
/** Make a job start after another one (finish) or with it (start); it moves to fit at once. */
export function follow(id, parentId, afterType = 'finish') {
  const j = store.job(id); const p = store.job(parentId);
  if (!j || !p) return false;
  if (makesLoop(store.jobs(), id, parentId)) return false;
  const ps = jobSpan(p);
  const sp = jobSpan(j);
  let r = { plan: { ...(j.plan || {}), after: parentId, afterType }, phases: j.phases || [] };
  if (ps) {
    const want = followerStart(ps, afterType, wd());
    if (sp) r = { ...shiftJob({ ...j, plan: r.plan }, workdayDelta(onOrAfterWorkday(sp.start, wd()), want, wd()), wd()) };
    else { const days = daysFromEstimate(j, hoursPerDay()) || 10; r.plan = { ...r.plan, start: want, end: endFor(want, days, wd()) }; }
    r.plan = { ...r.plan, after: parentId, afterType };
  }
  commit(new Map([[id, r]]), `${j.name} now starts ${afterType === 'start' ? 'with' : 'after'} ${p.name}`);
  return true;
}
export function unfollow(id) {
  const j = store.job(id);
  if (!j?.plan?.after) return;
  const p = store.job(j.plan.after);
  store.update('jobs', id, { plan: { ...j.plan, after: null } }, `${j.name} no longer tied to ${p?.name || 'the job before it'}`);
}
/**
 * Save the schedule sheet: the job's dates (or its phases' dates), what it starts after, and which
 * phases are done. A job that starts after another is moved to fit; jobs after this one follow.
 */
export function saveSchedule(id, { start, end, phases, after = null, afterType = 'finish' }) {
  const j = store.job(id);
  if (!j) return;
  let r;
  if (phases && phases.some((p) => p.start && p.end)) {
    const next = { ...j, phases };
    r = { plan: { ...(j.plan || {}), ...(jobSpan(next) || {}) }, phases };
  } else r = setJobDates({ ...j, phases: phases || j.phases }, start, end, wd());
  r.plan = { ...r.plan, after: after || null, afterType };
  const p = after && store.job(after);
  const ps = p && jobSpan(p);
  if (ps && !makesLoop(store.jobs(), id, after)) {
    const want = followerStart(ps, afterType, wd());
    r = shiftJob({ ...j, ...r }, workdayDelta(onOrAfterWorkday(r.plan.start, wd()), want, wd()), wd());
    r.plan = { ...r.plan, after, afterType };
  } else r.plan.after = null;
  commit(new Map([[id, r]]), `Schedule saved for ${j.name}`);
}

/** Working days on the bar (for labels). */
export const barDays = (start, end) => workdaysBetween(start, end, wd());
export { wd as workDays };
