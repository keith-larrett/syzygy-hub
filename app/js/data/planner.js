// Task and time-block actions (Phase 4). Every change goes through the store with an undo label,
// so the 6-second toast and Ctrl-Z put it back. Moves that push later items, and copies that touch a
// task and its block, are one batch, so they undo as one step.
import * as store from './store.js';
import * as clock from './clock.js';
import { newId } from '../lib/ids.js';
import { localDate, addDays } from '../lib/time.js';
import {
  blockSpan, isoAt, nextWorkDay, placeSlot, clockLabel, firstFreeSlot, hhmm, nextRepeat, pushLater, clockLabelAmPm, scheduleSteps, DAY,
} from '../lib/plan.js';

const s = () => store.settings();
export const dayStartMin = () => hhmm(s().workingDay?.start) ?? 7 * 60;
export const dayEndMin = () => hhmm(s().workingDay?.end) ?? 17 * 60;
const dayWord = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
const strip = ({ id, createdAt, updatedAt, ...rest }) => rest;
const GOOGLE_FIELDS = ['gId', 'gCal', 'gEtag', 'gSyncedAt', 'gRecurring', 'source', 'readOnly', 'deleted'];
const fresh = (b) => { const c = strip(b); for (const k of GOOGLE_FIELDS) delete c[k]; return { ...c, source: 'hub', readOnly: false }; };

// ---------- Names ----------
export function jobName(jobId, { short = false } = {}) {
  const j = store.job(jobId);
  if (!j) return 'Deleted job';
  const c = store.client(j.clientId);
  const who = c?.name?.split(/\s+/).slice(-1)[0];
  return short || !who ? j.name : `${who} · ${j.name}`;
}
export function project(id) { return s().projects.find((p) => p.id === id) || null; }
export function categoryLabel(id) { return s().categories.find((c) => c.id === id)?.label || id || 'Job work'; }
export function phaseName(jobId, n) { return store.job(jobId)?.phases?.find((p) => p.n === n)?.name || ''; }
/** Where a task or block belongs, for labels: "Araujo · Mudroom", "CNC", "Inbox". */
export function ownerLabel(x) {
  if (x.jobId) return jobName(x.jobId);
  if (x.projectId) return project(x.projectId)?.name || 'Project';
  return 'Inbox';
}
/** Category a new block gets from what it's for. */
export function catFor({ jobId, projectId }) {
  if (jobId) return 'job';
  return project(projectId)?.cat || 'admin';
}
/** Jobs that take tasks: open jobs first (most recent), then nothing closed. */
export function openJobs() {
  const order = { 'in-progress': 0, finishing: 1, installing: 2, quoted: 3, lead: 4, 'on-hold': 5 };
  return store.jobs().filter((j) => j.status !== 'closed')
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (b.startDate || '').localeCompare(a.startDate || ''));
}
/** Words quick add matches against "#mudroom", "#araujo", "#cnc". */
export function quickAddTargets() {
  const words = (t) => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  return [
    ...openJobs().map((j) => ({ kind: 'job', id: j.id, words: [...words(j.name), ...words(store.client(j.clientId)?.name)] })),
    ...s().projects.map((p) => ({ kind: 'project', id: p.id, words: [...words(p.name), p.id] })),
  ];
}

