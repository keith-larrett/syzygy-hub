// The app's single data store. Screens read from here and write through here.
// It mirrors the collections in memory, tracks sync state, and keeps an undo stack.
import { DEFAULT_SETTINGS } from './template.js';
import { newId } from '../lib/ids.js';
import { jobActuals, jobProfit } from '../lib/profit.js';
import { isRunning, isBilled } from '../lib/time.js';
import { normaliseJob, currentWorkTypes } from '../lib/job-lists.js';
import { markUnbilled } from '../lib/phases.js';
import { fromCategories } from '../lib/activities.js';

const COLLECTIONS = ['clients', 'jobs', 'settings', 'items', 'stockMoves', 'purchaseOrders', 'jobCosts', 'timeEntries', 'tasks', 'blocks', 'equipment', 'deliveries', 'scratchFiles'];

const state = {
  backend: null,
  user: null,
  clients: new Map(),
  jobs: new Map(),
  items: new Map(),
  stockMoves: new Map(),
  purchaseOrders: new Map(),
  jobCosts: new Map(),
  timeEntries: new Map(),
  tasks: new Map(),
  blocks: new Map(),
  equipment: new Map(),
  deliveries: new Map(),
  scratchFiles: new Map(),
  settingsDoc: {},
  activities: null,
  loaded: new Set(),
  pending: 0,
  online: navigator.onLine,
  lastSyncedAt: null,
  error: null,
};

const listeners = new Set();
const undoStack = [];
let notifyQueued = false;

/** Subscribe to any data or sync change. Returns an unsubscribe function. */
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() {
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => { notifyQueued = false; listeners.forEach((fn) => fn()); });
}

export function setBackend(backend) { state.backend = backend; }
export function backendKind() { return state.backend?.kind; }
export function idToken() { return state.backend?.idToken?.() || Promise.resolve(null); }
export function projectId() { return state.backend?.projectId || null; }
/** File storage (photos, receipts): { put(path, blob, type), url(path), remove(path) }. */
export function files() { return state.backend?.files || null; }
export function user() { return state.user; }

/** Settings with Preliminaries and Close-out marked "not billed" in every template saved before it was. */
function withUnbilled(doc) {
  const out = { ...doc };
  if (doc.phaseTemplate) out.phaseTemplate = markUnbilled(doc.phaseTemplate);
  for (const k of ['templates', 'typeTemplates']) if (doc[k]) out[k] = doc[k].map((t) => ({ ...t, phases: markUnbilled(t.phases) }));
  return out;
}

let rawJobs = new Map(); // jobs as stored, so an undo puts back exactly what was there
let unsubs = [];
export function startSync(u) {
  state.user = u;
  unsubs.forEach((f) => f());
  unsubs = COLLECTIONS.map((coll) => state.backend.subscribe(coll, (docs, meta) => {
    if (coll === 'settings') {
      const doc = docs.find((d) => d.id === 'main') || {};
      state.settingsDoc = withUnbilled(doc);
      state.activities = doc.activitiesSet ? doc.overheadCategories : fromCategories(doc.overheadCategories);
    }
    else if (coll === 'jobs') { rawJobs = new Map(docs.map((d) => [d.id, d])); state.jobs = new Map(docs.map((d) => [d.id, normaliseJob(d)])); }
    else state[coll] = new Map(docs.map((d) => [d.id, d]));
    if (coll === 'stockMoves' || coll === 'jobCosts' || coll === 'timeEntries') byJob.delete(coll);
    if (coll === 'timeEntries') { byDate = null; aboutIdx = null; byTask = null; }
    if (coll === 'blocks') { blocksIdx = null; taskBlocks = null; alsoBlocks = null; tasksIdx = null; }
    if (coll === 'tasks') tasksIdx = null;
    state.loaded.add(coll);
    if (!meta.fromCache && !meta.pending && state.pending === 0) state.lastSyncedAt = new Date();
    state.error = null;
    notify();
  }, (err) => {
    state.error = err;
    if (err?.code === 'permission-denied') state.denied = true;
    console.error(coll, err);
    notify();
  }));
}
export function stopSync() { unsubs.forEach((f) => f()); unsubs = []; state.loaded.clear(); }

