// Task and time-block actions (Phase 4). Every change goes through the store with an undo label,
// so the 6-second toast and Ctrl-Z put it back. Moves that push later items, and copies that touch a
// task and its block, are one batch, so they undo as one step.
import * as store from './store.js';
import * as clock from './clock.js';
import { newId } from '../lib/ids.js';
import { localDate, addDays, entryMinutes } from '../lib/time.js';
import { relistTask, toDraft, isUnbilledPhase } from '../lib/phases.js';
import { activityLabel, activityOfBlock, isTracked, isFiledUnder, withoutActivity } from '../lib/activities.js';
import { repeatDates } from '../lib/repeat.js';
import { settle, onTodo, deadline, todoGroups, isResting, placeAt, byRank, priorityOf, listsOf, groupNames, groupLists, placeList } from '../lib/todo.js';
import { clientShort } from '../lib/format.js';
import {
  blockSpan, isoAt, nextWorkDay, placeSlot, clockLabel, firstFreeSlot, hhmm, nextRepeat, pushLater, clockLabelAmPm, scheduleSteps, taskSlot, doneIn, span, DAY,
} from '../lib/plan.js';
import { isDone, statusRank, BOOKED_STATUSES } from '../lib/job-lists.js';

const s = () => store.settings();
export const dayStartMin = () => hhmm(s().workingDay?.start) ?? 7 * 60;
export const dayEndMin = () => hhmm(s().workingDay?.end) ?? 17 * 60;
const dayWord = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
const strip = ({ id, createdAt, updatedAt, ...rest }) => rest;
const GOOGLE_FIELDS = ['gId', 'gCal', 'gEtag', 'gSyncedAt', 'gRecurring', 'source', 'readOnly', 'deleted',
  'repeatId', 'repeat', // a copy of one day of a repeating block is on its own
  'deliveryId', // and so is a copy of the time set aside for a delivery
  'doneTasks']; // nothing is ticked in a copy yet
const fresh = (b) => { const c = strip(b); for (const k of GOOGLE_FIELDS) delete c[k]; return { ...c, source: 'hub', readOnly: false }; };

