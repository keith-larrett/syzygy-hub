// Tasks and time-block maths (Phase 4). Pure functions, no DOM, so they run under `node --test`.
//
// A block (Firestore `blocks`):
//   title, cat (time-block category id), date ('YYYY-MM-DD', local start day), start, end (ISO),
//   allDay (Google all-day events: start/end are dates), jobId, phase, projectId, address, notes,
//   fixed (a client visit: push-later never moves it), startClock (start the clock when it begins),
//   done, carriedTo ('YYYY-MM-DD' when copied to a later day), seriesId + seriesStep (finishing schedules),
//   Google: gId (event id), gCal (calendar id), gEtag, gSyncedAt, gRecurring, readOnly, source ('hub' | 'google'),
//   taskId (a block made for one task),
//   activityId, partId (time that isn't a job's: lib/activities.js),
//   repeatId, repeat (one day of a repeating block: lib/repeat.js),
//   also [{ taskId, slot }] (tasks that sit here for another sitting; their first one is task.blockId),
//   doneTasks [task id] (tasks ticked off in this block only: doneIn below),
//   deleted (a synced block waiting for its Google event to be deleted).
//
// A task (Firestore `tasks`):
//   title, jobId | projectId (an idea list) | neither, todo and rank (lib/todo.js), phase, estMinutes, due ('YYYY-MM-DD'), priority (1 high .. 4),
//   repeat, notes, checklist [{ text, done }], blockId, done, doneAt, carriedTo, carriedFrom, order, source.

import { addDays, localDate } from './time.js';
import { parseHours } from './format.js';

export const DAY = 24 * 60;

/** The ten time-block categories (spec 3, colours in tokens.css). */
export const DEFAULT_CATEGORIES = [
  { id: 'job', label: 'Job work' },
  { id: 'admin', label: 'Admin and email' },
  { id: 'design', label: 'Design and estimates' },
  { id: 'app', label: 'App development' },
  { id: 'exer', label: 'Exercise' },
  { id: 'read', label: 'Reading and mindfulness' },
  { id: 'pers', label: 'Personal' },
  { id: 'turn', label: 'Woodturning' },
  { id: 'cnc', label: 'CNC' },
  { id: 'shop', label: 'Shop improvement' },
];

/** Non-job buckets for tasks and blocks (spec 2), from Keith's Todoist projects. */
export const DEFAULT_PROJECTS = [
  { id: 'personal', name: 'Personal', cat: 'pers' },
  { id: 'investing', name: 'Investing', cat: 'pers' },
  { id: 'woodturning', name: 'Woodturning', cat: 'turn' },
  { id: 'cnc', name: 'CNC', cat: 'cnc' },
  { id: 'workshop', name: 'Workshop and jigs', cat: 'shop' },
  { id: 'business', name: 'Business admin', cat: 'admin' },
  { id: 'marketing', name: 'Marketing and website', cat: 'admin' },
  { id: 'software', name: 'App development', cat: 'app' },
  { id: 'career', name: 'Career capital', cat: 'read' },
];

/** Finishing schedule template (addendum C): steps with a duration and a cure wait after each. */
export const DEFAULT_FINISHING = [
  {
    id: 'paint-grade', name: 'Painted cabinets (primer + 2 top coats + clear)',
    steps: [
      { name: 'Set up', minutes: 30, waitMinutes: 0 },
      { name: 'Primer coat', minutes: 60, waitMinutes: 60 },
      { name: 'Sand primer', minutes: 60, waitMinutes: 0 },
      { name: 'Top coat 1', minutes: 60, waitMinutes: 120 },
      { name: 'Top coat 2', minutes: 60, waitMinutes: 120 },
      { name: 'Clear coat', minutes: 60, waitMinutes: 0 },
      { name: 'Clean gun', minutes: 30, waitMinutes: 0 },
    ],
    finishes: [],
  },
];

export const REPEATS = [
  { id: '', label: 'Does not repeat' },
  { id: 'daily', label: 'Every day' },
  { id: 'weekdays', label: 'Every weekday' },
  { id: 'weekly', label: 'Every week' },
  { id: 'biweekly', label: 'Every 2 weeks' },
  { id: 'monthly', label: 'Every month' },
  { id: 'quarterly', label: 'Every 3 months' },
  { id: 'yearly', label: 'Every year' },
];

