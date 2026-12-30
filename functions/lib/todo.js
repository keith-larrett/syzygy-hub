// Tasks without a job: the To-Do list and the idea lists. Pure functions, no DOM (tests/todo.test.js).
//
// A task without a job is either on To-Do (one standing list beside the calendar, grouped by priority)
// or an idea waiting in a list. Its fields, besides those in lib/plan.js:
//   projectId: the list it belongs to, or null. It keeps its list while it's on To-Do.
//   todo:      true on To-Do, false an idea. Missing on tasks from before v0.11.0: see onTodo().
//   due:       a real deadline. Putting the task on the calendar never changes it (on a job's task it does).
//   rank:      its place by hand among its neighbours. Without one it sits by when it was made.
// The lists are settings.projects: [{ id, name, cat, group, activityId, partId }].
import { addDays, localDate } from './time.js';

export const PRIORITIES = [1, 2, 3, 4];
export const DUE_SOON_DAYS = 7;
export const priorityOf = (t) => (PRIORITIES.includes(t.priority) ? t.priority : 4);

/**
 * The real deadline of a task, or null. Before v0.11.0 a task's date was also the day it was planned
 * for, and Todoist's all-day tasks rolled forward daily. So on a task not touched since, a date that
 * had already come when the task was made, or that came from a time block, isn't a deadline.
 */
export function deadline(t) {
  if (!t.due || t.jobId || t.todo != null || t.repeat || t.source === 'equipment') return t.due || null;
  if (t.blockId) return null;
  return t.createdAt && t.due <= localDate(new Date(t.createdAt)) ? null : t.due;
}

/** Is it on To-Do? Older tasks are when they're in no list, or had a date or a time block. */
export function onTodo(t) {
  if (t.jobId) return false;
  return t.todo ?? (!t.projectId || !!t.due || !!t.blockId);
}

/**
 * `patch` for a task, with everything the To-Do list needs to know written out, so an older task
 * stops being guessed at the first time it changes.
 */
export function settle(t, patch = {}) {
  const to = { ...t, ...patch };
  if (to.jobId) return t.jobId ? patch : { due: deadline(t), ...patch, todo: null };
  return { due: t.jobId ? t.due || null : deadline(t), ...patch, todo: patch.todo ?? (to.projectId ? !!t.jobId || onTodo(t) : true) };
}

/** Days before its date that a repeating task comes back. A daily one waits for its day. */
const LEAD = { daily: 0, weekdays: 0, weekly: 1, biweekly: 2 };
/** Is a repeating task still waiting for its next date to get near? */
export const isResting = (t, today = localDate()) => !!t.repeat && !!deadline(t) && deadline(t) > addDays(today, LEAD[t.repeat] ?? DUE_SOON_DAYS);
export const isDueSoon = (t, today = localDate()) => !!deadline(t) && deadline(t) <= addDays(today, DUE_SOON_DAYS);

const rankOf = (t) => t.rank ?? (Date.parse(t.createdAt || '') || 0);
/** The order set by hand; new tasks go last. */
export const byRank = (a, b) => rankOf(a) - rankOf(b) || (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id));

/**
 * To-Do as it's shown: [{ id: 'due' | 1 | 2 | 3 | 4, list }]. Anything due within a week, or late, is
 * at the top whatever its priority. The four priorities are always there, to drag into.
 */
export function todoGroups(tasks, today = localDate()) {
  const shown = tasks.filter((t) => !isResting(t, today));
  const soon = shown.filter((t) => isDueSoon(t, today)).sort((a, b) => deadline(a).localeCompare(deadline(b)) || priorityOf(a) - priorityOf(b) || byRank(a, b));
  const rest = shown.filter((t) => !isDueSoon(t, today));
  return [...(soon.length ? [{ id: 'due', list: soon }] : []), ...PRIORITIES.map((p) => ({ id: p, list: rest.filter((t) => priorityOf(t) === p).sort(byRank) }))];
}

/**
 * Put task `id` at position `at` of `list` (its new neighbours in order, without it). Returns the ranks
 * to write, [{ id, rank }]: only its own when there's room between the neighbours, else all of them.
 */
export function placeAt(list, id, at, now = Date.now()) {
  const i = Math.max(0, Math.min(at, list.length));
  const before = list[i - 1]; const after = list[i];
  if (!before && !after) return [{ id, rank: now }];
  if (!after) return [{ id, rank: Math.max(now, rankOf(before) + 1) }];
  const hi = rankOf(after);
  const rank = before ? (rankOf(before) + hi) / 2 : hi - 1000;
  if (rank < hi && (!before || rank > rankOf(before))) return [{ id, rank }];
  const ids = list.map((t) => t.id);
  ids.splice(i, 0, id);
  return ids.map((x, n) => ({ id: x, rank: now - (ids.length - n) * 1000 }));
}

// ---------- Lists ----------
export const GROUPS = ['Workshop', 'Personal', 'Business'];
/** Where the lists the hub started with go, until they're changed by hand. */
const STARTERS = {
  personal: { group: 'Personal' }, investing: { group: 'Personal' }, woodturning: { group: 'Personal' }, cnc: { group: 'Personal' },
  workshop: { group: 'Workshop', activityId: 'workshop-improvement' },
  business: { group: 'Business', activityId: 'email-and-admin' }, marketing: { group: 'Business' },
  software: { group: 'Business', activityId: 'app-development' },
  career: { group: 'Personal', activityId: 'career-capital' },
};
/** The lists as saved, each with its group and activity. */
export const listsOf = (projects = []) => projects.map((p) => ({ group: 'Personal', activityId: null, partId: null, ...STARTERS[p.id], ...p }));
/** The groups' names in order: the saved ones (settings.listGroups), then any other a list is in. */
export const groupNames = (saved, lists) => [...new Set([...(saved || GROUPS), ...lists.map((l) => l.group)])];
/** Lists by group, in order: [{ name, lists }]. Empty groups only when asked for. */
export function groupLists(lists, names = groupNames(null, lists), { empty = false } = {}) {
  return names.map((name) => ({ name, lists: lists.filter((l) => l.group === name) })).filter((g) => empty || g.lists.length);
}
/** Put a list in a group, before the list `before`, or last when that's null. */
export function placeList(lists, id, group, before = null) {
  const l = lists.find((x) => x.id === id);
  if (!l || before === id) return lists;
  const rest = lists.filter((x) => x.id !== id);
  const at = before ? rest.findIndex((x) => x.id === before) : -1;
  rest.splice(at < 0 ? rest.length : at, 0, { ...l, group });
  return rest;
}
/** One step up (-1) or down (1), into the next group from its end: [group, before], or null when there's nowhere to go. */
export function stepList(groups, id, by) {
  const gi = groups.findIndex((g) => g.lists.some((l) => l.id === id));
  if (gi < 0) return null;
  const { name, lists } = groups[gi];
  const i = lists.findIndex((l) => l.id === id);
  if (lists[i + by]) return [name, (by < 0 ? lists[i - 1] : lists[i + 2])?.id || null];
  const next = groups[gi + by];
  return next ? [next.name, by < 0 ? null : next.lists[0]?.id || null] : null;
}