// ---------- Names ----------
export function jobName(jobId, { short = false } = {}) {
  const j = store.job(jobId);
  if (!j) return 'Deleted job';
  const c = store.client(j.clientId);
  const who = clientShort(c);
  return short || !who ? j.name : `${who} · ${j.name}`;
}
/** The idea lists by group: [{ name, lists }], in the order they're shown. `empty` adds groups without lists. */
export function listGroups({ empty = false } = {}) {
  const all = listsOf(s().projects);
  return groupLists(all, groupNames(s().listGroups, all), { empty });
}
/** The idea lists (settings.projects) in the order they're shown, each with its group and activity. */
export const lists = () => listGroups().flatMap((g) => g.lists);
/** What's written when the lists change. The groups go with them, so one that loses its last list stays. */
const listsData = (list, names = listGroups({ empty: true }).map((g) => g.name)) => ({ projects: list, listGroups: groupNames(names, list) });
export function project(id) { return (id && lists().find((p) => p.id === id)) || null; }
/** The activity a list's time counts for, or null. */
export const listActivity = (id) => store.activity(project(id)?.activityId);
export function categoryLabel(id) { return s().categories.find((c) => c.id === id)?.label || id || 'Job work'; }
export function phaseName(jobId, n) { return store.job(jobId)?.phases?.find((p) => p.n === n)?.name || ''; }
/** What kind of time a block without a job is: its activity, or the category it had before there were activities. */
export const blockKind = (b) => (b.activityId && activityLabel(store.activity(b.activityId), b.partId)) || categoryLabel(b.cat);
/** Where a task or block belongs, for labels: "Araujo · Mudroom", "CNC", "No list". */
export function ownerLabel(x) {
  if (x.jobId) return jobName(x.jobId);
  if (x.projectId) return project(x.projectId)?.name || 'Deleted list';
  return 'No list';
}
/** Category a new block gets from what it's for. */
export function catFor({ jobId, projectId }) {
  if (jobId) return 'job';
  return listActivity(projectId)?.cat || project(projectId)?.cat || 'admin';
}
/** Jobs that take tasks: open jobs first (most recent), then nothing closed. */
export function openJobs() {
  return store.jobs().filter((j) => !isDone(j))
    .sort((a, b) => statusRank(a.status) - statusRank(b.status) || (b.startDate || '').localeCompare(a.startDate || ''));
}
/** Jobs a time block can be for, in the order of their status: Scheduled - Design, Scheduled - Production, In Progress. */
export function blockJobs() {
  return store.jobs().filter((j) => BOOKED_STATUSES.has(j.status)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/**
 * Tasks to pick for a block: what's still to do in one phase of a job, as [{ id, title }]. A task the
 * job only lists so far has no id yet.
 */
export function phaseTasks(jobId, phase) {
  const p = toDraft(store.job(jobId)?.phases, store.tasksForJob(jobId)).find((x) => !x.loose && x.n === phase);
  return (p?.items || []).filter((i) => !i.done && i.title.trim()).map((i) => ({ id: i.task?.id || null, title: i.title }));
}
/**
 * Everything still to do on a job, by phase: [{ n, name, items: [{ id, title }] }]. An activity block can
 * take any of it. On a complete job, tasks that were only ever listed don't count, except Closeout's
 * (the invoice, the website) in its first 90 days.
 */
export function openTasks(jobId) {
  const j = store.job(jobId);
  if (!j || j.status === 'unproductive') return [];
  const recent = j.status !== 'closed' || (j.endDate || '') >= addDays(localDate(), -90);
  const last = (j.phases || []).at(-1)?.n;
  const counts = (p, i) => i.task || j.status !== 'closed' || (recent && p.n === last && isUnbilledPhase(p.name));
  return toDraft(j.phases, store.tasksForJob(jobId)).filter((p) => p.on !== false)
    .map((p) => ({ n: p.n, name: p.name, items: p.items.filter((i) => !i.done && i.title.trim() && counts(p, i)).map((i) => ({ id: i.task?.id || null, title: i.title })) }))
    .filter((p) => p.items.length);
}
/** Jobs with something still to do, whatever their status, most active first. */
export function jobsWithTasks() {
  return store.jobs().filter((j) => openTasks(j.id).length)
    .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name, undefined, { numeric: true }));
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
const newTask = (data) => {
  const t = { title: '', jobId: null, projectId: null, phase: null, estMinutes: null, due: null, priority: 4, repeat: '', notes: '', checklist: [], blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: Date.now(), source: 'hub', ...data };
  if (!t.jobId) t.todo ??= true;
  return t;
};
/** Add several tasks as one undo step, in the order given. */
export function createTasks(list, label) {
  const order = Date.now();
  return store.batch(list.map((data, i) => ({ type: 'create', coll: 'tasks', data: newTask({ order: order + i, ...data }) })), label);
}
export function createTask(data, label) {
  const t = newTask(data);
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
  const ops = [{ type: 'merge', coll: 'tasks', id, data: t ? settle(t, patch) : patch }];
  if (t && ('title' in patch || 'phase' in patch || 'jobId' in patch)) {
    const to = { ...t, ...patch };
    ops.push(...relistOps(t, to.jobId === t.jobId && to.phase != null ? to : null));
  }
  store.batch(ops, label || `Changed "${t?.title || 'task'}"`);
}
/** The job lists its tasks too; keep that in step when one is renamed, moved or deleted here. */
function relistOps(t, to) {
  const j = t.jobId && store.job(t.jobId);
  if (!j || t.phase == null || t.carriedTo) return [];
  const twin = store.tasksForJob(j.id).some((x) => x.id !== t.id && !x.carriedTo && x.phase === t.phase && x.title.trim().toLowerCase() === t.title.trim().toLowerCase());
  const phases = twin ? null : relistTask(j.phases, t, to);
  return phases ? [{ type: 'merge', coll: 'jobs', id: j.id, data: { phases } }] : [];
}
/** Ops that tick or untick a task. A repeating one makes its next when ticked, Todoist style. */
function doneOps(t, done) {
  const { id } = t;
  const ops = [{ type: 'merge', coll: 'tasks', id, data: { done, doneAt: done ? new Date().toISOString() : null } }];
  if (done && t.repeat && !(t.nextId && store.task(t.nextId))) {
    // Ticked late: the next one is after today, not another late one.
    let due = nextRepeat(t.due, t.repeat);
    while (due && due <= localDate()) due = nextRepeat(due, t.repeat);
    const nextId = newId();
    const next = { ...strip(t), done: false, doneAt: null, due, blockId: null, slot: null, carriedTo: null, carriedFrom: null, nextId: null, checklist: (t.checklist || []).map((c) => ({ ...c, done: false })) };
    ops.push({ type: 'create', coll: 'tasks', id: nextId, data: next });
    ops[0].data.nextId = nextId;
  }
  // Not done after all. If every one of its blocks was ticked, none is now; otherwise those that were keep their tick.
  const list = done ? [] : sittings({ ...t, done: false });
  if (list.every((x) => x.done)) ops.push(...list.flatMap((x) => untickOps(x.block, id)));
  return [...ops, ...touch(t.blockId), ...store.blocksAlso(id).filter((b) => b.id !== t.blockId).flatMap((b) => touch(b.id))];
}
export function setTaskDone(id, done = true) {
  const t = store.task(id);
  if (!t) return;
  const ops = doneOps(t, done);
  store.batch(ops, done ? `Done: ${t.title}${ops.some((o) => o.type === 'create') ? ' (next one added)' : ''}` : `Not done: ${t.title}`);
}
/** Every task a block is for: the one it was made for, and those put in it. */
const idsIn = (b) => [...new Set([b.taskId, ...store.tasksInBlock(b.id).map((t) => t.id)].filter(Boolean))];
/** The tasks ticked off in a block (see doneIn in lib/plan.js). */
const tickedIn = (b) => b.doneTasks || (b.done ? idsIn(b) : []);
/** What a task leaving a block changes in its ticks, so it isn't ticked already if it comes back. */
const withoutTick = (b, taskId) => (tickedIn(b).includes(taskId) ? { doneTasks: tickedIn(b).filter((x) => x !== taskId) } : {});
const tickOps = (b, taskId) => (tickedIn(b).includes(taskId) ? [] : [{ type: 'merge', coll: 'blocks', id: b.id, data: { doneTasks: [...tickedIn(b), taskId] } }]);
/** A block with something in it that isn't done can't stay marked done itself. */
const untickOps = (b, taskId) => (b.done || tickedIn(b).includes(taskId) ? [{ type: 'merge', coll: 'blocks', id: b.id, data: { ...withoutTick(b, taskId), ...(b.done ? { done: false } : {}) } }] : []);
/**
 * Tick or untick a task in one of its blocks. The task itself is done once it's ticked in all of them.
 * Unticking one block of a task that's done opens the task again; its other blocks stay ticked.
 */
export function setDoneIn(id, blockId, done = true) {
  const t = store.task(id); const b = store.block(blockId);
  if (!t) return;
  const others = sittings({ ...t, done: false }).filter((x) => x.block.id !== blockId);
  if (!b || !others.length) { setTaskDone(id, done); return; }
  const left = others.filter((x) => !x.done).length;
  if (done) {
    store.batch([...tickOps(b, id), ...(left ? [] : doneOps(t, true))],
      left ? `Done in this block: ${t.title} (${left} more ${left === 1 ? 'block' : 'blocks'} to go)` : `Done, all ${others.length + 1} blocks: ${t.title}`);
    return;
  }
  const ops = t.done ? [{ type: 'merge', coll: 'tasks', id, data: { done: false, doneAt: null } }, ...others.flatMap((x) => tickOps(x.block, id))] : [];
  store.batch([...ops, ...untickOps(b, id), ...touch(blockId)], `Not done in this block: ${t.title}`);
}
export function deleteTask(id) {
  const t = store.task(id);
  if (!t) return;
  store.batch([{ type: 'delete', coll: 'tasks', id }, ...relistOps(t, null), ...touch(t.blockId)], `Deleted task: ${t.title}`);
}
export function duplicateTask(id) {
  const t = store.task(id);
  return store.create('tasks', { ...strip(t), done: false, doneAt: null, blockId: null, carriedTo: null, carriedFrom: null, nextId: null, order: (t.order ?? 0) + 1 }, `Duplicated: ${t.title}`);
}
/**
 * Copy to tomorrow morning (addendum A.4): a copy lands at the start of the next working day; the
 * original stays where it was, marked "Carried over" with the new date. Never a move.
 * A task without a job has no day of its own to copy: it goes on tomorrow morning's calendar, and any
 * time it already had stays.
 */
export function copyTaskToTomorrow(id) {
  const t = store.task(id);
  if (!t) return null;
  if (!t.jobId) {
    const date = nextWorkDay(localDate(), s().workDays);
    const len = nextLength(t);
    const busy = store.blocksOn(date).filter((x) => !x.allDay && !x.readOnly).map(blockSpan);
    return addSitting(t, date, firstFreeSlot(busy, dayStartMin(), len, dayEndMin()), len);
  }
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
/** What being put on a day changes on a task. A job's task is due that day; any other is on To-Do and keeps its deadline. */
const planned = (t, date) => (t.jobId ? { due: date } : settle(t, { todo: true }));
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
    { type: 'merge', coll: 'tasks', id: taskId, data: { blockId, slot, order: others.length, ...planned(t, b.date) } },
    ...(t.blockId !== blockId ? [...touch(t.blockId), ...dropTick(t.blockId, taskId), ...dropTick(blockId, taskId)] : []), ...touch(blockId),
  ], `"${t.title}" added to ${b.title}${slot ? ` at ${clockLabel(blockSpan(b).a + slot.a)}` : ''}`);
}
/** Set a task's time inside a block (minutes of the day): its first one, unless `blockId` says another. */
export function setTaskSlot(taskId, a, b, blockId = null) {
  const t = store.task(taskId); const blk = t && store.block(blockId || t.blockId);
  if (!blk) return;
  const sp = blockSpan(blk);
  const lo = Math.max(sp.a, Math.min(a, sp.b - 5)); const hi = Math.max(lo + 5, Math.min(b, sp.b));
  const slot = { a: lo - sp.a, b: hi - sp.a };
  // With several sittings, one of them doesn't say how long the whole task takes.
  const est = sittings(t).length > 1 ? {} : { estMinutes: hi - lo };
  store.batch(blk.id === t.blockId ? [{ type: 'merge', coll: 'tasks', id: taskId, data: { slot, ...est } }, ...touch(blk.id)]
    : [{ type: 'merge', coll: 'blocks', id: blk.id, data: { also: (blk.also || []).map((x) => (x.taskId === taskId ? { ...x, slot } : x)) } }],
    `"${t.title}" now ${clockLabel(lo)}–${clockLabel(hi)}`);
}
/** Clear a task's time: it stays in the block as a plain checklist item. */
export function clearTaskSlot(taskId) {
  const t = store.task(taskId);
  if (!t) return;
  store.batch([{ type: 'merge', coll: 'tasks', id: taskId, data: { slot: null } }, ...touch(t.blockId)], `"${t.title}" has no set time`);
}
export function unscheduleTask(taskId, blockId = null) {
  const t = store.task(taskId);
  const from = blockId || t.blockId;
  store.batch([...(from === t.blockId ? [...leaveFirstOps(t), ...touch(from)] : [{ type: 'merge', coll: 'blocks', id: from, data: { also: alsoWithout(store.block(from), taskId) } }]), ...dropTick(from, taskId)], `Unscheduled "${t.title}"`);
}
/** Ops that forget a tick when a task goes out of a block, or into it afresh. */
function dropTick(blockId, taskId) {
  const b = blockId && store.block(blockId);
  const data = b ? withoutTick(b, taskId) : {};
  return data.doneTasks ? [{ type: 'merge', coll: 'blocks', id: blockId, data }] : [];
}
const alsoWithout = (b, taskId) => (b?.also || []).filter((x) => x.taskId !== taskId);
/** Ops that take a task out of its first block. Another of its sittings, if it has any, becomes the first. */
function leaveFirstOps(t, gone = new Set([t.blockId])) {
  const keep = t.jobId ? {} : settle(t);
  const own = store.blocksForTask(t.id).find((b) => !gone.has(b.id));
  if (own) return [{ type: 'merge', coll: 'tasks', id: t.id, data: { ...keep, blockId: own.id, slot: null } }];
  const b = store.blocksAlso(t.id).find((x) => !gone.has(x.id));
  if (!b) return [{ type: 'merge', coll: 'tasks', id: t.id, data: { ...keep, blockId: null, slot: null } }];
  return [
    { type: 'merge', coll: 'tasks', id: t.id, data: { ...keep, blockId: b.id, slot: b.also.find((x) => x.taskId === t.id).slot || null } },
    { type: 'merge', coll: 'blocks', id: b.id, data: { also: alsoWithout(b, t.id) } },
  ];
}

