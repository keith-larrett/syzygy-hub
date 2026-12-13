// TSheets (QuickBooks Time) timesheet export -> hub time entries. Pure, no DOM, tested in tests/tsheets.test.js.
//
// Export from TSheets: Reports > Timesheet details (one row per timesheet) as CSV. Columns used:
//   local_date, local_start_time, local_end_time, tz, hours, jobcode_1, jobcode_2, jobcode_3, notes, approved_status
// jobcode_1 is the customer (or "Workshop Service" for overhead), jobcode_2 the job ("Job 01 Built In Bookcase")
// or the overhead category ("Shallow Work"). Phases didn't exist in TSheets, so they are guessed from the note.
import { guessPhase, aboutLabel } from './time.js';

export const OVERHEAD_PARENT = 'Workshop Service';
const OVERHEAD_RENAME = { Improvement: 'Workshop Improvement', Maintenance: 'Workshop Maintenance' };

export const slug = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** RFC 4180 CSV -> array of arrays. Handles quotes, doubled quotes and newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = []; let field = ''; let q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

/** Rows as objects keyed by the header row (the first row that has jobcode_1 and local_date). */
export function tsheetsRows(text) {
  const rows = parseCsv(text);
  const h = rows.findIndex((r) => r.includes('jobcode_1') && r.includes('local_date'));
  if (h < 0) return null;
  const head = rows[h];
  return rows.slice(h + 1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}

/** 53-bit FNV-style hash -> base36, for stable ids so importing twice never duplicates. */
export function hash(str) {
  let h1 = 0xdeadbeef; let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** "2026-01-01 09:30:00" at UTC offset -5 -> ISO in UTC. */
export function toIso(local, tz) {
  if (!local) return null;
  const m = String(local).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
  if (!m) return null;
  const off = Number(tz);
  const sign = off < 0 ? '-' : '+';
  const hh = String(Math.floor(Math.abs(off))).padStart(2, '0');
  const mm = String(Math.round((Math.abs(off) % 1) * 60)).padStart(2, '0');
  const d = new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:00${Number.isFinite(off) && local ? `${sign}${hh}:${mm}` : ''}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** "Job 01 Built In Bookcase" -> { number: 1, name: 'Built In Bookcase' } */
export function splitJob(label) {
  const m = String(label || '').match(/^\s*job\s*0*(\d+)\s*[-:·]?\s*(.*)$/i);
  return m ? { number: Number(m[1]), name: m[2].trim() || String(label).trim() } : { number: null, name: String(label || '').trim() };
}

export function guessType(name) {
  const n = String(name || '').toLowerCase();
  if (/fireplace/.test(n)) return 'Fireplace surround';
  if (/floating shel/.test(n)) return 'Floating shelves';
  if (/kitchen|island/.test(n)) return 'Kitchen';
  if (/vanity/.test(n)) return 'Vanity';
  if (/cnc|platform/.test(n)) return 'CNC services';
  if (/built|bookcase|shelving|cabinetry|mudroom|pantry/.test(n)) return 'Built-ins';
  if (/tv cabinet|chair|table|nightstand|desk|bench/.test(n)) return 'Furniture';
  if (/trim|mill|ceiling|arch/.test(n)) return 'Millwork';
  return 'Other';
}

/**
 * Turn TSheets rows into hub entries and the list of TSheets jobs they belong to.
 * Returns { entries, jobs, overhead, from, to }:
 *   entries  hub timeEntries with id, plus tsJob (the job key) or overhead, aboutLabel
 *   jobs     [{ key, client, label, number, name, type, minutes, count, first, last }]
 *   overhead [{ id, name, minutes }]
 */
export function convert(rows) {
  const entries = [];
  const jobs = new Map();
  const overhead = new Map();
  const seen = new Map();
  let from = null; let to = null;
  for (const r of rows) {
    const date = (r.local_date || '').slice(0, 10);
    const hrs = Number(r.hours);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(hrs)) continue;
    const j1 = (r.jobcode_1 || '').trim(); const j2 = (r.jobcode_2 || '').trim(); const j3 = (r.jobcode_3 || '').trim();
    const note = String(r.notes || '').replace(/\r/g, '').trim();
    const start = toIso(r.local_start_time, r.tz);
    const end = toIso(r.local_end_time, r.tz);
    const minutes = Math.round(hrs * 60);
    const base = [date, r.local_start_time, r.local_end_time, r.hours, j1, j2, j3, note].join('|');
    const n = (seen.get(base) || 0) + 1; seen.set(base, n);
    const e = {
      id: `ts-${hash(`${base}|${n}`)}`, date, start, end, minutes, note: j3 ? `${j3}: ${note}`.trim() : note,
      approved: !r.approved_status || r.approved_status === 'approved', source: 'tsheets', jobId: null, phase: null,
    };
    if (j1 === OVERHEAD_PARENT || !j1) {
      const name = OVERHEAD_RENAME[j2] || j2 || 'General';
      const id = slug(name);
      e.overhead = id;
      const about = aboutLabel(note);
      if (about) e.aboutLabel = about;
      const o = overhead.get(id) || { id, name, minutes: 0 };
      o.minutes += minutes; overhead.set(id, o);
    } else {
      const key = slug(`${j1} ${j2}`);
      const { number, name } = splitJob(j2);
      const j = jobs.get(key) || { key, client: j1, label: `${j1} - ${j2}`, number, name, type: guessType(name), minutes: 0, count: 0, first: date, last: date };
      j.minutes += minutes; j.count++;
      if (date < j.first) j.first = date;
      if (date > j.last) j.last = date;
      jobs.set(key, j);
      e.tsJob = key;
      const ph = guessPhase(note);
      if (ph != null) { e.phase = ph; e.phaseGuessed = true; }
    }
    if (!from || date < from) from = date;
    if (!to || date > to) to = date;
    entries.push(e);
  }
  return {
    entries,
    jobs: [...jobs.values()].sort((a, b) => b.last.localeCompare(a.last)),
    overhead: [...overhead.values()].sort((a, b) => b.minutes - a.minutes),
    from, to,
  };
}
