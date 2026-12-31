// Clock and time entry actions. Each writes through the store with an undo label, so the toast
// and Ctrl-Z put it back. Starting while another clock runs stops that one in the same step.
// The running clock is a timeEntries doc with no end, so it shows on every device and survives
// a reload or no signal (Firestore keeps it on the device until it syncs).
import * as store from './store.js';
import { clientShort } from '../lib/format.js';
import { localDate, entryMinutes, splitEntry, isRunning } from '../lib/time.js';
import { activityLabel, defaultActivity } from '../lib/activities.js';

const nowIso = () => new Date().toISOString();

export function targetLabel(t) {
  if (!t) return '';
  if (t.jobId) {
    const j = store.job(t.jobId);
    const c = j && store.client(j.clientId);
    const who = clientShort(c);
    return [who, j?.name || 'Deleted job'].filter(Boolean).join(' · ');
  }
  return overheadName(t.overhead, t.partId);
}
export function phaseLabel(t) {
  if (t?.phase == null || !t.jobId) return '';
  const ph = store.job(t.jobId)?.phases?.find((p) => p.n === t.phase);
  return `Ph ${t.phase}${ph ? ` ${ph.name}` : ''}`;
}
export function overheadName(id, partId = null) {
  return activityLabel(store.activity(id), partId) || (id ? id.replace(/-/g, ' ') : 'Overhead');
}
/** The activity the clock and new entries start on. */
export const usualActivity = () => defaultActivity(store.activities())?.id || 'shallow-work';

/** Close a running entry: end now, minutes fixed. Returns the op (or a delete for a mis-tap under a minute). */
function stopOp(t, at = nowIso(), patch = {}) {
  const minutes = Math.max(0, Math.round((Date.parse(at) - Date.parse(patch.start || t.start)) / 60000));
  if (minutes < 1) return { type: 'delete', coll: 'timeEntries', id: t.id };
  return { type: 'merge', coll: 'timeEntries', id: t.id, data: { ...patch, end: at, minutes } };
}

/** `room` (here and below): changes to other entries this one would overlap, from makeRoom, saved in the same undo step. */
const roomOps = (room = []) => room.map(({ entry, patch }) => ({ type: 'merge', coll: 'timeEntries', id: entry.id, data: patch }));
const roomText = (room = []) => (!room.length ? '' : room.length === 1 ? `. ${targetLabel(room[0].entry)} adjusted` : `. ${room.length} other times adjusted`);

/**
 * Start the clock on a job (and phase, and task) or an activity (and which app, say). `at` is an earlier
 * ISO time when the work began before the clock did; a clock already running then stops at that time.
 */
export function start({ jobId = null, phase = null, taskId = null, overhead = null, partId = null, note = '', aboutJobId = null, deliveryId = null, at = nowIso() }, room = []) {
  const ops = roomOps(room);
  const r = store.running();
  if (r) ops.push(stopOp(r, at));
  ops.push({ type: 'create', coll: 'timeEntries', data: {
    jobId, phase: jobId ? phase : null, taskId, overhead: jobId ? null : (overhead || usualActivity()), partId: jobId ? null : partId, aboutJobId: jobId ? null : aboutJobId,
    date: localDate(new Date(at)), start: at, end: null, minutes: null, note, approved: false, source: 'clock', ...(deliveryId ? { deliveryId } : {}),
  } });
  const label = targetLabel({ jobId, overhead: overhead || usualActivity(), partId });
  store.batch(ops, `${r ? `Switched to ${label}` : `Clock started: ${label}`}${roomText(room)}`);
}

/** Stop the clock. `patch` is changes made to it in the same step, such as an earlier start. */
export function stop(patch = {}, room = []) {
  const r = store.running();
  if (!r) return;
  const t = { ...r, ...patch };
  store.batch([stopOp(r, nowIso(), patch), ...roomOps(room)], `Clock stopped: ${targetLabel(t)}, ${Math.round(entryMinutes(t))} min${roomText(room)}`);
}

/** Change what the running clock is on (when you forgot to switch) or when it started (when you forgot to start it). */
export function retarget(id, patch, room = []) {
  const label = patch.start ? `Clock now started at ${new Date(patch.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Clock changed';
  store.batch([{ type: 'merge', coll: 'timeEntries', id, data: patch }, ...roomOps(room)], label + roomText(room));
}

/** Add an entry by hand. */
export function addEntry(data, room = []) {
  return store.batch([{ type: 'create', coll: 'timeEntries', data: { approved: false, source: 'manual', ...data } }, ...roomOps(room)], `Time added: ${targetLabel(data)}${roomText(room)}`)[0];
}
export function saveEntry(id, data, room = []) {
  store.batch([{ type: 'merge', coll: 'timeEntries', id, data }, ...roomOps(room)], `Time changed: ${targetLabel({ ...store.timeEntry(id), ...data })}${roomText(room)}`);
}
export function deleteEntry(id) {
  const t = store.timeEntry(id);
  store.remove('timeEntries', id, `Deleted ${targetLabel(t)} time`);
}
export function duplicateEntry(id) {
  const { id: _x, createdAt, updatedAt, ...t } = store.timeEntry(id);
  if (isRunning(t)) return null;
  return store.create('timeEntries', { ...t, approved: false, source: 'manual' }, `Duplicated ${targetLabel(t)} time`);
}
/** Split at an ISO time; the second half keeps everything but is a new entry. */
export function split(id, atIso) {
  const t = store.timeEntry(id);
  const parts = t && splitEntry(t, atIso);
  if (!parts) return false;
  store.batch([
    { type: 'merge', coll: 'timeEntries', id, data: { end: parts[0].end, minutes: parts[0].minutes } },
    { type: 'create', coll: 'timeEntries', data: { ...parts[1], approved: false } },
  ], `Split ${targetLabel(t)} time`);
  return true;
}

/** Approve a day (replaces "Approve TSheets"). */
export function approveDay(date) {
  const ops = store.entriesOn(date).filter((t) => !t.approved && !isRunning(t)).map((t) => ({ type: 'merge', coll: 'timeEntries', id: t.id, data: { approved: true } }));
  if (ops.length) store.batch(ops, `Approved ${new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' })}`);
}