// ---------- Sittings and time worked ----------
// A task can be planned in several sittings. The first is task.blockId (a block of its own, or a place
// in a shared one); the others are blocks made for it (block.taskId), or places in shared ones
// (block.also). Time worked is a different thing: the clocked time entries with this task on them.

/** Every sitting planned for a task, in order: [{ block, date, a, b, minutes, own, done }]. own: the block is only for this task. done: it's ticked there. */
export function sittings(t) {
  const first = t.blockId && store.block(t.blockId);
  const blocks = [...(first ? [first] : []), ...new Set([...store.blocksForTask(t.id), ...store.blocksAlso(t.id)].filter((b) => b.id !== first?.id))];
  return blocks.map((block) => {
    const sp = blockSpan(block);
    const own = block.taskId === t.id;
    const at = block.id === first?.id ? t : (block.also || []).find((x) => x.taskId === t.id);
    const slot = !own && !block.allDay ? taskSlot(at, sp) : null;
    const alone = own || store.tasksInBlock(block.id).length < 2;
    const { a, b } = slot || sp;
    return { block, date: block.date, a, b, own, done: doneIn(t, block), minutes: block.allDay ? 0 : slot || alone ? b - a : Math.min(t.estMinutes || 0, b - a) };
  }).sort((x, y) => x.date.localeCompare(y.date) || x.a - y.a);
}
/** The task and any earlier ones it was carried over from: time worked on those is still this task's. */
function withCarried(t) {
  const out = [t];
  for (let p = t.carriedFrom && store.task(t.carriedFrom); p && !out.includes(p); p = p.carriedFrom && store.task(p.carriedFrom)) out.push(p);
  return out;
}
export const workedEntries = (t) => withCarried(t).flatMap((x) => store.entriesForTask(x.id)).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.start || '').localeCompare(b.start || ''));
export const workedMinutes = (t) => workedEntries(t).reduce((n, e) => n + entryMinutes(e), 0);
/** A task's time in a few words: "7h 30m worked", or what's planned while nothing is clocked. '' for neither. */
export function taskTimeText(t) {
  const worked = workedMinutes(t);
  const list = sittings(t);
  const planned = list.reduce((n, x) => n + x.minutes, 0);
  const out = worked ? [`${span(worked)} worked`] : [];
  if (t.done) return out[0] || (planned ? `${span(planned)} planned` : '');
  const now = localDate();
  const ticked = list.filter((x) => x.done).length;
  const next = list.find((x) => x.date >= now && !x.done) || (worked ? null : list.at(-1));
  if (next) out.push(`${new Date(`${next.date}T12:00:00`).toLocaleDateString('en-US', next.date > addDays(now, 6) || next.date < now ? { month: 'short', day: 'numeric' } : { weekday: 'short' })} ${next.block.allDay ? '' : clockLabelAmPm(next.a)}`.trim() + (list.length > 1 && !ticked ? `, ${list.length} times` : ''));
  if (ticked) out.push(`${ticked} of ${list.length} blocks done`);
  return out.join(' · ');
}
/** How long the next sitting should be: what's left of the estimate, or an hour. */
export function nextLength(t) {
  const left = (t.estMinutes || 0) - sittings(t).reduce((n, x) => n + x.minutes, 0);
  if (left >= 15) return left;
  return (!t.jobId && t.estMinutes) || 60; // one back on To-Do unfinished needs its time again
}
/**
 * Plan another sitting for a task. `t` can be a draft without an id (a task that's only listed on the
 * job so far); it becomes a real one in the same step. `extra`: more fields for its block. Returns the task's id.
 */