export function isDenied() { return !!state.denied; }
export function isLoaded() { return COLLECTIONS.every((c) => state.loaded.has(c)); }

window.addEventListener('online', () => { state.online = true; notify(); });
window.addEventListener('offline', () => { state.online = false; notify(); });

// ---------- Reads ----------
export function settings() {
  const s = { ...DEFAULT_SETTINGS, ...state.settingsDoc, ...(state.activities ? { overheadCategories: state.activities, activitiesSet: true } : {}) };
  s.workTypes = currentWorkTypes(s.workTypes);
  return s;
}
/** Activities: the overhead categories, and personal time that's only scheduled (lib/activities.js). */
export function activities() { return settings().overheadCategories; }
export function activity(id) { return activities().find((a) => a.id === id) || null; }
export function clients() { return [...state.clients.values()]; }
export function client(id) { return state.clients.get(id) || null; }
export function jobs() { return [...state.jobs.values()]; }
export function job(id) { return state.jobs.get(id) || null; }
export function jobsForClient(clientId) { return jobs().filter((j) => j.clientId === clientId); }

// Inventory, purchasing and job costs (Phase 2).
export function items() { return [...state.items.values()]; }
export function item(id) { return state.items.get(id) || null; }
export function stockMoves() { return [...state.stockMoves.values()]; }
export function movesForItem(itemId) { return stockMoves().filter((m) => m.itemId === itemId).sort(byAtDesc); }
export function purchaseOrders() { return [...state.purchaseOrders.values()]; }
export function purchaseOrder(id) { return state.purchaseOrders.get(id) || null; }
export function jobCosts() { return [...state.jobCosts.values()]; }
export function jobCost(id) { return state.jobCosts.get(id) || null; }
const byAtDesc = (a, b) => (b.at || b.start || b.date || '').localeCompare(a.at || a.start || a.date || '');

// Time clock (Phase 3).
export function timeEntries() { return [...state.timeEntries.values()]; }
export function timeEntry(id) { return state.timeEntries.get(id) || null; }
/** The running clock entry, if any (the newest, should two devices both have started one). */
export function running() {
  let r = null;
  for (const t of state.timeEntries.values()) if (isRunning(t) && (!r || t.start > r.start)) r = t;
  return r;
}
let byDate = null;
/** Entries on one local day, earliest first. */
export function entriesOn(date) {
  if (!byDate) {
    byDate = new Map();
    for (const t of state.timeEntries.values()) {
      if (!byDate.has(t.date)) byDate.set(t.date, []);
      byDate.get(t.date).push(t);
    }
    for (const l of byDate.values()) l.sort((a, b) => (a.start || 'z').localeCompare(b.start || 'z'));
  }
  return byDate.get(date) || [];
}
let aboutIdx = null;
/** Overhead entries spent on a job's lead and design (phase 0, not billed). */
export function leadEntriesFor(jobId) {
  if (!aboutIdx) {
    aboutIdx = new Map();
    for (const t of state.timeEntries.values()) if (!t.jobId && t.aboutJobId) {
      if (!aboutIdx.has(t.aboutJobId)) aboutIdx.set(t.aboutJobId, []);
      aboutIdx.get(t.aboutJobId).push(t);
    }
  }
  return aboutIdx.get(jobId) || [];
}

