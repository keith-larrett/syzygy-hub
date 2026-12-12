// The app's single data store. Screens read from here and write through here.
// It mirrors the collections in memory, tracks sync state, and keeps an undo stack.
import { DEFAULT_SETTINGS } from './template.js';
import { newId } from '../lib/ids.js';
import { jobActuals, jobProfit } from '../lib/profit.js';

const COLLECTIONS = ['clients', 'jobs', 'settings'];

const state = {
  backend: null,
  user: null,
  clients: new Map(),
  jobs: new Map(),
  settingsDoc: {},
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
export function user() { return state.user; }

let unsubs = [];
export function startSync(u) {
  state.user = u;
  unsubs.forEach((f) => f());
  unsubs = COLLECTIONS.map((coll) => state.backend.subscribe(coll, (docs, meta) => {
    if (coll === 'settings') state.settingsDoc = docs.find((d) => d.id === 'main') || {};
    else state[coll] = new Map(docs.map((d) => [d.id, d]));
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
export function settings() { return { ...DEFAULT_SETTINGS, ...state.settingsDoc }; }
export function clients() { return [...state.clients.values()]; }
export function client(id) { return state.clients.get(id) || null; }
export function jobs() { return [...state.jobs.values()]; }
export function job(id) { return state.jobs.get(id) || null; }
export function jobsForClient(clientId) { return jobs().filter((j) => j.clientId === clientId); }

/** Profit picture for one job, using everything the hub knows about it. */
export function profitFor(j) {
  return jobProfit(j, jobActuals(j, {}), settings());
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
  const d = state[coll]?.get(id);
  if (!d) return null;
  const { id: _omit, ...rest } = d;
  return structuredClone(rest);
}

/**
 * Apply ops and record how to undo them.
 * ops: [{ type: 'set' | 'merge' | 'delete', coll, id, data }]
 */
function apply(ops, label) {
  const inverse = ops.map((op) => {
    const before = current(op.coll, op.id);
    return before ? { type: 'set', coll: op.coll, id: op.id, data: before } : { type: 'delete', coll: op.coll, id: op.id };
  }).reverse();
  track(state.backend.commit(ops));
  if (label) {
    undoStack.push({ label, inverse });
    if (undoStack.length > 50) undoStack.shift();
    window.dispatchEvent(new CustomEvent('hub:undoable', { detail: { label } }));
  }
}

export function canUndo() { return undoStack.length > 0; }
export function undo() {
  const entry = undoStack.pop();
  if (!entry) return null;
  track(state.backend.commit(entry.inverse));
  return entry.label;
}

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