export function addSitting(t, date, a, minutes, { extra = {}, label = null } = {}) {
  const id = t.id || newId();
  const ops = [];
  const blockId = newId();
  if (!t.id) ops.push({ type: 'create', coll: 'tasks', id, data: { ...listedTask(t.title, t.jobId, t.phase ?? null, Date.now()), blockId, due: t.jobId ? date : null } });
  else if (!(t.blockId && store.block(t.blockId))) ops.push({ type: 'merge', coll: 'tasks', id, data: { blockId, slot: null, ...planned(t, date) } });
  else if (!t.jobId) ops.push({ type: 'merge', coll: 'tasks', id, data: planned(t, date) });
  ops.unshift({ type: 'create', coll: 'blocks', id: blockId, data: blockData({ title: t.title, jobId: t.jobId, phase: t.phase, ...ownerOf(t), date, a, b: Math.min(DAY, a + minutes), taskId: id, ...extra }) });
  store.batch(ops, label || `Scheduled "${t.title}" ${dayWord(date)} ${clockLabelAmPm(a)}`);
  return id;
}
/** Take one sitting off: its own block goes; from a shared block, only the task comes out. */
export function removeSitting(t, x) {
  if (x.own) deleteBlock(x.block.id); else unscheduleTask(t.id, x.block.id);
}
/** The list a task's own block belongs to, and the activity its time counts for. */
function ownerOf(t) {
  if (t.jobId) return { projectId: null };
  const a = listActivity(t.projectId);
  return { projectId: t.projectId || null, activityId: a?.id || null, partId: a ? project(t.projectId).partId : null };
}
/** Drop a task on empty time: it becomes a block of its own (spec 7, Move). */
export function scheduleTask(taskId, date, startMin) {
  const t = store.task(taskId);
  if (!t) return null;
  const len = Math.max(15, t.estMinutes || 60);
  const data = blockData({ title: t.title, jobId: t.jobId, phase: t.phase, ...ownerOf(t), date, a: startMin, b: startMin + len, taskId });
  const blockId = newId();
  store.batch([
    { type: 'create', coll: 'blocks', id: blockId, data },
    { type: 'merge', coll: 'tasks', id: taskId, data: { blockId, slot: null, ...planned(t, date) } },
  ], `Scheduled "${t.title}" ${dayWord(date)} ${clockLabelAmPm(startMin)}`);
  return blockId;
}
const listedTask = (title, jobId, phase, order, done = false) => ({ title, jobId, projectId: null, phase, estMinutes: null, due: null, priority: 4, repeat: '', notes: '', checklist: [], blockId: null, done, doneAt: done ? new Date().toISOString() : null, carriedTo: null, carriedFrom: null, order, source: 'template', ...(jobId ? {} : { todo: true }) });
/** Ops that turn listed tasks into real ones. Each item is told its new task, so it can be scheduled at once. */
function addTaskOps(jobId, add) {
  let order = Date.now();
  return add.map((x) => {
    const id = newId();
    if (x.item) x.item.task = { id, title: x.title, phase: x.phase, done: x.done };
    return { type: 'create', coll: 'tasks', id, data: listedTask(x.title, jobId, x.phase, order++, x.done) };
  });
}

export function makeListedTask(t) {
  const [op] = addTaskOps(t.jobId, [{ title: t.title, phase: t.phase ?? null, done: false }]);
  store.batch([op], `On your Tasks list: ${t.title}`);
  return op.id;
}

/** A new job, with its tasks when it's already going ahead. Returns its id. */
export function createJob(data, add, label) {
  const id = newId();
  store.batch([{ type: 'create', coll: 'jobs', id, data }, ...addTaskOps(id, add)], label);
  return id;
}

/**
 * Save the job page as one undo step: the job's changed fields, what that means for its tasks
 * (lib/phases.js taskChanges), and any other docs edited on the page (`ops`).
 */