const pad = (n) => String(n).padStart(2, '0');

/** "HH:MM" -> minutes since midnight. */
export function hhmm(text) {
  const m = String(text || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
/** Minutes -> "HH:MM" (24 h, for <input type=time>). */
export const toHHMM = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

/** Minutes since midnight -> "8:00", "1:30" (12 h, no am/pm, as on the design). */
export function clockLabel(min) {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  const hr = Math.floor(m / 60);
  return `${hr % 12 || 12}:${pad(m % 60)}`;
}
/** Minutes -> "8:00 am" */
export function clockLabelAmPm(min) {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${clockLabel(m)} ${m < 720 ? 'am' : 'pm'}`;
}
/** 180 -> "3 h", 45 -> "45 m", 90 -> "1 h 30 m" */
export function span(min) {
  const m = Math.max(0, Math.round(min || 0));
  if (m < 60) return `${m} m`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m / 60} h`;
}

/** Local minutes since midnight of an ISO time (on `date`, so a block ending at midnight is 1440). */
export function minuteOn(iso, date) {
  const d = new Date(iso);
  const days = daysBetween(date, localDate(d));
  return days * DAY + d.getHours() * 60 + d.getMinutes();
}
/** Whole days from a to b ('YYYY-MM-DD'). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}
/** ISO time for a local day plus minutes (may run past midnight). */
export function isoAt(date, minutes) {
  const d = new Date(`${date}T00:00:00`);
  d.setMinutes(minutes);
  return d.toISOString();
}
/** Start and end minutes of a block on its own day. */
export function blockSpan(b) {
  if (b.allDay) return { a: 0, b: DAY };
  const a = minuteOn(b.start, b.date);
  return { a, b: Math.max(a + 1, minuteOn(b.end, b.date)) };
}
export const blockMinutes = (b) => { const s = blockSpan(b); return s.b - s.a; };

/**
 * Side-by-side columns for overlapping blocks (spec 7: overlaps allowed, drawn side by side).
 * items: [{ id, a, b }] -> Map(id -> { col, cols })
 */
export function layoutColumns(items) {
  const sorted = [...items].sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a));
  const out = new Map();
  let cluster = []; let clusterEnd = -1;
  const flush = () => {
    const cols = [];
    for (const it of cluster) {
      let c = cols.findIndex((end) => end <= it.a);
      if (c === -1) { c = cols.length; cols.push(it.b); } else cols[c] = it.b;
      out.set(it.id, { col: c, cols: 0 });
    }
    for (const it of cluster) out.get(it.id).cols = cols.length;
    cluster = [];
  };
  for (const it of sorted) {
    if (cluster.length && it.a >= clusterEnd) { flush(); clusterEnd = -1; }
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.b);
  }
  if (cluster.length) flush();
  return out;
}

/**
 * Push later items (spec 7): after a block is moved or stretched, every later block that day shifts by
 * the same amount, in order, until a fixed appointment, which never moves (the push stops there).
 * dayBlocks: that day's blocks as [{ id, a, b, fixed, readOnly }] (minutes). moved: { id, a0, b0, a, b }.
 * Read-only (Gwen's) events are skipped, never moved and never in the way.
 * Returns { changes: [{ id, a, b }], stoppedAt: id | null, pastDayEnd: bool }.
 */
export function pushLater(dayBlocks, moved, { dayEnd = 17 * 60 } = {}) {
  const delta = moved.b - moved.b0;
  const later = dayBlocks
    .filter((x) => x.id !== moved.id && !x.readOnly && x.a >= moved.a0)
    .sort((x, y) => x.a - y.a);
  const changes = [];
  let stoppedAt = null;
  if (delta !== 0) {
    for (const x of later) {
      if (x.fixed) { stoppedAt = x.id; break; }
      changes.push({ id: x.id, a: x.a + delta, b: x.b + delta });
    }
  }
  const ends = [moved.b, ...changes.map((c) => c.b)];
  return { changes, stoppedAt, pastDayEnd: ends.some((e) => e > dayEnd), delta };
}

