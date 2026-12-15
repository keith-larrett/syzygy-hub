// Equipment maths (Phase 5): when maintenance is due, and the service log's totals. Pure functions,
// no DOM, so they run under `node --test`. Money in integer cents.
//
// An equipment doc (Firestore `equipment`, spec data model):
//   name, kind ('CNC'), maker, model, serial, boughtAt ('YYYY-MM-DD'), priceCents, photo (small JPEG data URL),
//   meterLabel ('Spindle hours'), meter (current reading), notes, archived,
//   schedule: [{ id, name, every, unit ('days' | 'weeks' | 'months' | 'years' | 'hours'), lastDone, lastMeter, notes }],
//   log: [{ id, date, type ('Service' | 'Repair' | 'Upgrade' | 'Inspection' | 'Other'), notes, costCents, meter, taskId }]

import { addDays, localDate } from './time.js';

export const UNITS = [
  { id: 'days', one: 'day', many: 'days' },
  { id: 'weeks', one: 'week', many: 'weeks' },
  { id: 'months', one: 'month', many: 'months' },
  { id: 'years', one: 'year', many: 'years' },
  { id: 'hours', one: 'hour of use', many: 'hours of use' },
];
export const LOG_TYPES = ['Service', 'Repair', 'Upgrade', 'Inspection', 'Other'];
/** How soon "due soon" starts: 14 days ahead, or within 10% of a meter interval. */
export const SOON_DAYS = 14;

/** 'YYYY-MM-DD' plus an interval (months keep the day, clamped to the month's end). */
export function addInterval(date, every, unit) {
  const n = Math.max(1, Math.round(every || 1));
  if (unit === 'days') return addDays(date, n);
  if (unit === 'weeks') return addDays(date, 7 * n);
  const months = unit === 'years' ? 12 * n : n;
  const d = new Date(`${date}T12:00:00`);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return localDate(t);
}

/** "Every month", "Every 3 months", "About 400 h" */
export function everyText(task) {
  if (task.unit === 'hours') return `About ${Number(task.every || 0).toLocaleString('en-US')} h`;
  const u = UNITS.find((x) => x.id === task.unit) || UNITS[2];
  return Number(task.every) === 1 ? `Every ${u.one}` : `Every ${task.every} ${u.many}`;
}

/**
 * When a maintenance task is next due.
 * Date tasks count from the last time it was done (or the purchase date, or when it was added).
 * Meter tasks count from the meter reading when last done (or 0).
 * Returns { date | null, meter | null, status: 'overdue' | 'due' | 'soon' | 'ok' | 'unknown', days | null, left | null }.
 */
export function nextDue(task, eq = {}, today = localDate()) {
  if (task.unit === 'hours') {
    const at = (Number(task.lastMeter) || 0) + (Number(task.every) || 0);
    if (eq.meter == null || eq.meter === '') return { date: null, meter: at, status: 'unknown', days: null, left: null };
    const left = at - Number(eq.meter);
    const status = left <= 0 ? (left < 0 ? 'overdue' : 'due') : left <= (Number(task.every) || 0) * 0.1 ? 'soon' : 'ok';
    return { date: null, meter: at, status, days: null, left };
  }
  const base = task.lastDone || eq.boughtAt || (task.addedAt || '').slice(0, 10) || today;
  const date = addInterval(base, task.every, task.unit);
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  const status = days < 0 ? 'overdue' : days === 0 ? 'due' : days <= SOON_DAYS ? 'soon' : 'ok';
  return { date, meter: null, status, days, left: null };
}

const RANK = { overdue: 3, due: 2, soon: 1, ok: 0, unknown: 0 };
/** The most urgent status across a machine's tasks. */
export function machineStatus(eq, today = localDate()) {
  let worst = 'ok';
  for (const t of eq.schedule || []) {
    const s = nextDue(t, eq, today).status;
    if (RANK[s] > RANK[worst]) worst = s;
  }
  return worst;
}
/** Every task that is overdue, due today or due soon, most urgent first: [{ eq, task, due }]. */
export function dueList(equipment, today = localDate(), { includeSoon = true } = {}) {
  const out = [];
  for (const eq of equipment) {
    if (eq.archived) continue;
    for (const task of eq.schedule || []) {
      const due = nextDue(task, eq, today);
      if (due.status === 'overdue' || due.status === 'due' || (includeSoon && due.status === 'soon')) out.push({ eq, task, due });
    }
  }
  return out.sort((a, b) => RANK[b.due.status] - RANK[a.due.status] || (a.due.days ?? 0) - (b.due.days ?? 0));
}

/** Service log totals for a year (or all years): { count, costCents }. */
export function logTotals(log = [], year = null) {
  let count = 0; let costCents = 0;
  for (const e of log) {
    if (year && String(e.date || '').slice(0, 4) !== String(year)) continue;
    count++; costCents += e.costCents || 0;
  }
  return { count, costCents };
}

/** Log entries newest first. */
export const sortedLog = (log = []) => [...log].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