// ---------- Tasks ----------
export function createTask(data, label) {
  const t = { title: '', jobId: null, projectId: null, phase: null, estMinutes: null, due: null, priority: 4, repeat: '', notes: '', checklist: [], blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: Date.now(), source: 'hub', ...data };
  const blk = t.blockId && store.block(t.blockId);
  if (blk && !blk.allDay && t.slot === undefined) {
    t.slot = placeSlot(blockSpan(blk), store.tasksInBlock(blk.id), { len: t.estMinutes || 60, step: s().snapMinutes || 15 });
    t.order = store.tasksInBlock(blk.id).length;
  }
  const [id] = store.batch([{ type: 'create', coll: 'tasks', data: t }, ...touch(blk && blk.id)], label || `Task added: ${t.title}`);
  return id;
}
export function updateTask(id, patch, label) {
  const t = store.task(id);
  store.update('tasks', id, patch, label || `Changed "${t?.title || 'task'}"`);
}
export function setTaskDone(id, done = true) {
  const t = store.task(id);
  if (!t) return;
  const ops = [{ type: 'merge', coll: 'tasks', id, data: { done, doneAt: done ? new Date().toISOString() : null } }];
  // A repeating task makes its next one when ticked, Todoist style.
  let repeated = false;
  if (done && t.repeat && !(t.nextId && store.task(t.nextId))) {
    const due = nextRepeat(t.due, t.repeat);
    const nextId = newId();
    const next = { ...strip(t), done: false, doneAt: null, due, blockId: null, carriedTo: null, carriedFrom: null, nextId: null, checklist: (t.checklist || []).map((c) => ({ ...c, done: false })) };
    ops.push({ type: 'create', coll: 'tasks', id: nextId, data: next });
    ops[0].data.nextId = nextId;
    repeated = true;
  }
  ops.push(...touch(t.blockId));
  store.batch(ops, done ? `Done: ${t.title}${repeated ? ' (next one added)' : ''}` : `Not done: ${t.title}`);
}
export function deleteTask(id) {
  const t = store.task(id);
  store.remove('tasks', id, `Deleted task: ${t?.title || ''}`);
}
export function duplicateTask(id) {
  const t = store.task(id);
  return store.create('tasks', { ...strip(t), done: false, doneAt: null, blockId: null, carriedTo: null, carriedFrom: null, nextId: null, order: (t.order ?? 0) + 1 }, `Duplicated: ${t.title}`);
}
/**
 * Copy to tomorrow morning (addendum A.4): a copy lands at the start of the next working day; the
 * original stays where it was, marked "Carried over" with the new date. Never a move.
 */
export function copyTaskToTomorrow(id) {
  const t = store.task(id);
  if (!t) return null;
  const from = t.due && t.due >= localDate() ? t.due : localDate();
  return copyTaskTo(id, nextWorkDay(from, s().workDays));
}
/** Copy an unfinished task to a day (Today's "Today" button): same rule, the original stays, carried over. */
export function copyTaskTo(id, date) {
  const t = store.task(id);
  if (!t) return null;
  const ids = store.batch([
    { type: 'create', coll: 'tasks', data: { ...strip(t), done: false, doneAt: null, due: date, blockId: null, carriedTo: null, carriedFrom: id, nextId: null, checklist: (t.checklist || []).filter((c) => !c.done) } },
    { type: 'merge', coll: 'tasks', id, data: { carriedTo: date } },
  ], `Copied "${t.title}" to ${date === localDate() ? 'today' : dayWord(date)}`);
  return ids[0];
}
// Touching the block makes it sync again, so its Google event lists the tasks as they are now.
const touch = (blockId) => (blockId && store.block(blockId) && !store.block(blockId).readOnly ? [{ type: 'merge', coll: 'blocks', id: blockId, data: {} }] : []);

/**
 * Put a task into an existing block. It gets its own time inside the block: where it was dropped
 * (atMin, a minute of the day), or straight after the block's last timed task.
 */