/** Is a day a working day? workDays: [0..6], Sunday 0. */
export function isWorkDay(date, workDays = [1, 2, 3, 4, 5]) {
  return workDays.includes(new Date(`${date}T12:00:00`).getDay());
}
/** The next working day after `date` (tomorrow, or Monday after a Friday). */
export function nextWorkDay(date, workDays = [1, 2, 3, 4, 5]) {
  let d = addDays(date, 1);
  for (let i = 0; i < 7 && !isWorkDay(d, workDays); i++) d = addDays(d, 1);
  return d;
}

/**
 * First free stretch of `minutes` on a day, from `from` onwards (for "Copy to tomorrow morning").
 * busy: [{ a, b }]. Falls back to `from` when the day is full.
 */
export function firstFreeSlot(busy, from, minutes, dayEnd = 17 * 60) {
  const list = [...busy].filter((x) => x.b > from).sort((x, y) => x.a - y.a);
  let t = from;
  for (const x of list) {
    if (x.a >= t + minutes) break;
    t = Math.max(t, x.b);
  }
  return t + minutes <= Math.max(dayEnd, from + minutes) ? t : from;
}

/** Next due date for a repeating task. */
export function nextRepeat(due, repeat, today = localDate()) {
  const from = due || today;
  const d = new Date(`${from}T12:00:00`);
  switch (repeat) {
    case 'daily': return addDays(from, 1);
    case 'weekdays': { let n = addDays(from, 1); while ([0, 6].includes(new Date(`${n}T12:00:00`).getDay())) n = addDays(n, 1); return n; }
    case 'weekly': return addDays(from, 7);
    case 'biweekly': return addDays(from, 14);
    case 'monthly': case 'quarterly': case 'yearly': {
      const months = repeat === 'monthly' ? 1 : repeat === 'quarterly' ? 3 : 12;
      const day = d.getDate();
      const t = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
      const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
      t.setDate(Math.min(day, last));
      return localDate(t);
    }
    default: return null;
  }
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "tomorrow", "fri", "dec 18", "12/18", "2026-12-18" -> 'YYYY-MM-DD' (or null). */
export function parseDay(word, today = localDate()) {
  const w = String(word || '').toLowerCase().replace(/[.,]$/, '');
  if (w === 'today' || w === 'tod') return today;
  if (w === 'tomorrow' || w === 'tmrw' || w === 'tom') return addDays(today, 1);
  const wd = WEEKDAYS.findIndex((d) => w.startsWith(d) && /^[a-z]+$/.test(w) && w.length <= 9);
  if (wd >= 0) {
    const cur = new Date(`${today}T12:00:00`).getDay();
    return addDays(today, ((wd - cur + 7) % 7) || 7);
  }
  let m = w.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return w;
  m = w.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) return rollYear(Number(m[1]), Number(m[2]), today);
  return null;
}
function rollYear(month, day, today) {
  const y = Number(today.slice(0, 4));
  const iso = (yy) => `${yy}-${pad(month)}-${pad(day)}`;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return iso(y) < today ? iso(y + 1) : iso(y);
}

/** A word that is a length of time because it says so: "30m", "1h", "1h30m", "1.5h" -> minutes. A plain number is null. */
export function parseDuration(word) {
  return /[hm]/i.test(word || '') ? parseHours(word) || null : null;
}

/**
 * Quick add (screens/17): "#mudroom p3 30m tomorrow !1 Edge-band uppers".
 *   #word   job (name, client name) or project; p3 / ph3 phase; 30m / 1h estimate;
 *   today, tomorrow, fri, 12/18 due; !1..!4 priority, or p1..p4 on a task without a job. Everything else is the title.
 * targets: [{ kind: 'job' | 'project', id, words: ['araujo', 'mudroom'] }]
 */
