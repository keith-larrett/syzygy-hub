// The Status and Job Type lists, and how older jobs fit them. Pure data and functions, no DOM.
//
// Status ids 'quoted', 'in-progress' and 'closed' are from before the lists changed (v0.9.0); only
// their labels are new, so older jobs need no rewriting. The four statuses that went away are
// translated when a job is read (normaliseJob), and the old one is kept on `wasStatus`.
//
// Job Type (job.jobType) is the size of the job: $, $$ or $$$. Until v0.12.0 it could also be Career
// Capital or Shallow Work; those are activities now (lib/activities.js). A job that has one keeps it
// until it's changed by hand. job.type still holds the list before that ("Built-ins", ...), which no
// screen shows any more.

import { localDate } from './time.js';
import { markUnbilled, phaseMinutes } from './phases.js';
import { scheduledDates } from './schedule.js';

export const JOB_STATUSES = [
  { id: 'quoted', label: 'Estimate Submitted' },
  { id: 'unproductive', label: 'Unproductive Bid' },
  { id: 'design', label: 'Scheduled - Design' },
  { id: 'production', label: 'Scheduled - Production' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'closed', label: 'Complete' },
];
/** Nothing more to do: finished, or never happened. */
export const DONE_STATUSES = new Set(['closed', 'unproductive']);
export const OPEN_STATUSES = new Set(['quoted', 'design', 'production', 'in-progress']);
export const ACTIVE_STATUSES = new Set(['in-progress']);
/** Jobs that are going ahead: every task listed on them is a real one on the Tasks screen. */
export const BOOKED_STATUSES = new Set(['design', 'production', 'in-progress']);
/** Jobs the Schedule shows: booked ones and finished ones. Estimates and unproductive bids stay off it. */
export const SCHEDULE_STATUSES = new Set([...BOOKED_STATUSES, 'closed']);
export const isDone = (job) => DONE_STATUSES.has(job?.status);

const RANK = { 'in-progress': 0, production: 1, design: 2, quoted: 3, unproductive: 4, closed: 5 };
/** Sort jobs with the most active status first. */
export const statusRank = (id) => RANK[id] ?? 9;

export function statusLabel(id) {
  return JOB_STATUSES.find((s) => s.id === id)?.label || id || '—';
}

const OLD_STATUSES = {
  lead: { now: 'quoted', label: 'Lead' },
  finishing: { now: 'in-progress', label: 'Finishing' },
  installing: { now: 'in-progress', label: 'Installing' },
  'on-hold': { now: 'production', label: 'On hold' },
};
export const oldStatusLabel = (id) => OLD_STATUSES[id]?.label || '';

/** Settings can change the symbols and names; the ids stay. */
export const DEFAULT_WORK_TYPES = [
  { id: 'deep-s', symbol: '$', name: 'Deep Work - Small' },
  { id: 'deep-m', symbol: '$$', name: 'Deep Work - Medium' },
  { id: 'deep-l', symbol: '$$$', name: 'Deep Work - Large' },
];
/** Types a job can't be given any more. Only for showing the jobs that still have one. */
export const OLD_WORK_TYPES = [{ id: 'career', name: 'Career Capital' }, { id: 'shallow', name: 'Shallow Work' }];
export const oldWorkType = (id) => OLD_WORK_TYPES.find((t) => t.id === id) || null;
/** The saved types without the old ones, which settings from before v0.12.0 still list. */
export const currentWorkTypes = (types) => types.filter((t) => !oldWorkType(t.id));
/** What a type is called on screen: just its size, "$$". */
export function workTypeLabel(id, types = DEFAULT_WORK_TYPES) {
  return types.find((x) => x.id === id)?.symbol || oldWorkType(id)?.name || 'Not set';
}

// Jobs from before the list existed get a Deep Work size from their quote until one is picked.
const MEDIUM_FROM = 200000;
const LARGE_FROM = 800000;
export function sizeFromQuote(quoteCents) {
  if (!quoteCents) return null;
  return quoteCents < MEDIUM_FROM ? 'deep-s' : quoteCents < LARGE_FROM ? 'deep-m' : 'deep-l';
}

/**
 * A job as the screens see it. Nothing is written: the stored job only changes when it's next saved.
 * Also clears a leftover from v0.6 and earlier, when the only way to give a job one estimate was to
 * put it all on one phase: once the job had its own estimate, that number stopped meaning a phase.
 */
