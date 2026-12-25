// Reports maths: date ranges and the Project Report (hours and timesheets for a job, a client or an
// activity). Pure, no DOM. Deep and Shallow Work is in lib/activities.js, the shop rate in lib/profit.js.
import { entryMinutes, isBilled, addDays, weekStart } from './time.js';

export const PERIODS = [
  ['week', 'This week'], ['last-week', 'Last week'],
  ['month', 'This month'], ['last-month', 'Last month'],
  ['quarter', 'This quarter'], ['last-quarter', 'Last quarter'],
  ['year', 'This year'], ['last-year', 'Last year'],
  ['all', 'All dates'], ['custom', 'Custom dates'],
];

const pad = (n) => String(n).padStart(2, '0');

/** First and last day of a period, as { from, to } ISO days. null is open-ended; "this ..." ends today. */
export function periodRange(id, today, custom = {}) {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7));
  const first = (yy, mm) => `${yy + Math.floor((mm - 1) / 12)}-${pad((((mm - 1) % 12) + 12) % 12 + 1)}-01`;
  const q = m - ((m - 1) % 3);
  const until = (from, next) => ({ from, to: addDays(next, -1) });
  switch (id) {
    case 'week': return { from: weekStart(today), to: today };
    case 'last-week': return until(addDays(weekStart(today), -7), weekStart(today));
    case 'month': return { from: first(y, m), to: today };
    case 'last-month': return until(first(y, m - 1), first(y, m));
    case 'quarter': return { from: first(y, q), to: today };
    case 'last-quarter': return until(first(y, q - 3), first(y, q));
    case 'year': return { from: first(y, 1), to: today };
    case 'last-year': return until(first(y - 1, 1), first(y, 1));
    case 'custom': return { from: custom.from || null, to: custom.to || null };
    default: return { from: null, to: null };
  }
}

const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** "Jul 1, 2026 to Dec 25, 2026" */
export function rangeText({ from, to }) {
  if (from && to) return from === to ? day(from) : `${day(from)} to ${day(to)}`;
  if (from) return `From ${day(from)}`;
  return to ? `Up to ${day(to)}` : 'All dates';
}

export const inRange = (t, { from, to }) => (!from || t.date >= from) && (!to || t.date <= to);

/** What a report covers: 'all' time, all 'jobs', a client 'c:id', a job 'j:id' or an activity 'a:id'. */
export function covers(target, t, jobOf) {
  const id = target.slice(2);
  if (target === 'all') return true;
  if (target === 'jobs') return !!t.jobId;
  if (target.startsWith('j:')) return t.jobId === id;
  if (target.startsWith('c:')) return !!t.jobId && jobOf(t.jobId)?.clientId === id;
  return !t.jobId && t.overhead === id;
}

/**
 * The Project Report: every entry it covers, oldest first with a running total, and the hours for each
 * job or activity, largest first. Returns { minutes, rows: [{ t, minutes, running }],
 * groups: [{ target, minutes, count }] }.
 */
export function projectReport(entries, { target = 'jobs', range = {}, jobOf = () => null, now = Date.now() }) {
  const own = entries.filter((t) => inRange(t, range) && covers(target, t, jobOf))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start || 'z').localeCompare(b.start || 'z'));
  let running = 0;
  const groups = new Map();
  const rows = own.map((t) => {
    const minutes = entryMinutes(t, now);
    running += minutes;
    const key = t.jobId ? `j:${t.jobId}` : `a:${t.overhead}`;
    const g = groups.get(key) || { target: key, minutes: 0, count: 0 };
    g.minutes += minutes; g.count++;
    groups.set(key, g);
    return { t, minutes, running };
  });
  return { minutes: running, rows, groups: [...groups.values()].sort((a, b) => b.minutes - a.minutes) };
}

/**
 * Why one job's report and the hours on its job page can differ. The page counts billed time on any
 * date, plus hours imported from Airtable; the report lists dated time in its range, billed or not.
 * page = report − unbilled + outside + imported.
 */
export function comparedToJobPage(job, entries, range, now = Date.now()) {
  const out = { page: 0, unbilled: 0, outside: 0, imported: job.legacy?.ownerMinutes || 0 };
  let report = 0;
  for (const t of entries) {
    if (t.jobId !== job.id) continue;
    const m = entryMinutes(t, now);
    const billed = isBilled(t, job);
    if (inRange(t, range)) { report += m; if (!billed) out.unbilled += m; } else if (billed) out.outside += m;
  }
  out.page = Math.round(report - out.unbilled + out.outside + out.imported);
  return out;
}