export function parseQuickAdd(text, targets = [], today = localDate()) {
  const out = { title: '', jobId: null, projectId: null, phase: null, estMinutes: null, due: null, priority: 4, matched: [] };
  const rest = [];
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const lw = w.toLowerCase();
    if (lw.startsWith('#') && lw.length > 1) {
      const q = lw.slice(1).replace(/[^a-z0-9]/g, '');
      const hit = targets.find((t) => t.words.some((x) => x === q)) || targets.find((t) => t.words.some((x) => x.startsWith(q)));
      if (hit) { if (hit.kind === 'job') { out.jobId = hit.id; out.projectId = null; } else { out.projectId = hit.id; out.jobId = null; } out.matched.push(w); continue; }
    }
    let m = lw.match(/^p(?:h)?(\d{1,2})$/);
    if (m && Number(m[1]) <= 12) { out.phase = Number(m[1]); out.matched.push(w); continue; }
    m = lw.match(/^!([1-4])$/);
    if (m) { out.priority = Number(m[1]); out.matched.push(w); continue; }
    // "1h 45m" is one length in two words.
    if (/^\d+h$/.test(lw) && /^\d+m(ins?)?$/i.test(words[i + 1] || '')) { out.estMinutes = parseDuration(lw + words[i + 1]); out.matched.push(w, words[i + 1]); i++; continue; }
    const dur = parseDuration(lw);
    if (dur) { out.estMinutes = dur; out.matched.push(w); continue; }
    // "dec 18"
    const mi = MONTHS.indexOf(lw.slice(0, 3));
    if (mi >= 0 && /^[a-z]+$/.test(lw) && lw.length <= 9 && /^\d{1,2}$/.test(words[i + 1] || '')) {
      out.due = rollYear(mi + 1, Number(words[i + 1]), today); out.matched.push(w, words[i + 1]); i++; continue;
    }
    const day = parseDay(lw, today);
    if (day && !out.due) { out.due = day; out.matched.push(w); continue; }
    rest.push(w);
  }
  // Phases belong to jobs. On a task without one, "p1" to "p4" is the priority, as in Todoist.
  if (!out.jobId && out.phase != null) {
    if (out.phase >= 1 && out.phase <= 4) out.priority = out.phase;
    out.phase = null;
  }
  out.title = rest.join(' ');
  return out;
}

/**
 * Lay a finishing schedule on the calendar (addendum C): steps one after another with their cure gaps.
 * A step that would run past the end of the working day moves to the start of the next working day.
 * Returns [{ name, date, a, b }] (minutes on `date`).
 */
export function scheduleSteps(steps, date, startMin, { dayStart = 7 * 60, dayEnd = 17 * 60, workDays = [1, 2, 3, 4, 5] } = {}) {
  const out = [];
  let d = date; let t = startMin;
  for (const s of steps) {
    const len = Math.max(5, Math.round(s.minutes || 0));
    if (t + len > dayEnd && t > dayStart) {
      const over = Math.max(0, t - dayEnd); // a cure that ran overnight still counts
      d = nextWorkDay(d, workDays); t = dayStart + Math.max(0, over - (DAY - dayEnd + dayStart));
    }
    out.push({ name: s.name, date: d, a: t, b: t + len });
    t += len + Math.max(0, Math.round(s.waitMinutes || 0));
  }
  return out;
}

// ---------- Google Calendar mapping ----------

/**
 * Google event id for a hub block: Google accepts our own ids (a-v, 0-9, 5–1024 chars), so every
 * device pushes the same block to the same event and a retry can never make a duplicate.
 */
export function eventIdFor(blockId) {
  let out = 'hub';
  for (const ch of String(blockId)) out += ch.charCodeAt(0).toString(32).padStart(2, '0');
  return out;
}
/** Was this block's Google event made by the hub (or not made yet)? Google never refuses us those for good. */
export const isHubEvent = (b) => !b.gId || !!blockIdFromEventId(b.gId);
/**
 * Is a refused Google Calendar request only "too many at once, try later"? Google sends that as 429,
 * and also as 403, the same status as "you may not change this event"; only the reason tells them apart.
 */
export function isRateLimit(status, body) {
  if (status === 429) return true;
  const reasons = (body?.error?.errors || []).map((e) => e.reason);
  return status === 403 && reasons.some((r) => ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'calendarUsageLimitsExceeded', 'dailyLimitExceeded'].includes(r));
}
export function blockIdFromEventId(eventId) {
  if (!/^hub[0-9a-v]+$/.test(eventId || '') || (eventId.length - 3) % 2) return null;
  let s = '';
  for (let i = 3; i < eventId.length; i += 2) s += String.fromCharCode(parseInt(eventId.slice(i, i + 2), 32));
  return /^[0-9A-Za-z_-]+$/.test(s) ? s : null;
}