export function addTaskToBlock(taskId, blockId, { atMin = null } = {}) {
  const t = store.task(taskId); const b = store.block(blockId);
  if (!t || !b) return;
  const others = store.tasksInBlock(blockId).filter((x) => x.id !== taskId);
  const slot = b.allDay ? null : placeSlot(blockSpan(b), others, { atMin, len: t.estMinutes || 60, step: s().snapMinutes || 15 });
  store.batch([
    { type: 'merge', coll: 'tasks', id: taskId, data: { blockId, due: b.date, slot, order: others.length, ...(b.jobId && !t.jobId && !t.projectId ? { jobId: b.jobId, phase: b.phase ?? null } : {}) } },
    ...touch(t.blockId !== blockId ? t.blockId : null), ...touch(blockId),
  ], `"${t.title}" added to ${b.title}${slot ? ` at ${clockLabel(blockSpan(b).a + slot.a)}` : ''}`);
}
/** Set a task's time inside its block (minutes of the day). */
export function setTaskSlot(taskId, a, b) {
  const t = store.task(taskId); const blk = t && store.block(t.blockId);
  if (!blk) return;
  const sp = blockSpan(blk);
  const lo = Math.max(sp.a, Math.min(a, sp.b - 5)); const hi = Math.max(lo + 5, Math.min(b, sp.b));
  store.batch([{ type: 'merge', coll: 'tasks', id: taskId, data: { slot: { a: lo - sp.a, b: hi - sp.a }, estMinutes: hi - lo } }, ...touch(blk.id)],
    `"${t.title}" now ${clockLabel(lo)}–${clockLabel(hi)}`);
}
/** Clear a task's time: it stays in the block as a plain checklist item. */
export function clearTaskSlot(taskId) {
  const t = store.task(taskId);
  if (!t) return;
  store.batch([{ type: 'merge', coll: 'tasks', id: taskId, data: { slot: null } }, ...touch(t.blockId)], `"${t.title}" has no set time`);
}
export function unscheduleTask(taskId) {
  const t = store.task(taskId);
  store.batch([{ type: 'merge', coll: 'tasks', id: taskId, data: { blockId: null, slot: null } }, ...touch(t.blockId)], `Unscheduled "${t.title}"`);
}
/** Drop a task on empty time: it becomes a block of its own (spec 7, Move). */
export function scheduleTask(taskId, date, startMin) {
  const t = store.task(taskId);
  if (!t) return null;
  const len = Math.max(15, t.estMinutes || 60);
  const data = blockData({ title: t.title, jobId: t.jobId, phase: t.phase, projectId: t.projectId, date, a: startMin, b: startMin + len });
  const blockId = newId();
  store.batch([
    { type: 'create', coll: 'blocks', id: blockId, data },
    { type: 'merge', coll: 'tasks', id: taskId, data: { blockId, due: date } },
  ], `Scheduled "${t.title}" ${dayWord(date)} ${clockLabelAmPm(startMin)}`);
  return blockId;
}
const starterTask = (title, jobId, phase, order) => ({ title, jobId, projectId: null, phase, estMinutes: null, due: null, priority: 4, repeat: '', notes: '', checklist: [], blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order, source: 'template' });

/** Make the job's real tasks from the ones listed under its phases (skipping any it already has). */
export function addStarterTasks(jobId) {
  const j = store.job(jobId);
  if (!j) return 0;
  const have = new Set(store.tasksForJob(jobId).map((t) => `${t.phase}|${t.title.toLowerCase()}`));
  const ops = [];
  let order = Date.now();
  for (const p of j.phases || []) {
    if (p.on === false) continue;
    for (const step of p.steps || []) {
      if (have.has(`${p.n}|${step.toLowerCase()}`)) continue;
      ops.push({ type: 'create', coll: 'tasks', data: starterTask(step, jobId, p.n, order++) });
    }
  }
  if (ops.length) store.batch(ops, `Added ${ops.length} starter tasks to ${j.name}`);
  return ops.length;
}

/**
 * Save an edited job together with what the edit means for its tasks (lib/phases.js taskChanges),
 * as one undo step.
 */
export function saveJob(id, data, { change, add, remove }, label) {
  let order = Date.now();
  const blockIds = new Set([...change.map((c) => c.task), ...remove].map((t) => t.blockId).filter(Boolean));
  store.batch([
    { type: 'set', coll: 'jobs', id, data },
    ...change.map((c) => ({ type: 'merge', coll: 'tasks', id: c.task.id, data: { title: c.title, phase: c.phase } })),
    ...add.map((a) => ({ type: 'create', coll: 'tasks', data: starterTask(a.title, id, a.phase, order++) })),
    ...remove.map((t) => ({ type: 'delete', coll: 'tasks', id: t.id })),
    ...[...blockIds].flatMap(touch),
  ], label);
}

// ---------- Blocks ----------
export function blockData({ title = '', cat, date, a, b, jobId = null, phase = null, projectId = null, ...rest }) {
  return {
    title, cat: cat || catFor({ jobId, projectId }), date, start: isoAt(date, a), end: isoAt(date, b), allDay: false,
    jobId, phase, projectId, address: rest.address ?? (jobId ? jobAddress(jobId) : ''), notes: '', fixed: false, startClock: false, done: false,
    carriedTo: null, seriesId: null, seriesStep: null, source: 'hub', readOnly: false, deleted: false, ...rest,
  };
}
export function jobAddress(jobId) {
  const j = store.job(jobId);
  return j?.siteAddress || store.client(j?.clientId)?.address || '';
}
export function createBlock(fields, label) {
  const data = blockData(fields);
  return store.create('blocks', data, label || `Block added: ${data.title || categoryLabel(data.cat)}`);
}
export function updateBlock(id, patch, label) {
  const b = store.block(id);
  store.update('blocks', id, patch, label || `Changed ${b?.title || 'block'}`);
}
/** Delete a block. One that reached Google is marked, and the sync deletes the event, then the block. */
export function deleteBlock(id) {
  const b = store.block(id);
  if (!b) return;
  const ops = store.tasksInBlock(id).map((t) => ({ type: 'merge', coll: 'tasks', id: t.id, data: { blockId: null } }));
  ops.unshift(b.gId ? { type: 'merge', coll: 'blocks', id, data: { deleted: true } } : { type: 'delete', coll: 'blocks', id });
  store.batch(ops, `Deleted ${b.title || 'block'}`);
}