export function saveJob(id, patch, { change = [], add = [], remove = [] }, ops, label) {
  const today = localDate();
  const all = [{ type: 'merge', coll: 'jobs', id, data: patch }, ...ops, ...addTaskOps(id, add)];
  for (const { id: tid, data } of change) {
    const t = store.task(tid);
    if (!t) continue; // deleted somewhere else meanwhile
    const { done, ...rest } = data;
    if (Object.keys(rest).length) all.push({ type: 'merge', coll: 'tasks', id: tid, data: rest }, ...touch(t.blockId));
    if (done !== undefined && done !== !!t.done) all.push(...doneOps({ ...t, ...rest }, done));
  }
  for (const { id: tid } of remove) {
    const t = store.task(tid);
    if (!t) continue;
    all.push({ type: 'delete', coll: 'tasks', id: tid }, ...touch(t.blockId));
    // Blocks still to come that were only for this task go with it; past ones stay as history.
    for (const b of store.blocksForTask(tid)) if (b.date >= today) all.push(deleteBlockOp(b));
  }
  // A block both touched and deleted: the delete has to win.
  const gone = new Set(all.filter((o) => o.coll === 'blocks' && (o.type === 'delete' || o.data.deleted)).map((o) => o.id));
  store.batch(all.filter((o) => !(o.coll === 'blocks' && gone.has(o.id) && o.type === 'merge' && !o.data.deleted)), label);
}

// ---------- To-Do and idea lists (lib/todo.js) ----------
/** Every open task on To-Do that has no time still to come on the calendar. One that wasn't finished in its time is back. */
export function waitingTodos(now = Date.now()) {
  const ids = new Set(lists().map((l) => l.id));
  return store.tasks().filter((t) => !t.done && !t.carriedTo && !t.jobId && (onTodo(t) || !ids.has(t.projectId)) && !upcoming(t, now));
}
/** The next (or current) time a task has on the calendar, or null. */
export function upcoming(t, now = Date.now()) {
  return sittings(t).find((x) => !x.done && Date.parse(isoAt(x.date, x.b)) > now) || null;
}
/** To-Do by priority, and how many repeating tasks are waiting for their date. */
export function todoList() {
  const all = waitingTodos();
  return { groups: todoGroups(all), resting: all.filter((t) => isResting(t)).length, count: all.filter((t) => !isResting(t)).length };
}
/** A list's open tasks, in the order set by hand. */
export const listTasks = (listId) => store.tasks().filter((t) => t.projectId === listId && !t.jobId && !t.done && !t.carriedTo).sort(byRank);

export function setPriority(id, priority) {
  if (priorityOf(store.task(id)) !== priority) updateTask(id, { priority }, `Priority ${priority}: ${store.task(id).title}`);
}
/** Move a task to To-Do, or back to its list as an idea. */
export function setTodo(id, on) {
  const t = store.task(id);
  updateTask(id, { todo: on }, on ? `On To-Do: ${t.title}` : `Back in ${ownerLabel(t)}: ${t.title}`);
}
/** Drop a task among others: `list` is the tasks shown there, in order, and `at` a position in it. `patch`: what the place changes. */
export function placeTask(id, list, at, patch = {}) {
  const t = store.task(id);
  if (!t) return;
  const was = list.findIndex((x) => x.id === id);
  if (was >= 0 && (at === was || at === was + 1) && Object.entries(patch).every(([k, v]) => t[k] === v)) return;
  const others = list.filter((x) => x.id !== id);
  const ranks = placeAt(others, id, was >= 0 && was < at ? at - 1 : at);
  if (!ranks.some((r) => r.id === id)) return;
  store.batch(ranks.map((r) => ({ type: 'merge', coll: 'tasks', id: r.id, data: r.id === id ? settle(t, { ...patch, rank: r.rank }) : { rank: r.rank } })),
    patch.priority && patch.priority !== priorityOf(t) ? `Priority ${patch.priority}: ${t.title}` : patch.projectId && patch.projectId !== t.projectId ? `Moved to ${ownerLabel(patch)}: ${t.title}` : `Moved "${t.title}"`);
}

/** Save the lists, and the groups' names in order. Everything they start with is written out. */
export const saveLists = (list, label, names) => store.saveSettings(listsData(list, names), label);
/** Move a list into a group, before another list or last. */
export function moveList(id, group, before = null) {
  const now = lists();
  const next = placeList(now, id, group, before);
  const flat = (l) => groupLists(l).flatMap((g) => g.lists.map((x) => `${g.name}/${x.id}`)).join();
  if (flat(next) === flat(now)) return;
  const l = project(id);
  saveLists(next, l.group === group ? `Moved ${l.name}` : `Moved ${l.name} to ${group}`);
}
const names = () => listGroups({ empty: true }).map((g) => g.name);
export const addGroup = (name) => saveLists(lists(), `Group added: ${name}`, [...names(), name]);
export const renameGroup = (from, to) => saveLists(lists().map((l) => (l.group === from ? { ...l, group: to } : l)), `Renamed ${from} to ${to}`, names().map((n) => (n === from ? to : n)));
/** Move a group, with its lists, before another group or last. */
export function moveGroup(name, before = null) {
  const now = names();
  if (name === before) return;
  const next = now.filter((n) => n !== name);
  next.splice(before ? next.indexOf(before) : next.length, 0, name);
  if (next.join('\n') !== now.join('\n')) saveLists(lists(), `Moved ${name}`, next);
}
/** Delete a group. Its lists, if any, go to another one. */
export const deleteGroup = (name, to) => saveLists(lists().map((l) => (l.group === name ? { ...l, group: to } : l)), `Deleted group ${name}`, names().filter((n) => n !== name));
/** Delete a list. Its open tasks move to another list, to To-Do ('todo'), or go with it ('delete'). */
export function deleteList(id, to) {
  const name = project(id)?.name;
  const mine = listTasks(id);
  const ops = mine.map((t) => (to === 'delete' ? { type: 'delete', coll: 'tasks', id: t.id }
    : { type: 'merge', coll: 'tasks', id: t.id, data: settle(t, to === 'todo' ? { projectId: null } : { projectId: to }) }));
  if (to === 'delete') for (const t of mine) ops.push(...touch(t.blockId));
  store.batch([{ type: 'merge', coll: 'settings', id: 'main', data: listsData(lists().filter((l) => l.id !== id)) }, ...ops], `Deleted ${name}`);
}
/** Turn a list into a job: its open tasks become the job's, in one phase, and the list goes. Returns the job's id. */
export function listToJob(listId, { name, clientId, status, jobType }) {
  const mine = listTasks(listId);
  const id = newId();
  const phases = [{ n: 1, name: 'Tasks', on: true, optional: false, billable: true, estMinutes: 0, steps: mine.map((t) => t.title) }];
  store.batch([
    { type: 'create', coll: 'jobs', id, data: { name, clientId, status, ...(jobType ? { jobType } : {}), quoteCents: null, materialsEstimateCents: null, estMinutes: 0, notes: '', address: '', phaseHours: true, phases } },
    ...mine.map((t) => ({ type: 'merge', coll: 'tasks', id: t.id, data: settle(t, { jobId: id, projectId: null, phase: 1 }) })),
    // Time already planned for these tasks is the job's from now on.
    ...mine.flatMap((t) => store.blocksForTask(t.id)).filter((b) => !b.readOnly && b.date >= localDate())
      .map((b) => ({ type: 'merge', coll: 'blocks', id: b.id, data: { jobId: id, phase: 1, projectId: null, activityId: null, partId: null, cat: 'job' } })),
    { type: 'merge', coll: 'settings', id: 'main', data: listsData(lists().filter((l) => l.id !== listId)) },
  ], `${name} is now a job`);
  return id;
}
export { deadline, onTodo };