// ---------- Timed tasks inside a block ----------
// A task in a block may have a slot {a, b}: minutes from the block's start, so it moves with the block.

/**
 * Is a task ticked off in this block? One planned in several blocks is ticked in each on its own
 * (block.doneTasks); a task that's done is ticked in all of them. A block marked done before ticks were
 * kept per block has no list: everything in it counts.
 */
export function doneIn(t, b) {
  return !!t.done || (b?.doneTasks ? b.doneTasks.includes(t.id) : !!b?.done);
}

/** Where a task sits inside its block, as minutes of the day, clamped to the block. Null if untimed. */
export function taskSlot(t, sp) {
  if (!t?.slot || t.slot.a == null || t.slot.b == null) return null;
  const len = sp.b - sp.a;
  const a = Math.max(0, Math.min(t.slot.a, len));
  const b = Math.max(a, Math.min(t.slot.b, len));
  return b > a ? { a: sp.a + a, b: sp.a + b } : null;
}

/**
 * A slot for a task added to a block: at `atMin` (a minute of the day) when it was dropped there,
 * otherwise straight after the last timed task. Its length is the estimate (or an hour), cut at the
 * block's end. Null when there's no room left.
 */
export function placeSlot(sp, tasks, { atMin = null, len = 60, step = 15 } = {}) {
  const blockLen = sp.b - sp.a;
  let a;
  if (atMin != null) a = Math.round((atMin - sp.a) / step) * step;
  else {
    a = tasks.reduce((m, t) => (t.slot && t.slot.b != null ? Math.max(m, t.slot.b) : m), 0);
    if (a >= blockLen) return null;
  }
  a = Math.max(0, Math.min(a, blockLen - step));
  return { a, b: Math.min(blockLen, a + Math.max(step, len)) };
}

/**
 * Where a block's picked tasks go, one after the other (New Time Block).
 *   rows: [{ len, at }]: minutes long, and the start it already has in this block (null when new).
 * A task keeps the start it has unless that would overlap the one before. New ones leave up to `gap`
 * minutes to change over, when the block has room. Returns [{ a, b }] from the block's start, or null
 * when the tasks are longer than the block.
 */
export function layoutTasks(blockLen, rows, { gap = 15 } = {}) {
  const total = rows.reduce((n, r) => n + r.len, 0);
  if (total > blockLen) return null;
  const between = rows.length > 1 ? Math.min(gap, Math.floor((blockLen - total) / (rows.length - 1) / 5) * 5) : 0;
  const place = (keep) => {
    let end = 0;
    return rows.map((r, i) => {
      const a = keep && r.at != null && r.at >= end ? r.at : i ? end + between : 0;
      end = a + r.len;
      return { a, b: end };
    });
  };
  const kept = place(true);
  return kept.every((s) => s.b <= blockLen) ? kept : place(false);
}

const TASKS_HEAD = '— Tasks in this block —';

/** The block's tasks as lines for the Google event description. */
export function tasksText(b, tasks) {
  if (!tasks?.length) return '';
  const sp = blockSpan(b);
  const lines = tasks.map((t) => {
    const s = taskSlot(t, sp);
    return `${doneIn(t, b) ? '☑' : '☐'} ${s ? `${clockLabel(s.a)}–${clockLabel(s.b)} ` : ''}${t.title}`;
  });
  return `${TASKS_HEAD}\n${lines.join('\n')}`;
}

/** A hub block as a Google Calendar event body (its tasks listed under the notes). */
export function blockToEvent(b, { timeZone, tasks = [] } = {}) {
  const list = tasksText(b, tasks);
  const ev = {
    summary: b.title || '(untitled)',
    location: b.address || '',
    description: [b.notes || '', list].filter(Boolean).join('\n\n'),
    // No pop-up, email or text reminders: Keith works from the hub, not Google's alerts.
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: {
      hubId: b.id || '', cat: b.cat || '', jobId: b.jobId || '', phase: b.phase == null ? '' : String(b.phase),
      projectId: b.projectId || '', activityId: b.activityId || '', partId: b.partId || '', fixed: b.fixed ? '1' : '', startClock: b.startClock ? '1' : '', done: b.done ? '1' : '',
    } },
  };
  if (b.allDay) {
    ev.start = { date: b.date };
    ev.end = { date: b.endDate || addDays(b.date, 1) };
  } else {
    ev.start = { dateTime: b.start, ...(timeZone ? { timeZone } : {}) };
    ev.end = { dateTime: b.end, ...(timeZone ? { timeZone } : {}) };
  }
  return ev;
}

