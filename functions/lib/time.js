// Time clock maths. Pure functions, no DOM, so they run under `node --test`.
//
// A time entry (Firestore `timeEntries`):
//   jobId       the job the hours bill to, or null for overhead
//   phase       the job phase number (0..12), or null
//   overhead    overhead category id (e.g. 'shallow-work') when jobId is null
//   aboutJobId  overhead time spent on a job's lead and design (phase 0, never billed)
//   date        local day 'YYYY-MM-DD'
//   start, end  ISO strings. end is null while the clock runs. TSheets "manual" rows have neither.
//   taskId      the task it was spent on, or null. A task's time worked is the sum of its entries.
//   minutes     whole minutes once stopped; null while running
//   note, approved, source ('clock' | 'manual' | 'tsheets'), phaseGuessed
//
// Only job hours bill to a job. Overhead (admin, design and estimates, shop upkeep) is baked into the rate.

export const DEFAULT_OVERHEAD = [
  { id: 'shallow-work', name: 'Shallow Work', cat: 'admin', note: 'Email, admin, designs and estimates' },
  { id: 'app-development', name: 'App Development', cat: 'app', notShop: true },
  { id: 'general', name: 'General', cat: 'cnc' },
  { id: 'workshop-improvement', name: 'Workshop Improvement', cat: 'shop' },
  { id: 'workshop-maintenance', name: 'Workshop Maintenance', cat: 'turn' },
  { id: 'career-capital', name: 'Career Capital', cat: 'design' },
];

export const isRunning = (t) => !!t && !!t.start && !t.end && t.minutes == null;

/** Minutes on an entry. A running entry counts up to `now`. */
export function entryMinutes(t, now = Date.now()) {
  if (!t) return 0;
  if (typeof t.minutes === 'number') return Math.max(0, t.minutes);
  if (t.start && t.end) return Math.max(0, Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000));
  if (t.start) return Math.max(0, Math.floor((now - Date.parse(t.start)) / 60000));
  return 0;
}

const pad = (n) => String(n).padStart(2, '0');
/** Local calendar day of a Date: 'YYYY-MM-DD'. */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** 'YYYY-MM-DD' + n days. */
export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
}
/** Monday of the week containing `iso`. */
export function weekStart(iso) {
  const d = new Date(`${iso}T12:00:00`);
  const dow = (d.getDay() + 6) % 7; // Monday 0
  return addDays(iso, -dow);
}
/** Minutes since local midnight of an ISO time. */
export function minuteOfDay(isoTime) {
  const d = new Date(isoTime);
  return d.getHours() * 60 + d.getMinutes();
}
/** ISO time for a local day plus minutes since midnight. */
export function atMinute(dayIso, minutes) {
  const d = new Date(`${dayIso}T00:00:00`);
  d.setMinutes(minutes);
  return d.toISOString();
}
export const snap = (minutes, step = 15) => Math.round(minutes / step) * step;