// Tasks and time blocks (Phase 4).
export function tasks() { return [...state.tasks.values()]; }
export function task(id) { return state.tasks.get(id) || null; }
export function blocks() { return [...state.blocks.values()].filter((b) => !b.deleted); }
export function block(id) { const b = state.blocks.get(id); return b && !b.deleted ? b : null; }
/** Every block doc, including ones deleted in the hub and waiting for Google (for the sync engine). */
export function allBlocks() { return [...state.blocks.values()]; }
let blocksIdx = null;
/** Blocks on one local day (all-day events on each day they cover), earliest first. */
export function blocksOn(date) {
  if (!blocksIdx) {
    blocksIdx = new Map();
    const add = (d, b) => { if (!blocksIdx.has(d)) blocksIdx.set(d, []); blocksIdx.get(d).push(b); };
    for (const b of state.blocks.values()) {
      if (b.deleted || !b.date) continue;
      if (b.allDay && b.endDate && b.endDate > b.date) {
        for (let d = b.date, i = 0; d < b.endDate && i < 60; i++) { add(d, b); const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + 1); d = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }
      } else add(b.date, b);
    }
    for (const l of blocksIdx.values()) l.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  }
  return blocksIdx.get(date) || [];
}
let tasksIdx = null;
function taskIndex() {
  if (!tasksIdx) {
    tasksIdx = { byBlock: new Map(), byJob: new Map() };
    for (const t of state.tasks.values()) {
      if (t.blockId) { if (!tasksIdx.byBlock.has(t.blockId)) tasksIdx.byBlock.set(t.blockId, []); tasksIdx.byBlock.get(t.blockId).push(t); }
      if (t.jobId) { if (!tasksIdx.byJob.has(t.jobId)) tasksIdx.byJob.set(t.jobId, []); tasksIdx.byJob.get(t.jobId).push(t); }
    }
    // Tasks here for another sitting: the same task, shown with the time it has in this block.
    for (const b of state.blocks.values()) {
      if (b.deleted) continue;
      for (const x of b.also || []) {
        const t = state.tasks.get(x.taskId);
        if (!t || t.blockId === b.id) continue;
        if (!tasksIdx.byBlock.has(b.id)) tasksIdx.byBlock.set(b.id, []);
        tasksIdx.byBlock.get(b.id).push({ ...t, slot: x.slot || null, also: true });
      }
    }
    const ord = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || '');
    for (const l of tasksIdx.byBlock.values()) l.sort(ord);
    for (const l of tasksIdx.byJob.values()) l.sort(ord);
  }
  return tasksIdx;
}
let taskBlocks = null;
/** Blocks made for one task (block.taskId). A task worked on over several sittings has several. */
export function blocksForTask(taskId) {
  if (!taskBlocks) {
    taskBlocks = new Map();
    for (const b of state.blocks.values()) {
      if (!b.taskId || b.deleted) continue;
      if (!taskBlocks.has(b.taskId)) taskBlocks.set(b.taskId, []);
      taskBlocks.get(b.taskId).push(b);
    }
  }
  return taskBlocks.get(taskId) || [];
}
let alsoBlocks = null;
/** Shared blocks where a task has another sitting (block.also), besides its first one (task.blockId). */
export function blocksAlso(taskId) {
  if (!alsoBlocks) {
    alsoBlocks = new Map();
    for (const b of state.blocks.values()) {
      if (b.deleted) continue;
      for (const x of b.also || []) {
        if (!alsoBlocks.has(x.taskId)) alsoBlocks.set(x.taskId, []);
        alsoBlocks.get(x.taskId).push(b);
      }
    }
  }
  return alsoBlocks.get(taskId) || [];
}
let byTask = null;
/** Clocked time recorded against one task. */
export function entriesForTask(taskId) {
  if (!byTask) {
    byTask = new Map();
    for (const t of state.timeEntries.values()) {
      if (!t.taskId) continue;
      if (!byTask.has(t.taskId)) byTask.set(t.taskId, []);
      byTask.get(t.taskId).push(t);
    }
  }
  return byTask.get(taskId) || [];
}
/** Tasks in a block. One marked `also` is here for another sitting: its slot belongs to the block. */
export function tasksInBlock(blockId) { return taskIndex().byBlock.get(blockId) || []; }
export function tasksForJob(jobId) { return taskIndex().byJob.get(jobId) || []; }

// Equipment (Phase 5).
export function equipment() { return [...state.equipment.values()]; }
export function equipmentItem(id) { return state.equipment.get(id) || null; }