export function normaliseJob(job) {
  const out = { ...job };
  const old = OLD_STATUSES[job.status];
  if (old) { out.status = old.now; out.wasStatus = job.status; }
  if (job.jobType === undefined) {
    out.jobType = sizeFromQuote(job.quoteCents);
    out.jobTypeGuessed = !!out.jobType;
  }
  if (job.estMinutes != null && !job.phaseHours) {
    const phases = job.phases || [];
    const timed = phases.filter((p) => p.estMinutes);
    if (phases.length > 1 && timed.length === 1 && timed[0].estMinutes === job.estMinutes) {
      out.phases = phases.map((p) => (p === timed[0] ? { ...p, estMinutes: 0 } : p));
    }
  }
  if (out.phases) {
    out.phases = markUnbilled(out.phases);
    // A job from v0.6 or earlier may have its whole estimate on Preliminaries: keep it as the job's.
    if (job.estMinutes == null && !phaseMinutes(out.phases)) {
      const before = phaseMinutes(job.phases);
      if (before) out.estMinutes = before;
    }
  }
  // The Schedule owns the dates: while a job is under way its start date is where its bar starts.
  // A finished one keeps the start date it has.
  const sp = scheduledDates(out);
  if (sp && (!isDone(out) || !out.startDate)) out.startDate = sp.start;
  return out;
}

/** Every name a job goes by in searches: its own, its Airtable one, and any it had or took over in a merge. */
export const jobNames = (job) => [job.name, job.legacyName, ...(job.formerNames || []), ...(job.mergedFrom || []).map((m) => m.name)].filter(Boolean);

// ---------- The Jobs list: tabs and column sorting ----------
// Rows are { job, client }. `statuses` and `types` are Sets of ids; an empty one doesn't filter.

export const JOB_SORTS = [
  { id: 'name', label: 'Job' },
  { id: 'type', label: 'Type' },
  { id: 'status', label: 'Status' },
  { id: 'quote', label: 'Quote' },
];

export function filterJobRows(rows, { statuses, types, q = '' }, workTypes = DEFAULT_WORK_TYPES) {
  const text = q.trim().toLowerCase();
  return rows.filter(({ job, client }) => (!statuses?.size || statuses.has(job.status))
    && (!types?.size || types.has(job.jobType))
    && (!text || [...jobNames(job), workTypeLabel(job.jobType, workTypes), client?.name].some((v) => v?.toLowerCase().includes(text))));
}

const started = (job) => job.startDate || job.createdAt || '';
const position = (list, id) => { const i = list.findIndex((x) => x.id === id); return i < 0 ? null : i; };

/**
 * Sorted copy. Type and Status follow the order of their lists. Jobs with no type or quote go last
 * in both directions. Ties are newest first.
 * Before a heading is picked (sort null) jobs follow `order`, the ids as the Schedule lists them
 * (scheduleOrder). Jobs not in it come after: open estimates, then finished jobs, newest first.
 */
export function sortJobRows(rows, sort, desc = false, workTypes = DEFAULT_WORK_TYPES, order = []) {
  if (!sort) {
    const at = new Map(order.map((id, i) => [id, i]));
    const place = (j) => at.get(j.id) ?? order.length + (isDone(j) ? 1 : 0);
    return [...rows].sort(({ job: a }, { job: b }) => place(a) - place(b) || started(b).localeCompare(started(a)));
  }
  const value = {
    name: (j) => j.name || null,
    type: (j) => position([...workTypes, ...OLD_WORK_TYPES], j.jobType),
    status: (j) => position(JOB_STATUSES, j.status),
    quote: (j) => j.quoteCents ?? null,
  }[sort];
  return [...rows].sort(({ job: a }, { job: b }) => {
    const x = value(a), y = value(b);
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    const by = x === null ? 0 : typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : x - y;
    return (desc ? -by : by) || started(b).localeCompare(started(a));
  });
}

/** What a click on a heading does: ascending, then descending, then back to the list's usual order. */
export function nextSort({ sort, desc }, id) {
  if (sort !== id) return { sort: id, desc: false };
  return desc ? { sort: null, desc: false } : { sort: id, desc: true };
}

/**
 * Marking a job Complete fills in today as the day it finished, unless there's a date already.
 * Changing your mind before saving takes that date off again (never one you entered).
 */
export function fillFinished(draft, today = localDate()) {
  if (draft.status === 'closed') {
    if (!draft.endDate) { draft.endDate = today; draft.finishFilled = true; }
  } else if (draft.finishFilled) { draft.endDate = null; draft.finishFilled = false; }
}