// ---------- Blocks ----------
export function blockData({ title = '', cat, date, a, b, jobId = null, phase = null, projectId = null, ...rest }) {
  return {
    title, cat: cat || catFor({ jobId, projectId }), date, start: isoAt(date, a), end: isoAt(date, b), allDay: false,
    jobId, phase, projectId, address: rest.fixed && jobId ? jobAddress(jobId) : '', notes: '', fixed: false, startClock: false, done: false,
    carriedTo: null, seriesId: null, seriesStep: null, source: 'hub', readOnly: false, deleted: false, ...rest,
  };
}
export function jobAddress(jobId) {
  const j = store.job(jobId);
  return (j?.siteAddress || store.client(j?.clientId)?.address || '').trim().replace(/\s*\n\s*/g, ', ');
}
/** What a block for a job is called when it has no name of its own (the calendar shows its phase under it). */
export const blockTitle = (jobId) => store.job(jobId)?.name || '';
/** Save the list of activities. Blocks named after one that's renamed follow, unless they have their own name. */
export function saveActivities(list, label) {
  const renamed = store.blocks().filter((b) => b.activityId && !b.readOnly).flatMap((b) => {
    const now = activityLabel(list.find((a) => a.id === b.activityId), b.partId);
    return now && now !== b.title && b.title === activityTitle(b.activityId, b.partId) ? [{ type: 'merge', coll: 'blocks', id: b.id, data: { title: now } }] : [];
  });
  store.batch([{ type: 'merge', coll: 'settings', id: 'main', data: { overheadCategories: list, activitiesSet: true } }, ...renamed], label);
}
/** What goes or moves when an activity, or one sub-category of it, is deleted: { entries, minutes, blocks, taskBlocks, lists }. */
export function filedUnder(activityId, partId = null) {
  const name = store.activity(activityId)?.name.trim().toLowerCase();
  const entries = store.timeEntries().filter((t) => !t.jobId && isFiledUnder(t.overhead, t.partId, activityId, partId));
  const blocks = store.blocks().filter((b) => !b.readOnly && (b.activityId ? isFiledUnder(b.activityId, b.partId, activityId, partId)
    // Blocks from before there were activities have only the name.
    : !partId && !b.jobId && (b.title || '').trim().toLowerCase() === name));
  return {
    entries,
    minutes: entries.reduce((n, t) => n + entryMinutes(t), 0),
    blocks: blocks.filter((b) => !b.taskId),
    taskBlocks: blocks.filter((b) => b.taskId && b.activityId), // a task's own time: it only counts toward the activity
    lists: lists().filter((l) => isFiledUnder(l.activityId, l.partId, activityId, partId)),
  };
}
/**
 * Delete an activity, or one sub-category of it, for good, as one undo step. Its time moves to `to`
 * ({ activityId, partId }), which is required if it has any; idea lists that counted there follow.
 * Its blocks come off the calendar, and unfinished tasks in them
 * are back to being planned. A block made for one task stays, and counts where the time went.
 */
export function deleteActivity(activityId, partId, to = null) {
  const a = store.activity(activityId);
  const { entries, blocks, taskBlocks, lists: linked } = filedUnder(activityId, partId);
  if (!a || (entries.length && !to)) return false;
  const data = { overheadCategories: withoutActivity(store.activities(), activityId, partId), activitiesSet: true };
  if (linked.length) {
    const ids = new Set(linked.map((l) => l.id));
    Object.assign(data, listsData(lists().map((l) => (ids.has(l.id) ? { ...l, activityId: to?.activityId || null, partId: to?.partId || null } : l))));
  }
  store.batch([
    { type: 'merge', coll: 'settings', id: 'main', data },
    ...entries.map((t) => ({ type: 'merge', coll: 'timeEntries', id: t.id, data: { overhead: to.activityId, partId: to.partId || null } })),
    ...taskBlocks.map((b) => ({ type: 'merge', coll: 'blocks', id: b.id, data: { activityId: to?.activityId || null, partId: to?.partId || null } })),
    ...deleteOps(blocks),
  ], `Deleted ${activityLabel(a, partId)}`);
  return true;
}
export const activityTitle = (id, partId) => activityLabel(store.activity(id), partId);
/**
 * Save the block form as one undo step: the block and the tasks picked for it.
 *   id: null for a new block. fields: block fields, with date, a and b (minutes).
 *   picks: null when the tasks haven't changed, or every task picked: [{ id, title, slot }], where id is
 *   null for one the job only lists so far. In an activity's block each also has its own jobId and phase.
 *   was: ids of the tasks that were picked before.
 *   repeat: { kind, days, until } makes it a repeating block, or on one that is, moves its last day.
 *   later: also change the days after this one the same way (repeating blocks).
 * A task that's already on the calendar somewhere else keeps that time, and this is another sitting.
 */