// Deliveries on their way, and those that have come.
export function deliveries() { return [...state.deliveries.values()]; }
export function delivery(id) { return state.deliveries.get(id) || null; }
/** The day a delivery came, or is expected: the day of its unloading time while it has some. */
export function deliveryDay(d) { return (d.done && d.deliveredOn) || block(d.blockId)?.date || d.date; }

// Files saved in ScratchPad (lib/scratch.js).
export function scratchFiles() { return [...state.scratchFiles.values()]; }
export function scratchFile(id) { return state.scratchFiles.get(id) || null; }
export function scratchForJob(jobId) { return scratchFiles().filter((f) => f.jobId === jobId); }

// Moves and costs grouped by job, rebuilt only when those collections change.
const byJob = new Map();
function indexByJob(coll) {
  if (!byJob.has(coll)) {
    const m = new Map();
    for (const d of state[coll].values()) {
      if (!d.jobId) continue;
      if (!m.has(d.jobId)) m.set(d.jobId, []);
      m.get(d.jobId).push(d);
    }
    for (const list of m.values()) list.sort(byAtDesc);
    byJob.set(coll, m);
  }
  return byJob.get(coll);
}
export function movesForJob(jobId) { return indexByJob('stockMoves').get(jobId) || []; }
export function costsForJob(jobId) { return indexByJob('jobCosts').get(jobId) || []; }
export function entriesForJob(jobId) { return indexByJob('timeEntries').get(jobId) || []; }

/** Everything the hub records against a job (for the profit maths). */
export function recordsFor(j) {
  return { timeEntries: entriesForJob(j.id), stockMoves: movesForJob(j.id), jobCosts: costsForJob(j.id) };
}
export function actualsFor(j) { return jobActuals(j, recordsFor(j)); }
/** Does this time count as job labor? Not on overhead, or a phase that isn't billed. */
export function billedTime(t) { return isBilled(t, t.jobId && job(t.jobId)); }
/** Profit picture for one job, using everything the hub knows about it. */
export function profitFor(j) {
  return jobProfit(j, actualsFor(j), settings());
}

export function syncState() {
  if (state.error) return { kind: 'error', label: 'Sync error · Retry', detail: String(state.error.message || state.error) };
  if (!state.online) return { kind: 'offline', label: state.pending ? `Offline · ${state.pending} waiting` : 'Offline · saved on this device' };
  if (state.pending) return { kind: 'syncing', label: `Syncing ${state.pending} ${state.pending === 1 ? 'change' : 'changes'}` };
  const t = state.lastSyncedAt || new Date();
  return { kind: 'synced', label: `Synced ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` };
}

// ---------- Writes ----------
function track(promise) {
  state.pending++;
  notify();
  return promise
    .then(() => { state.lastSyncedAt = new Date(); })
    .catch((err) => { state.error = err; console.error(err); })
    .finally(() => { state.pending = Math.max(0, state.pending - 1); notify(); });
}

function current(coll, id) {
  if (coll === 'settings') return id === 'main' ? { ...state.settingsDoc } : null;
  const d = coll === 'jobs' ? rawJobs.get(id) : state[coll]?.get(id);
  if (!d) return null;
  const { id: _omit, ...rest } = d;
  return structuredClone(rest);
}

/**
 * Apply ops and record how to undo them.
 * ops: [{ type: 'set' | 'merge' | 'delete', coll, id, data }]
 * exact: the undo puts everything back just as it was, and doesn't mark blocks as changed for Google.
 */
function apply(ops, label, { exact = false } = {}) {
  const inverse = ops.map((op) => {
    const before = current(op.coll, op.id);
    return before ? { type: 'set', coll: op.coll, id: op.id, data: before } : { type: 'delete', coll: op.coll, id: op.id };
  }).reverse();
  track(state.backend.commit(ops));
  if (label) {
    undoStack.push({ label, inverse, exact });
    if (undoStack.length > 50) undoStack.shift();
    window.dispatchEvent(new CustomEvent('hub:undoable', { detail: { label } }));
  }
}