/** A sensible starting list (spec: Equipment), all editable. Purchase details are left blank. */
export const STARTER_EQUIPMENT = [
  { name: 'CNC router', kind: 'CNC', meterLabel: 'Spindle hours', schedule: [
    { name: 'Lube linear rails and racks', every: 1, unit: 'months' }, { name: 'Check spindle runout', every: 3, unit: 'months' },
    { name: 'Clean VFD filter', every: 6, unit: 'months' }, { name: 'Replace spoilboard', every: 400, unit: 'hours' }] },
  { name: 'Table saw', kind: 'Saw', schedule: [{ name: 'Clean and wax the top, check blade alignment', every: 3, unit: 'months' }] },
  { name: 'Jointer', kind: 'Jointer', schedule: [{ name: 'Rotate or replace cutter inserts', every: 6, unit: 'months' }] },
  { name: 'Planer', kind: 'Planer', schedule: [{ name: 'Rotate or replace cutter inserts', every: 6, unit: 'months' }, { name: 'Clean and wax the bed', every: 3, unit: 'months' }] },
  { name: 'Laser engraver', kind: 'Laser', schedule: [{ name: 'Clean lens and mirrors', every: 1, unit: 'months' }] },
  { name: 'Dust collector', kind: 'Dust', schedule: [{ name: 'Empty bin and clean filter', every: 1, unit: 'months' }] },
  { name: 'Edge bander', kind: 'Edge bander', schedule: [{ name: 'Clean glue pot', every: 1, unit: 'months' }] },
];

// ---------- Insurance list ----------
/** The value an item is insured for: replacement value if set, else what was paid. */
export const insuredCents = (e) => (e.replacementCents != null ? e.replacementCents : e.priceCents) ?? 0;

/** Machines grouped by kind (biggest total first), with group and grand totals. Archived ones are left out. */
export function insuranceGroups(list) {
  const groups = new Map();
  for (const e of list) {
    if (e.archived) continue;
    const k = e.kind || 'Other';
    if (!groups.has(k)) groups.set(k, { kind: k, items: [], paidCents: 0, insuredCents: 0 });
    const g = groups.get(k);
    g.items.push(e);
    g.paidCents += e.priceCents ?? 0;
    g.insuredCents += insuredCents(e);
  }
  const out = [...groups.values()];
  for (const g of out) g.items.sort((a, b) => insuredCents(b) - insuredCents(a) || a.name.localeCompare(b.name));
  out.sort((a, b) => b.insuredCents - a.insuredCents || a.kind.localeCompare(b.kind));
  const total = out.reduce((t, g) => ({ count: t.count + g.items.length, paidCents: t.paidCents + g.paidCents, insuredCents: t.insuredCents + g.insuredCents }), { count: 0, paidCents: 0, insuredCents: 0 });
  const missing = {
    price: out.flatMap((g) => g.items).filter((e) => e.priceCents == null && e.replacementCents == null).length,
    photo: out.flatMap((g) => g.items).filter((e) => !(e.photos?.length || e.photo)).length,
    receipt: out.flatMap((g) => g.items).filter((e) => !e.receipts?.length).length,
    serial: out.flatMap((g) => g.items).filter((e) => !e.serial).length,
  };
  return { groups: out, total, missing };
}

const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const dollars = (c) => (c == null ? '' : (c / 100).toFixed(2));

/** The insurance list as CSV text (opens in Excel or Google Sheets). */
export function insuranceCsv(list) {
  const { groups } = insuranceGroups(list);
  const rows = [['Kind', 'Item', 'Maker', 'Model', 'Serial number', 'Bought', 'Price paid', 'Replacement value', 'Photos', 'Receipt', 'Notes']];
  for (const g of groups) for (const e of g.items) {
    rows.push([g.kind, e.name, e.maker, e.model, e.serial, e.boughtAt, dollars(e.priceCents), dollars(e.replacementCents), e.photos?.length || (e.photo ? 1 : 0), e.receipts?.length ? 'Yes' : 'No', e.notes]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/** A web address that opens: adds https:// when missing. */
export function webUrl(s) {
  const t = (s || '').trim();
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

// ---------- Moving starter-list schedules onto real machines ----------
const STARTER_WORDS = {
  'CNC router': ['cnc'], 'Table saw': ['table saw', 'sliding table'], Jointer: ['jointer'], Planer: ['planer'],
  'Laser engraver': ['laser'], 'Dust collector': ['dust collector'], 'Edge bander': ['edge bander', 'edgebander', 'conturo'],
};
/**
 * Best guess at which real machine a starter-list machine stands for, by name words.
 * Prefers heavy, then stationary machines, then the more expensive, when several match. Returns an id or null.
 */
export function matchStarter(starter, machines) {
  const words = STARTER_WORDS[starter.name] || [starter.name.toLowerCase()];
  const hits = machines.filter((m) => {
    const n = `${m.name} ${m.model || ''}`.toLowerCase();
    return words.some((w) => n.includes(w)) && !/lipping|blade|cutter|guide|fence|insert/.test(n);
  });
  const weight = (m) => ({ 'Heavy Machinery': 2, 'Stationary Equipment': 1 }[m.kind] || 0);
  hits.sort((a, b) => weight(b) - weight(a) || (b.priceCents ?? 0) - (a.priceCents ?? 0));
  return hits[0]?.id ?? null;
}
/** Is this machine an untouched starter-list entry (made by "Add the starter list")? */
export const isStarter = (e) => !e.source && STARTER_EQUIPMENT.some((s) => s.name === e.name) && !e.maker && !e.model && !e.priceCents;