export function saveBlock(id, fields, picks, was = [], { repeat = null, later: andLater = false, label = null } = {}) {
  const old = id && store.block(id);
  const blockId = id || newId();
  const { a, b, ...rest } = fields;
  let { date } = fields;
  delete rest.date;
  let pattern = null; let days = [];
  if (repeat && !old?.repeatId) {
    pattern = { kind: repeat.kind, days: repeat.days || [], from: date };
    days = repeatDates(pattern, repeat.until);
    if (!old && days.length) [date] = days; // "Monday to Friday" entered on a Sunday starts on the Monday
    days = days.filter((d) => d > date);
  }
  // An all-day event keeps its days: those are changed in Google.
  const when = old?.allDay ? {} : { date, start: isoAt(date, a), end: isoAt(date, b) };
  const data = id ? { ...rest, ...when } : blockData({ ...rest, date, a, b });
  const later = [];
  if (pattern) Object.assign(data, { repeatId: newId(), repeat: pattern });
  if (picks) {
    const gone = was.filter((x) => !picks.some((p) => p.id === x));
    let also = (old?.also || []).filter((x) => !was.includes(x.taskId));
    picks.forEach((p, i) => {
      const t = p.id && store.task(p.id);
      if (!t) { later.push({ type: 'create', coll: 'tasks', id: newId(), data: { ...listedTask(p.title, p.jobId || rest.jobId, p.jobId ? p.phase ?? null : rest.phase, Date.now() + i), blockId, slot: p.slot, due: p.jobId || rest.jobId ? date : null } }); return; }
      if (t.blockId && t.blockId !== blockId && store.block(t.blockId)) {
        also = [...also, { taskId: t.id, slot: p.slot }];
        if (!t.jobId) later.push({ type: 'merge', coll: 'tasks', id: t.id, data: planned(t, date) });
      }
      else later.push({ type: 'merge', coll: 'tasks', id: t.id, data: { blockId, slot: p.slot, ...planned(t, date) } });
    });
    for (const x of gone) { const t = store.task(x); if (t?.blockId === blockId) later.push(...leaveFirstOps(t)); }
    if (also.length || old?.also?.length) data.also = also;
    if (gone.some((x) => old && tickedIn(old).includes(x))) data.doneTasks = tickedIn(old).filter((x) => !gone.includes(x));
    if (old?.taskId) data.taskId = null; // the picks say what it's for now
  }
  // Tasks that stay put move to the block's new day.
  if (when.date && old && old.date !== date) for (const t of store.tasksInBlock(id)) if (t.jobId && !t.also && !(picks && was.includes(t.id))) later.push({ type: 'merge', coll: 'tasks', id: t.id, data: { due: date } });
  const ops = [id ? { type: 'merge', coll: 'blocks', id, data } : { type: 'create', coll: 'blocks', id: blockId, data }, ...later];
  // The other days of a repeating block. Tasks belong to one day, so they aren't copied.
  const like = { ...(old ? strip(old) : {}), ...data };
  const dayOps = (list) => list.map((d) => ({ type: 'create', coll: 'blocks', id: newId(), data: { ...fresh(like), repeatId: like.repeatId, repeat: like.repeat, also: [], taskId: null, done: false, carriedTo: null, date: d, start: isoAt(d, a), end: isoAt(d, b) } }));
  ops.push(...dayOps(days));
  let count = days.length + 1;
  if (old?.repeatId) {
    const rest1 = repeatBlocks(old.repeatId).filter((x) => x.id !== id);
    if (andLater) {
      const keys = repeatChanges(old, fields);
      for (const x of rest1.filter((y) => y.date > old.date && !y.readOnly)) {
        const patch = likeChange(old, fields, keys, x);
        if (Object.keys(patch).length) { ops.push({ type: 'merge', coll: 'blocks', id: x.id, data: patch }); count++; }
      }
    }
    if (repeat) {
      const end = [old, ...rest1].reduce((m, x) => (x.date > m ? x.date : m), '');
      if (repeat.until > end) ops.push(...dayOps(repeatDates(old.repeat, repeat.until).filter((d) => d > end && d !== date)));
      else {
        const drop = rest1.filter((x) => x.date > repeat.until && x.date > old.date);
        const ids = new Set(drop.map((x) => x.id));
        for (let i = ops.length - 1; i >= 0; i--) if (ids.has(ops[i].id)) ops.splice(i, 1);
        ops.push(...deleteOps(drop));
      }
    }
  }
  const name = data.title || categoryLabel(data.cat);
  const many = count > 1 ? ` on ${count} days` : '';
  store.batch(ops, label || (id ? `Saved ${name}${many}` : `Time block added: ${name}${many}`));
  return blockId;
}

// ---------- Repeating blocks (lib/repeat.js) ----------
/** Every day of a repeating block still on the calendar, in order. */
export const repeatBlocks = (repeatId) => store.blocks().filter((b) => b.repeatId === repeatId).sort((a, b) => a.date.localeCompare(b.date));
const REPEATED = ['title', 'cat', 'jobId', 'phase', 'projectId', 'activityId', 'partId', 'address', 'notes', 'fixed', 'startClock'];
const val = (v) => v || (v === 0 ? 0 : null);
/** What a save changes that could go for the later days too. */
export function repeatChanges(old, fields) {
  const sp = blockSpan(old);
  return [...REPEATED.filter((k) => k in fields && val(fields[k]) !== val(old[k])), ...(sp.a !== fields.a || sp.b !== fields.b ? ['time'] : [])];
}
/** The same change on another day of the repeat. A day that was changed by hand keeps what it has. */
function likeChange(old, fields, keys, x) {
  const patch = {};
  for (const k of keys) {
    if (k === 'time') {
      const o = blockSpan(old); const s0 = blockSpan(x);
      if (o.a === s0.a && o.b === s0.b) Object.assign(patch, { start: isoAt(x.date, fields.a), end: isoAt(x.date, fields.b) });
    } else if (val(x[k]) === val(old[k])) patch[k] = fields[k];
  }
  return patch;
}
/** Delete days of a repeating block: this one and those after it ('later'), or every one ('all'). */
export function deleteRepeat(id, which) {
  const b = store.block(id);
  if (!b) return;
  const list = repeatBlocks(b.repeatId).filter((x) => which === 'all' || x.date >= b.date);
  store.batch(deleteOps(list), `Deleted ${b.title || 'block'} on ${list.length} ${list.length === 1 ? 'day' : 'days'}`);
}
/**
 * Ops that delete blocks and take their tasks off the calendar, or to another sitting that stays. A
 * delivery that loses its unloading time is still expected that day.
 */