export function canUndo() { return undoStack.length > 0; }
export function undo() {
  const entry = undoStack.pop();
  if (!entry) return null;
  const now = new Date().toISOString();
  const ops = entry.exact ? entry.inverse : entry.inverse.map((op) => {
    // A block that reached Google since it was made is deleted there too: mark it, the sync removes it.
    if (op.type === 'delete' && op.coll === 'blocks' && state.blocks.get(op.id)?.gId) {
      return { type: 'merge', coll: 'blocks', id: op.id, data: { deleted: true, updatedAt: now } };
    }
    // Restored docs count as changed now, so Google gets them back.
    if (op.type === 'set' && op.coll === 'blocks') {
      const live = state.blocks.get(op.id);
      const keep = live ? { gId: live.gId ?? op.data.gId ?? null, gCal: live.gCal ?? op.data.gCal ?? null, gEtag: live.gEtag ?? null, gSyncedAt: live.gSyncedAt ?? null } : {};
      return { ...op, data: { ...op.data, ...keep, deleted: false, updatedAt: now } };
    }
    return op;
  });
  track(state.backend.commit(ops));
  return entry.label;
}

/** Writes from the Google sync: no undo entry and no new updatedAt (so they don't count as hub edits). */
export function syncWrite(ops) {
  if (!ops.length) return Promise.resolve();
  return track(state.backend.commit(ops));
}
export function rawBlock(id) { return state.blocks.get(id) || null; }

const stamp = (data, isNew) => {
  const now = new Date().toISOString();
  return isNew ? { ...data, createdAt: now, updatedAt: now } : { ...data, updatedAt: now };
};

export function create(coll, data, label) {
  const id = newId();
  apply([{ type: 'set', coll, id, data: stamp(data, true) }], label);
  return id;
}

export function update(coll, id, patch, label) {
  apply([{ type: 'merge', coll, id, data: stamp(patch, false) }], label);
}

/** Replace a whole document (use when removing fields or replacing arrays inside objects). */
export function replace(coll, id, data, label) {
  const before = current(coll, id) || {};
  apply([{ type: 'set', coll, id, data: stamp({ ...data, createdAt: before.createdAt || data.createdAt }, false) }], label);
}

export function remove(coll, id, label) {
  apply([{ type: 'delete', coll, id }], label);
}

/**
 * Several changes as one undoable step, e.g. a pull writes the stock move and the item's new count.
 * ops: [{ type: 'create' | 'merge' | 'set' | 'delete', coll, id?, data }]. Returns the ids, in order.
 */
export function batch(ops, label, opts) {
  const ids = [];
  const real = ops.map((op) => {
    if (op.type === 'create') {
      const id = op.id || newId();
      ids.push(id);
      return { type: 'set', coll: op.coll, id, data: stamp(op.data, true) };
    }
    ids.push(op.id);
    if (op.type === 'delete') return { type: 'delete', coll: op.coll, id: op.id };
    if (op.type === 'set') {
      const before = current(op.coll, op.id) || {};
      return { type: 'set', coll: op.coll, id: op.id, data: stamp({ ...op.data, createdAt: before.createdAt || op.data.createdAt }, false) };
    }
    return { type: 'merge', coll: op.coll, id: op.id, data: stamp(op.data, false) };
  });
  apply(real, label, opts);
  return ids;
}

export function saveSettings(patch, label = 'Settings changed') {
  apply([{ type: 'merge', coll: 'settings', id: 'main', data: stamp(patch, false) }], label);
}

/** Bulk import (no undo entry; the import screen offers its own "remove imported" action). */
export function importDocs(ops) {
  return track(state.backend.commit(ops.map((o) => ({ type: 'set', ...o }))));
}

export function signIn() { return state.backend.signIn(); }
export function signOut() { stopSync(); state.user = null; return state.backend.signOut(); }
export function resetDemo() { state.backend.reset?.(); }
