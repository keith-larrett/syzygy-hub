// Duplicating a job. Pure functions, tested in tests/copy-job.test.js.
//
// The copy is a draft for the New job form: nothing is saved until Create job. It takes what describes
// the job (client, type, estimates, original quote, notes, phases and tasks) and leaves behind what was
// recorded while doing it: time, stock and costs, dates, finished marks, change orders, merges, Airtable totals.
import { toDraft } from './phases.js';
import { estimatedMinutes, changeOrderTotals, originalQuote } from './profit.js';
import { BOOKED_STATUSES } from './job-lists.js';

/** "logo_2 copy", then "logo_2 copy 2"... The first one that isn't in `taken`. */
export function copyName(name, taken = []) {
  const base = `${(name || 'Job').trim().replace(/ copy( \d+)?$/i, '')} copy`;
  const used = new Set(taken.map((n) => (n || '').trim().toLowerCase()));
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base} ${i}`;
  return out;
}

/** Work that went ahead goes ahead again, waiting for its place on the Schedule. An estimate stays an estimate. */
function copyStatus(status) {
  if (status === 'design') return 'design';
  return BOOKED_STATUSES.has(status) || status === 'closed' ? 'production' : 'quoted';
}

const key = (title) => title.trim().toLowerCase();

/** The phases with every task the job page lists, none of them done or tied to the old job's tasks. */
function copyPhases(phases, tasks) {
  const listed = new Map((phases || []).map((p) => [p.n, p.steps || []]));
  return toDraft(phases, tasks).map(({ start, end, done, ...p }) => {
    // A task copied to another day is there twice. The job's own list can repeat one on purpose.
    const own = (listed.get(p.n) || []).length;
    const seen = new Set(p.items.slice(0, own).map((i) => key(i.title)));
    const items = p.items.filter((i, at) => at < own || (!seen.has(key(i.title)) && seen.add(key(i.title))));
    return { ...p, items: items.map((i) => ({ title: i.title, done: false, task: null })) };
  });
}

/** `job` as the draft of a new one. `tasks` are its real tasks, `names` the names other jobs have. */
export function copyJob(job, { tasks = [], names = [] } = {}) {
  const extra = changeOrderTotals(job);
  return {
    clientId: job.clientId || '',
    name: copyName(job.name, names),
    // A size worked out from the quote is worked out again, as the quote may change.
    jobType: job.jobTypeGuessed ? null : job.jobType || null,
    status: copyStatus(job.status),
    quoteCents: originalQuote(job),
    materialsEstimateCents: job.materialsEstimateCents == null ? null : job.materialsEstimateCents - extra.materialsCents,
    estMinutes: Math.max(0, estimatedMinutes(job) - extra.estMinutes),
    notes: job.notes || '',
    phases: copyPhases(job.phases, tasks),
  };
}