/** 102 -> "1 h 42 m"; 540 -> "9 h 00 m" */
export function duration(min) {
  const m = Math.max(0, Math.round(min || 0));
  return `${Math.floor(m / 60)} h ${pad(m % 60)} m`;
}
/** 102 -> "1:42" */
export function hm(min) {
  const m = Math.max(0, Math.round(min || 0));
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}
/** Elapsed ms -> "1:40:12" */
export function stopwatch(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/**
 * Do these hours count as job labor? Not when they're overhead, or on a phase of the job that isn't
 * billed (Preliminaries, Close-out): those stay on the job's record but count as overhead.
 */
export function isBilled(t, job) {
  return !!t.jobId && !(t.phase != null && (job?.phases || []).some((p) => p.n === t.phase && p.billable === false));
}
/** The overhead category an unbilled entry counts under. */
export const overheadOf = (t) => t.overhead || (t.jobId ? 'shallow-work' : 'other');

/** Totals for a set of entries: job vs overhead minutes, by day and by overhead category. `billed(t)` as isBilled. */
export function summarise(entries, now = Date.now(), billed = (t) => !!t.jobId) {
  const out = { minutes: 0, jobMinutes: 0, overheadMinutes: 0, byDay: new Map(), byOverhead: new Map(), byJob: new Map() };
  for (const t of entries) {
    const m = entryMinutes(t, now);
    out.minutes += m;
    out.byDay.set(t.date, (out.byDay.get(t.date) || 0) + m);
    if (billed(t)) {
      out.jobMinutes += m;
      out.byJob.set(t.jobId, (out.byJob.get(t.jobId) || 0) + m);
    } else {
      out.overheadMinutes += m;
      const k = overheadOf(t);
      out.byOverhead.set(k, (out.byOverhead.get(k) || 0) + m);
    }
  }
  return out;
}

/**
 * Split a stopped entry at an ISO time. Returns [first, second] (without ids), or null if the time
 * isn't strictly inside it. Minutes are recomputed from the times.
 */
export function splitEntry(t, atIso) {
  if (!t.start || !t.end) return null;
  const a = Date.parse(t.start); const b = Date.parse(t.end); const x = Date.parse(atIso);
  if (!(x > a && x < b)) return null;
  const first = { ...t, end: atIso, minutes: Math.round((x - a) / 60000) };
  const second = { ...t, start: atIso, minutes: Math.round((b - x) / 60000) };
  delete first.id; delete second.id;
  return [first, second];
}

/** Move or stretch a stopped entry to new start/end minutes of its day (snapped). */
export function retime(t, startMin, endMin) {
  const s = Math.max(0, Math.min(startMin, 24 * 60 - 1));
  const e = Math.max(s + 1, Math.min(endMin, 24 * 60));
  return { start: atMinute(t.date, s), end: atMinute(t.date, e), minutes: e - s };
}

/** Entries that share at least a minute with start..end (ISO times), leaving out `exceptId`. A running one counts up to `now`. */
export function overlapping(entries, start, end, exceptId = null, now = Date.now()) {
  const a = Date.parse(start); const b = Date.parse(end);
  return entries.filter((t) => t.id !== exceptId && t.start
    && Math.min(b, t.end ? Date.parse(t.end) : now) - Math.max(a, Date.parse(t.start)) >= 60000);
}

/**
 * How the entries sharing time with start..end (ISO times) could give way to it, so no minute counts twice.
 * One that began before ends at `start`; one that finishes after begins at `end`. Returns
 * { changes: [{ entry, patch }], left: [entries] }. `left` can't simply be trimmed: it lies wholly inside
 * start..end or wholly around it, or it's the running clock and this time isn't over yet.
 */
export function makeRoom(entries, start, end, now = Date.now()) {
  const a = Date.parse(start); const b = Date.parse(end);
  const out = { changes: [], left: [] };
  for (const t of overlapping(entries, start, end, null, now)) {
    const running = isRunning(t);
    const ta = Date.parse(t.start); const tb = t.end ? Date.parse(t.end) : now;
    const before = a - ta >= 60000; const after = tb - b >= 60000;
    if (before && !after && !running) out.changes.push({ entry: t, patch: { end: start, minutes: Math.round((a - ta) / 60000) } });
    else if (after && !before) {
      const date = localDate(new Date(b));
      out.changes.push({ entry: t, patch: { start: end, ...(date !== t.date ? { date } : {}), ...(running ? {} : { minutes: Math.round((tb - b) / 60000) }) } });
    } else out.left.push(t);
  }
  return out;
}

/**
 * Check a start time typed for a clock that runs until now. `after` is the start of the clock it takes
 * over from, if any. Returns 'future', 'before' or null when it's fine.
 */
export function clockStartProblem(start, { now = Date.now(), after = null } = {}) {
  const a = Date.parse(start);
  if (a > now) return 'future';
  if (after && a <= Date.parse(after)) return 'before';
  return null;
}

/**
 * The quarter hours a running clock's start can be moved to with one tap, as ISO times: the one before it,
 * and the one after once that's nearer and has passed. None when it already started on a quarter hour.
 */
export function startQuarters(start, now = Date.now()) {
  const m = minuteOfDay(start); const past = m % 15;
  if (!past) return [];
  const day = localDate(new Date(start));
  const out = [atMinute(day, m - past)];
  if (past >= 8 && m - past + 15 < 24 * 60) {
    const later = atMinute(day, m - past + 15);
    if (now - Date.parse(later) >= 60000) out.push(later);
  }
  return out;
}

/**
 * Move the running clock `r` to start at `start`. When the clock was switched, the entry before ended as this
 * one began, so its end moves too and no time is counted twice or lost. Returns { room, prevId }: `room` as
 * makeRoom's changes, or null when an entry would be swallowed whole and a person has to look.
 */
export function moveStart(entries, r, start, now = Date.now()) {
  const was = Date.parse(r.start); const at = Date.parse(start);
  const others = entries.filter((t) => t.id !== r.id);
  const prev = others.find((t) => t.start && t.end && Math.abs(Date.parse(t.end) - was) < 60000);
  const room = [];
  if (prev) {
    const minutes = Math.round((at - Date.parse(prev.start)) / 60000);
    if (minutes < 1) return null;
    room.push({ entry: prev, patch: { end: start, minutes } });
  }
  if (at < was && makeRoom(others.filter((t) => t !== prev), start, r.start, now).left.length) return null;
  return { room, prevId: prev?.id || null };
}

/**
 * Change a stopped entry's day or length. Its start time of day stays; a new length moves the end.
 * Returns only the fields that change.
 */
export function editEntry(t, { date = t.date, minutes = entryMinutes(t) } = {}) {
  const out = {};
  if (date !== t.date) out.date = date;
  if (minutes !== entryMinutes(t)) out.minutes = minutes;
  if (t.start && t.end && Object.keys(out).length) {
    out.start = atMinute(date, minuteOfDay(t.start));
    out.end = new Date(Date.parse(out.start) + minutes * 60000).toISOString();
    out.minutes = minutes;
  }
  return out;
}

// ---------- Phase guess for TSheets history ----------
// TSheets had no phases; the note usually says what was done. Order matters: the first rule
// that matches a line wins, and the phase matched by most lines wins the entry.
const PHASE_RULES = [
  [11, /\binstall|deliver|punch ?list|load (the )?truck|site (work|visit)/i],
  [10, /spray|primer|prime\b|top ?coat|clear ?coat|seal ?coat|sealer|stain|lacquer|paint|finish|putty|caulk|spray gun|respray|touch ?up/i],
  [9, /\bled\b|lighting|light strip/i],
  [8, /back ?panel|slats?\b|shiplap/i],
  [7, /counter ?tops?|counters?\b/i],
  [6, /crown|mould?ing|\btrim\b|mantel|mantle|baseboard/i],
  [5, /drawer box/i],
  [4, /doors?\b|drawer fronts?|stiles?|rails?\b|end panels?|hinges?|\bpulls?\b|raised panel|face frame/i],
  [3, /shel(f|ves)/i],
  [2, /cabinet|carcass|assembl|\bcnc\b|cut (out )?parts|edgeband|biscuit|tenso|joinery|pocket|toe ?kick|soffit|glue[- ]?up|vacuum press|laminat|veneer|sand/i],
  [1, /cut ?list|\border|aspire|sketchup|\bplan|files?\b|measure|layout|materials/i],
];

/** Best-guess phase number from a note, or null. */
export function guessPhase(note) {
  const lines = String(note || '').split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  const votes = new Map();
  for (const line of lines) {
    for (const [n, re] of PHASE_RULES) {
      if (re.test(line)) { votes.set(n, (votes.get(n) || 0) + 1); break; }
    }
  }
  let best = null;
  for (const [n, v] of votes) if (best == null || v > votes.get(best)) best = n;
  return best;
}

/** The person-and-job line at the top of a design note: "Nikki Vandenbord - Bedroom Built-In". */
export function aboutLabel(note) {
  const first = String(note || '').split('\n')[0].replace(/^[-•\s]+/, '').trim();
  if (/^office hours/i.test(first)) return null;
  return /\s[-–]\s/.test(first) ? first : null;
}