export function deleteOps(list, opFor = deleteBlockOp) {
  const gone = new Set(list.map((b) => b.id));
  return [...list.map(opFor), ...list.flatMap((b) => store.tasksInBlock(b.id).filter((t) => !t.also).flatMap((t) => leaveFirstOps(t, gone))),
    ...list.filter((b) => b.deliveryId && store.delivery(b.deliveryId)?.blockId === b.id).map((b) => ({ type: 'merge', coll: 'deliveries', id: b.deliveryId, data: { blockId: null, date: b.date } }))];
}
const deleteBlockOp = (b) => (b.gId ? { type: 'merge', coll: 'blocks', id: b.id, data: { deleted: true } } : { type: 'delete', coll: 'blocks', id: b.id });
/** Delete a block. One that reached Google is marked, and the sync deletes the event, then the block. */
export function deleteBlock(id) {
  const b = store.block(id);
  if (!b) return;
  store.batch(deleteOps([b]), `Deleted ${b.title || 'block'}`);
}
/**
 * Take entries off the hub's calendar only (Settings > Clear calendar entries). Unlike deleteBlock, one
 * that has an event in Google isn't marked for the sync to delete there: the event stays. So with the
 * sync on it would just come back, and the screen asks for the sync to be off.
 */
export function clearBlocks(list) {
  if (!list.length) return;
  store.batch(deleteOps(list, (b) => ({ type: 'delete', coll: 'blocks', id: b.id })),
    `Cleared ${list.length} calendar ${list.length === 1 ? 'entry' : 'entries'}`, { exact: true });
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
  for (const t of store.tasksInBlock(id)) if (t.jobId && !t.also && t.due !== date) ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { due: date } });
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
  // Unfinished tasks in the block come along as copies; the originals stay, carried over. One that's
  // only here for another sitting just gets one more (block.also is copied with the block).
  const open = store.tasksInBlock(id).filter((t) => !doneIn(t, blk) && !t.also);
  if (blk.also?.length) ops[0].data.also = blk.also.filter((x) => !tickedIn(blk).includes(x.taskId));
  for (const t of open) {
    const copyId = newId();
    if (blk.taskId === t.id) ops[0].data.taskId = copyId; // the copied block is for the copied task
    ops.push({ type: 'create', coll: 'tasks', id: copyId, data: { ...strip(t), ...planned(t, date), blockId: newBlock, carriedFrom: t.id, carriedTo: null, nextId: null } });
    ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { carriedTo: date } });
  }
  store.batch(ops, `Copied ${blk.title || 'block'} to ${dayWord(date)} ${clockLabelAmPm(a)}`);
  return newBlock;
}
/**
 * Is a block finished? Marked done itself, or what it's for is ticked: its own task, or every task
 * picked for a job's block. Never because its time has passed. An activity's block can be for more
 * than the tasks in it, so only its own mark counts.
 */
export function blockDone(b) {
  if (b.done) return true;
  const own = b.taskId && store.task(b.taskId);
  const tasks = own ? [own] : b.activityId ? [] : store.tasksInBlock(b.id);
  return tasks.length > 0 && tasks.every((t) => doneIn(t, b));
}
export function setBlockDone(id, done = true) {
  const blk = store.block(id);
  if (!blk) return;
  const ops = [{ type: 'merge', coll: 'blocks', id, data: { done, doneTasks: done ? idsIn(blk) : [] } }];
  // Finishing one sitting doesn't finish a task that has others still to come.
  if (done) for (const t of store.tasksInBlock(id)) if (!t.done && sittings(t).every((x) => x.block.id === id || x.done)) ops.push({ type: 'merge', coll: 'tasks', id: t.id, data: { done: true, doneAt: new Date().toISOString() } });
  // Unloaded means it came.
  const d = blk.deliveryId && store.delivery(blk.deliveryId);
  if (d && !!d.done !== done) ops.push({ type: 'merge', coll: 'deliveries', id: d.id, data: { done, deliveredOn: done ? localDate() : null } });
  store.batch(ops, done ? `Done: ${blk.title}` : `Not done: ${blk.title}`);
}

/**
 * What the clock runs on for a block (the big Start button, spec 7 Clock), or null for personal time,
 * which isn't tracked.
 */
export function clockTargetFor(blk) {
  if (blk.jobId) {
    const inside = blk.id ? store.tasksInBlock(blk.id) : [];
    const t = store.task(blk.taskId) || (inside.length === 1 ? inside[0] : null);
    return { jobId: blk.jobId, phase: blk.phase ?? null, taskId: t && t.jobId === blk.jobId ? t.id : null };
  }
  // A block made for one task counts where the task does.
  const t = blk.taskId && store.task(blk.taskId);
  if (t) return taskClockTarget(t, blk.activityId ? blk : null);
  const a = activityOfBlock(store.activities(), blk);
  return isTracked(a) ? { overhead: a.id, partId: blk.partId || null, ...(blk.deliveryId ? { deliveryId: blk.deliveryId } : {}) } : null;
}
/** Is the running clock on this block, or on a task in it? */
export function clockIsOn(blk, r = store.running()) {
  const t = r && clockTargetFor(blk);
  if (!r) return false;
  if (r.taskId && !blk.jobId && blk.id && store.tasksInBlock(blk.id).some((x) => x.id === r.taskId)) return true;
  if (!t) return false;
  return t.jobId ? r.jobId === t.jobId : !r.jobId && r.overhead === t.overhead && (!t.partId || r.partId === t.partId);
}
/**
 * What the clock runs on for a task: its own job and phase whatever block it's in, or the activity of
 * its list. Without either it's the activity of the block (`blk`) it's in. Null when that isn't tracked.
 */
export function taskClockTarget(t, blk = null) {
  if (t.jobId) return { jobId: t.jobId, phase: t.phase ?? null, taskId: t.id || null };
  const a = listActivity(t.projectId);
  if (a) return isTracked(a) ? { overhead: a.id, partId: project(t.projectId).partId || null, taskId: t.id } : null;
  const b = store.activity(blk?.activityId);
  return isTracked(b) ? { overhead: b.id, partId: blk.partId || null, taskId: t.id } : null;
}
export function startTaskClock(t, blk = null) {
  const target = taskClockTarget(t, blk);
  if (target) clock.start({ ...target, note: t.title });
}
export function startClockFor(id) {
  const blk = store.block(id);
  const target = blk && clockTargetFor(blk);
  if (target) clock.start({ ...target, note: blk.title || '' });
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
