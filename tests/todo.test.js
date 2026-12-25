import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadline, onTodo, settle, isResting, todoGroups, placeAt, byRank, listsOf, groupNames, groupLists, placeList, stepList } from '../app/js/lib/todo.js';
import { parseQuickAdd } from '../app/js/lib/plan.js';

const made = '2026-12-15T17:00:00.000Z';
const today = '2026-12-25';
const old = (x) => ({ id: 'a', title: 'x', jobId: null, projectId: 'workshop', due: null, priority: 4, createdAt: made, ...x });

test('tasks from before To-Do: dated ones are on it, undated ones in a list are ideas', () => {
  assert.equal(onTodo(old()), false);
  assert.equal(onTodo(old({ projectId: null })), true);
  assert.equal(onTodo(old({ due: '2026-12-15' })), true);
  assert.equal(onTodo(old({ blockId: 'b' })), true);
  assert.equal(onTodo(old({ jobId: 'j', due: '2026-12-15' })), false);
});

test('a date that only rolled from day to day is not a deadline', () => {
  assert.equal(deadline(old({ due: '2026-12-15' })), null);
  assert.equal(deadline(old({ due: '2026-12-23', blockId: 'b' })), null);
  assert.equal(deadline(old({ due: '2027-01-05' })), '2027-01-05');
  assert.equal(deadline(old({ due: '2026-12-15', repeat: 'monthly' })), '2026-12-15');
  assert.equal(deadline(old({ due: '2026-12-15', todo: true })), '2026-12-15');
  assert.equal(deadline(old({ due: '2026-12-15', jobId: 'j' })), '2026-12-15');
});

test('changing an older task keeps where it was and drops its rolled date', () => {
  assert.deepEqual(settle(old({ due: '2026-12-15' }), { priority: 1 }), { due: null, priority: 1, todo: true });
  assert.deepEqual(settle(old(), { title: 'y' }), { due: null, title: 'y', todo: false });
  assert.deepEqual(settle(old({ due: '2026-12-15' }), { due: '2026-12-28' }), { due: '2026-12-28', todo: true });
  // To a job and back: never lost from sight.
  assert.deepEqual(settle(old({ due: '2026-12-15' }), { jobId: 'j', projectId: null }), { due: null, jobId: 'j', projectId: null, todo: null });
  assert.equal(settle(old({ jobId: 'j' }), { jobId: null, projectId: 'workshop' }).todo, true);
  assert.deepEqual(settle(old({ jobId: 'j' }), { title: 'y' }), { title: 'y' });
  // An idea taken out of its list has nowhere else to be.
  assert.equal(settle(old({ todo: false }), { projectId: null }).todo, true);
});

test('To-Do: due soon first whatever its priority, then by priority and hand order', () => {
  const t = (id, x) => old({ id, todo: true, ...x });
  const g = todoGroups([
    t('p4'), t('p1b', { priority: 1, rank: 2 }), t('p1a', { priority: 1, rank: 1 }), t('late', { due: '2026-12-20' }),
    t('week', { due: '2027-01-01' }), t('far', { due: '2027-01-02', priority: 2 }), t('monthly', { due: '2027-01-20', repeat: 'monthly' }),
  ], today);
  assert.deepEqual(g.map((x) => [x.id, x.list.map((y) => y.id)]), [['due', ['late', 'week']], [1, ['p1a', 'p1b']], [2, ['far']], [3, []], [4, ['p4']]]);
});

test('a repeating task comes back near its date, a daily one on the day', () => {
  const r = (repeat, due) => isResting(old({ todo: true, repeat, due }), today);
  assert.equal(r('daily', '2026-12-26'), true);
  assert.equal(r('daily', '2026-12-25'), false);
  assert.equal(r('monthly', '2027-01-01'), false);
  assert.equal(r('monthly', '2027-01-02'), true);
});

test('placing a task by hand', () => {
  const order = (list, id, at, now) => {
    const ranks = new Map(placeAt(list, id, at, now).map((r) => [r.id, r.rank]));
    return [...list, { id, createdAt: made }].map((t) => (ranks.has(t.id) ? { ...t, rank: ranks.get(t.id) } : t)).sort(byRank).map((t) => t.id).join('');
  };
  const now = Date.parse('2026-12-25T12:00:00Z');
  const apart = [{ id: 'a', rank: 10 }, { id: 'b', rank: 20 }];
  assert.equal(order(apart, 'x', 0, now), 'xab');
  assert.equal(order(apart, 'x', 1, now), 'axb');
  assert.equal(order(apart, 'x', 2, now), 'abx');
  assert.equal(placeAt(apart, 'x', 1, now).length, 1);
  // Imported together, so made at the same moment.
  const same = ['a', 'b', 'c'].map((id) => ({ id, createdAt: made }));
  for (const [at, want] of [[0, 'xabc'], [1, 'axbc'], [2, 'abxc'], [3, 'abcx']]) assert.equal(order(same, 'x', at, now), want);
  assert.equal(order([], 'x', 0, now), 'x');
});

test('lists: starters get a group and an activity, saved choices win, moving changes group', () => {
  const l = listsOf([{ id: 'personal', name: 'Personal', cat: 'pers' }, { id: 'workshop', name: 'Workshop' }, { id: 'software', name: 'Apps', activityId: null }, { id: 'prints', name: '3D Prints', group: 'Workshop' }]);
  assert.equal(l[1].activityId, 'workshop-improvement');
  assert.equal(l[2].activityId, null);
  assert.deepEqual(groupLists(l).map((g) => [g.name, g.lists.map((x) => x.id)]), [['Workshop', ['workshop', 'prints']], ['Personal', ['personal']], ['Business', ['software']]]);
  const m = placeList(l, 'prints', 'Personal', 'personal');
  assert.deepEqual(groupLists(m).map((g) => g.lists.map((x) => x.id)), [['workshop'], ['prints', 'personal'], ['software']]);
  assert.deepEqual(groupLists(placeList(l, 'workshop', 'Workshop')).at(0).lists.map((x) => x.id), ['prints', 'workshop']);
});

test('lists: groups keep their saved order, an empty one stays, and steps cross into the next group', () => {
  const l = [{ id: 'a', group: 'Home' }, { id: 'b', group: 'Shop' }, { id: 'c', group: 'Shop' }, { id: 'd', group: 'New' }];
  const names = groupNames(['Shop', 'Empty', 'Home'], l);
  assert.deepEqual(names, ['Shop', 'Empty', 'Home', 'New']);
  assert.deepEqual(groupLists(l, names).map((g) => g.name), ['Shop', 'Home', 'New']);
  const g = groupLists(l, names, { empty: true });
  assert.deepEqual(stepList(g, 'b', -1), null);
  assert.deepEqual(stepList(g, 'b', 1), ['Shop', null]);
  assert.deepEqual(stepList(g, 'c', -1), ['Shop', 'b']);
  assert.deepEqual(stepList(g, 'c', 1), ['Empty', null]);
  assert.deepEqual(stepList(g, 'a', 1), ['New', 'd']);
  assert.deepEqual(stepList(g, 'd', 1), null);
});

test('quick add: p1 is the priority without a job, the phase with one', () => {
  const targets = [{ kind: 'job', id: 'mud', words: ['mudroom'] }];
  const r = parseQuickAdd('Renew insurance p1', targets, today);
  assert.equal(r.priority, 1); assert.equal(r.phase, null); assert.equal(r.title, 'Renew insurance');
  const j = parseQuickAdd('Sand p3 #mudroom', targets, today);
  assert.equal(j.priority, 4); assert.equal(j.phase, 3);
});