/**
 * A sensible category for an event made outside the hub, from its title (Keith's routine blocks:
 * "Read", "Row", "Stretch/Mindfulness", "App Development", "Lunch"). Null when nothing fits.
 */
const CAT_WORDS = [
  ['read', /\b(read|reading|stretch|mindful\w*|meditat\w*|journal\w*|career capital|learn\w*)\b/i],
  ['exer', /\b(row|rowing|run|running|walk|gym|workout|exercise|bike|cycling|swim|yoga|lift\w*)\b/i],
  ['app', /\b(app|apps|software|coding|code|hub|claude)\b/i],
  ['design', /\b(design|estimate\w*|sketchup|ecabinets|quote|drawing\w*|rendering\w*|site meeting|measure)\b/i],
  ['cnc', /\b(cnc|shopbot|aspire|vcarve)\b/i],
  ['turn', /\b(turning|woodturning|lathe|bowl\w*)\b/i],
  ['shop', /\b(shop|workshop|jig\w*|maintenance|sharpen\w*)\b/i],
  ['admin', /\b(email|e-mail|admin|invoice\w*|bookkeeping|backup|approve|plan day|planning|portfolio|marketing|website)\b/i],
  ['pers', /\b(lunch|breakfast|dinner|get ready|shower|family|church|doctor|dentist|haircut|birthday|personal|errand\w*|investing|nap)\b/i],
];
export function guessCategory(title) {
  const t = String(title || '');
  for (const [cat, re] of CAT_WORDS) if (re.test(t)) return cat;
  return null;
}

/**
 * A Google event as block fields (without id or sync bookkeeping). Hub fields round-trip through
 * the event's private extended properties; events made in Google get a category guessed from the
 * title (catGuess: true), or the default.
 */
export function eventToBlock(ev, { defaultCat = 'admin' } = {}) {
  const p = ev.extendedProperties?.private || {};
  const allDay = !!ev.start?.date && !ev.start?.dateTime;
  const start = allDay ? null : new Date(ev.start.dateTime).toISOString();
  const end = allDay ? null : new Date(ev.end?.dateTime || ev.start.dateTime).toISOString();
  return {
    title: ev.summary || '(no title)',
    cat: p.cat || guessCategory(ev.summary) || defaultCat,
    catGuess: !p.cat,
    date: allDay ? ev.start.date : localDate(new Date(start)),
    endDate: allDay ? (ev.end?.date || addDays(ev.start.date, 1)) : null,
    allDay,
    start, end,
    address: ev.location || '',
    notes: stripTasks(ev.description),
    jobId: p.jobId || null,
    phase: p.phase === '' || p.phase == null ? null : Number(p.phase),
    projectId: p.projectId || null,
    activityId: p.activityId || null,
    partId: p.partId || null,
    fixed: p.fixed === '1',
    startClock: p.startClock === '1',
    done: p.done === '1',
    gRecurring: !!ev.recurringEventId,
  };
}

/** An event description without the task list the hub writes under it. */
export function stripTasks(desc) {
  const s = String(desc || '');
  const i = s.indexOf(TASKS_HEAD);
  return (i < 0 ? s : s.slice(0, i)).replace(/\s+$/, '');
}

/** Do the fields Google holds differ between a block and what an event says? */
export function differsFromEvent(b, fields) {
  const keys = ['title', 'cat', 'date', 'allDay', 'start', 'end', 'address', 'notes', 'jobId', 'phase', 'projectId', 'activityId', 'partId', 'fixed', 'startClock', 'done'];
  const norm = (v) => (v === undefined || v === '' || v === false ? null : v);
  return keys.some((k) => norm(b[k]) !== norm(fields[k]));
}

/** Google Maps link for an address (directions from wherever the phone is). */
export function mapsUrl(address) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(String(address || '').replace(/\s+/g, ' ').trim())}`;
}
