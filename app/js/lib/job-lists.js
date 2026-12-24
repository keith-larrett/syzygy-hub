// The Status and Job Type lists, and how older jobs fit them. Pure data and functions, no DOM.
//
// Status ids 'quoted', 'in-progress' and 'closed' are from before the lists changed (v0.9.0); only
// their labels are new, so older jobs need no rewriting. The four statuses that went away are
// translated when a job is read (normaliseJob), and the old one is kept on `wasStatus`.
//
// Job Type (job.jobType) says how the work serves the business: Career Capital, Shallow Work, or
// Deep Work in three sizes. It's a new field. job.type still holds the old list's value
// ("Built-ins", ...), which no screen shows any more.

import { markUnbilled, phaseMinutes } from './phases.js';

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
  { id: 'career', symbol: '★', name: 'Career Capital' },
  { id: 'shallow', symbol: '≈', name: 'Shallow Work' },
  { id: 'deep-s', symbol: '$', name: 'Deep Work - Small' },
  { id: 'deep-m', symbol: '$$', name: 'Deep Work - Medium' },
  { id: 'deep-l', symbol: '$$$', name: 'Deep Work - Large' },
];
export const isDeep = (id) => String(id || '').startsWith('deep-');
/** What a type is called on screen. Deep Work is just its size: "$$". */
export function workTypeLabel(id, types = DEFAULT_WORK_TYPES) {
  const t = types.find((x) => x.id === id);
  if (!t) return 'Not set';
  return isDeep(id) ? t.symbol : `${t.symbol} ${t.name}`;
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
  return out;
}
