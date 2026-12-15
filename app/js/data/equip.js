// Equipment actions (Phase 5). Each writes through the store with an undo label.
import * as store from './store.js';
import { newId } from '../lib/ids.js';
import { localDate } from '../lib/time.js';
import { STARTER_EQUIPMENT, nextDue } from '../lib/equipment.js';
import { money } from '../lib/format.js';

export const list = () => store.equipment().filter((e) => !e.archived).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));

export function create(data) {
  return store.create('equipment', { kind: '', maker: '', model: '', serial: '', boughtAt: null, priceCents: null, photo: null, meterLabel: '', meter: null, notes: '', archived: false, schedule: [], log: [], order: Date.now(), ...data }, `Added ${data.name}`);
}
export function save(id, patch, label) {
  const e = store.equipmentItem(id);
  store.update('equipment', id, patch, label || `Changed ${e?.name || 'equipment'}`);
}
export function remove(id) {
  const e = store.equipmentItem(id);
  store.remove('equipment', id, `Deleted ${e?.name || 'equipment'}`);
}
export function addStarterList() {
  const today = localDate();
  const ops = STARTER_EQUIPMENT.map((m, i) => ({ type: 'create', coll: 'equipment', data: {
    kind: '', maker: '', model: '', serial: '', boughtAt: null, priceCents: null, photo: null, meterLabel: '', meter: null, notes: '', archived: false, log: [], order: i,
    ...m, schedule: (m.schedule || []).map((t) => ({ id: newId(), lastDone: null, lastMeter: null, notes: '', addedAt: today, ...t })),
  } }));
  store.batch(ops, `Added ${ops.length} machines`);
}

// ---------- Maintenance schedule ----------
export function saveTask(eqId, task) {
  const e = store.equipmentItem(eqId);
  const schedule = structuredClone(e.schedule || []);
  const i = schedule.findIndex((t) => t.id === task.id);
  if (i >= 0) schedule[i] = { ...schedule[i], ...task };
  else schedule.push({ id: newId(), lastDone: null, lastMeter: null, notes: '', addedAt: localDate(), ...task });
  save(eqId, { schedule }, i >= 0 ? `Changed ${task.name}` : `${task.name} added to ${e.name}`);
}
export function deleteTask(eqId, taskId) {
  const e = store.equipmentItem(eqId);
  const t = (e.schedule || []).find((x) => x.id === taskId);
  save(eqId, { schedule: (e.schedule || []).filter((x) => x.id !== taskId) }, `Removed ${t?.name || 'task'} from ${e.name}`);
}
/** Mark a maintenance task done: a Service entry goes in the log and the next due date moves on. */
export function markDone(eqId, taskId, { date = localDate(), costCents = 0, notes = '', meter = null } = {}) {
  const e = store.equipmentItem(eqId);
  const t = (e.schedule || []).find((x) => x.id === taskId);
  if (!t) return;
  const m = meter ?? e.meter ?? null;
  const schedule = (e.schedule || []).map((x) => (x.id === taskId ? { ...x, lastDone: date, lastMeter: m } : x));
  const log = [...(e.log || []), { id: newId(), date, type: 'Service', notes: notes || t.name, costCents, meter: m, taskId }];
  save(eqId, { schedule, log, ...(meter != null ? { meter } : {}) }, `${e.name}: ${t.name} done${costCents ? `, ${money(costCents)}` : ''}`);
}

// ---------- Service and repair log ----------
export function saveLog(eqId, entry) {
  const e = store.equipmentItem(eqId);
  const log = structuredClone(e.log || []);
  const i = entry.id ? log.findIndex((x) => x.id === entry.id) : -1;
  const { id: _drop, ...fields } = entry;
  if (i >= 0 && entry.id) log[i] = { ...log[i], ...fields }; else log.push({ ...fields, id: newId() });
  const patch = { log };
  // A newer meter reading than the machine's moves the meter on.
  if (entry.meter != null && entry.meter !== '' && (e.meter == null || Number(entry.meter) > Number(e.meter))) patch.meter = Number(entry.meter);
  save(eqId, patch, i >= 0 ? `Changed log entry on ${e.name}` : `${entry.type} logged on ${e.name}${entry.costCents ? `, ${money(entry.costCents)}` : ''}`);
}
export function deleteLog(eqId, entryId) {
  const e = store.equipmentItem(eqId);
  save(eqId, { log: (e.log || []).filter((x) => x.id !== entryId) }, `Removed a log entry from ${e.name}`);
}

/** A hub task for a maintenance job, due when it's due (so it can go on the calendar). */
export function taskFor(eqId, taskId) {
  const e = store.equipmentItem(eqId);
  const t = (e?.schedule || []).find((x) => x.id === taskId);
  if (!t) return null;
  const due = nextDue(t, e).date || localDate();
  return store.create('tasks', { title: `${e.name}: ${t.name}`, jobId: null, projectId: 'workshop', phase: null, estMinutes: 30, due: due < localDate() ? localDate() : due, priority: 3, repeat: '', notes: '', checklist: [], blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: Date.now(), source: 'equipment', equipmentId: eqId, maintenanceId: taskId }, `Task added: ${e.name}: ${t.name}`);
}