/**
 * Move or stretch a block to [a, b] minutes on `date`. With push, later blocks that day shift by
 * the same amount (spec 7). Returns the push result so the caller can warn.
 */
export function moveBlock(id, date, a, b, { push = false } = {}) {
  const blk = store.block(id);
  if (!blk || blk.readOnly) return null;
  const old = blockSpan(blk);
  const ops = [{ type: 'merge', coll: 'blocks', id, data: { date, start: isoAt(date, a), end: isoAt(date, b) } }];
  for (const t of store.tasksInBlock(id)) if (t.due !== date) ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { due: date } });
  let r = null;
  if (push) {
    r = pushPreview(blk, date, a, b);
    for (const c of r.changes) {
      const x = store.block(c.id);
      ops.push({ type: 'merge', coll: 'blocks', id: c.id, data: { start: isoAt(x.date, c.a), end: isoAt(x.date, c.b) } });
    }
  }
  const extra = r?.changes.length ? `, pushed ${r.changes.length} later` : '';
  const resized = date === blk.date && b - a !== old.b - old.a;
  store.batch(ops, resized
    ? `${blk.title || 'Block'} now ${clockLabelAmPm(a)}–${clockLabelAmPm(b)}${extra}`
    : `Moved ${blk.title || 'block'} to ${dayWord(date)} ${clockLabelAmPm(a)}${extra}`);
  return r;
}
/** What push-later would do, for the live preview while dragging. */
export function pushPreview(blk, date, a, b) {
  const old = blockSpan(blk);
  const same = date === blk.date;
  const day = store.blocksOn(date).filter((x) => !x.allDay && x.id !== blk.id).map((x) => ({ id: x.id, ...blockSpan(x), fixed: x.fixed, readOnly: x.readOnly }));
  if (same) return pushLater(day, { id: blk.id, a0: old.a, b0: old.b, a, b }, { dayEnd: dayEndMin() });
  // Dropped on another day: push whatever it lands on out of the way.
  const first = day.filter((x) => x.a >= a && !x.readOnly).sort((x, y) => x.a - y.a)[0];
  return pushLater(day, { id: blk.id, a0: a, b0: first ? Math.min(b, first.a) : b, a, b }, { dayEnd: dayEndMin() });
}
export function duplicateBlock(id, { date, a } = {}) {
  const blk = store.block(id);
  if (!blk) return null;
  const sp = blockSpan(blk);
  const d = date || blk.date;
  const start = a ?? sp.b; // a plain Duplicate lands right after the original
  const data = { ...fresh(blk), date: d, start: isoAt(d, start), end: isoAt(d, start + (sp.b - sp.a)), done: false, carriedTo: null };
  return store.create('blocks', data, `Duplicated ${blk.title || 'block'} to ${dayWord(d)} ${clockLabelAmPm(start)}`);
}
/** Copy to tomorrow morning: a copy at the first free time from the start of the next working day. */
export function copyBlockToTomorrow(id) {
  const blk = store.block(id);
  if (!blk) return null;
  const date = nextWorkDay(blk.date < localDate() ? addDays(localDate(), -1) : blk.date, s().workDays);
  const sp = blockSpan(blk);
  const len = blk.allDay ? 60 : sp.b - sp.a;
  const busy = store.blocksOn(date).filter((x) => !x.allDay && !x.readOnly).map(blockSpan);
  const a = firstFreeSlot(busy, dayStartMin(), len, dayEndMin());
  const newBlock = newId();
  const ops = [
    { type: 'create', coll: 'blocks', id: newBlock, data: { ...fresh(blk), allDay: false, date, start: isoAt(date, a), end: isoAt(date, a + len), done: false, carriedTo: null, seriesId: null, seriesStep: null } },
    { type: 'merge', coll: 'blocks', id, data: { carriedTo: date } },
  ];
  // Unfinished tasks in the block come along as copies; the originals stay, carried over.
  const open = store.tasksInBlock(id).filter((t) => !t.done);
  for (const t of open) {
    ops.push({ type: 'create', coll: 'tasks', data: { ...strip(t), due: date, blockId: newBlock, carriedFrom: t.id, carriedTo: null, nextId: null } });
    ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { carriedTo: date } });
  }
  store.batch(ops, `Copied ${blk.title || 'block'} to ${dayWord(date)} ${clockLabelAmPm(a)}`);
  return newBlock;
}
export function setBlockDone(id, done = true) {
  const blk = store.block(id);
  if (!blk) return;
  const ops = [{ type: 'merge', coll: 'blocks', id, data: { done } }];
  if (done) for (const t of store.tasksInBlock(id)) if (!t.done) ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { done: true, doneAt: new Date().toISOString() } });
  store.batch(ops, done ? `Done: ${blk.title}` : `Not done: ${blk.title}`);
}

/** Start the clock on what a block is for (the big Start button, spec 7 Clock). */
export function clockTargetFor(blk) {
  if (blk.jobId) return { jobId: blk.jobId, phase: blk.phase ?? null };
  const oh = s().overheadCategories;
  const hit = oh.find((c) => c.cat === blk.cat) || oh.find((c) => c.id === 'shallow-work') || oh[0];
  return { overhead: hit?.id || 'shallow-work' };
}
export function startClockFor(id) {
  const blk = store.block(id);
  if (!blk) return;
  clock.start({ ...clockTargetFor(blk), note: blk.title || '' });
}

// ---------- Finishing schedules (addendum C) ----------
/** Lay a finishing template's steps on the calendar as linked blocks with the cure gaps left free. */
export function addFinishingSchedule(jobId, templateId, date, startMin) {
  const tpl = s().finishingTemplates.find((t) => t.id === templateId);
  const j = store.job(jobId);
  if (!tpl || !j) return null;
  const seriesId = `fin-${Date.now().toString(36)}`;
  const steps = scheduleSteps(tpl.steps, date, startMin, { dayStart: dayStartMin(), dayEnd: dayEndMin(), workDays: s().workDays });
  const phase = (j.phases || []).find((p) => /finish/i.test(p.name))?.n ?? 10;
  const ops = steps.map((st, i) => ({ type: 'create', coll: 'blocks', data: blockData({
    title: `${j.name}: ${st.name}`, jobId, phase, date: st.date, a: st.a, b: st.b, seriesId, seriesStep: i, seriesTemplate: tpl.id, notes: `${tpl.name} · step ${i + 1} of ${steps.length}`,
  }) }));
  store.batch(ops, `Finishing schedule added: ${steps.length} steps from ${dayWord(date)} ${clockLabelAmPm(startMin)}`);
  return seriesId;
}
export function seriesBlocks(seriesId) {
  return store.blocks().filter((b) => b.seriesId === seriesId).sort((a, b) => (a.seriesStep ?? 0) - (b.seriesStep ?? 0));
}
/** Push-later inside a finishing schedule moves the rest of the sequence by the same amount, keeping the cure gaps. */
export function moveSeriesFrom(id, date, a, b) {
  const blk = store.block(id);
  const deltaMs = (Date.parse(isoAt(date, b)) - Date.parse(blk.end));
  const ops = [{ type: 'merge', coll: 'blocks', id, data: { date, start: isoAt(date, a), end: isoAt(date, b) } }];
  for (const x of seriesBlocks(blk.seriesId)) {
    if ((x.seriesStep ?? 0) <= (blk.seriesStep ?? 0)) continue;
    const ns = new Date(Date.parse(x.start) + deltaMs); const ne = new Date(Date.parse(x.end) + deltaMs);
    ops.push({ type: 'merge', coll: 'blocks', id: x.id, data: { date: localDate(ns), start: ns.toISOString(), end: ne.toISOString() } });
  }
  store.batch(ops, `Moved ${blk.title} and the ${ops.length - 1} steps after it`);
}
/** Finishes a template expects, for the "pull to job" offer when the schedule is done. */
export function seriesFinishes(seriesId) {
  const b = seriesBlocks(seriesId)[0];
  const tpl = s().finishingTemplates.find((t) => t.id === b?.seriesTemplate);
  return (tpl?.finishes || []).map((f) => ({ ...f, item: store.item(f.itemId) })).filter((f) => f.item);
}

export { DAY };
