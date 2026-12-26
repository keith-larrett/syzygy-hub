// Editing phases and tasks on the job form: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDraft, fromDraft, nextPhaseNumber, movePhase, moveItem, taskChanges, relistTask, phaseMinutes, templatePhases, putTemplate, applyTemplate, tasksByPhase } from '../app/js/lib/phases.js';

const phases = () => [
  { n: 0, name: 'Lead and design', on: true, billable: false, estMinutes: 0, steps: ['Measure'] },
  { n: 5, name: 'Drawer boxes', on: true, estMinutes: 480, start: '2026-12-14', end: '2026-12-15', steps: ['Cut blanks', 'Cut joinery', 'Glue up'] },
  { n: 7, name: 'Countertop', on: false, estMinutes: 60, steps: ['Build'] },
];
const task = (id, phase, title, extra = {}) => ({ id, phase, title, done: false, carriedTo: null, source: 'template', ...extra });

test('an untouched draft saves back exactly as it was, switched-off phases and old hours included', () => {
  assert.deepEqual(fromDraft(toDraft(phases())), phases());
  const tasks = [task('a', 5, 'Cut blanks')];
  assert.deepEqual(fromDraft(toDraft(phases(), tasks)), phases());
  assert.deepEqual(taskChanges(toDraft(phases(), tasks), tasks), { change: [], add: [], remove: [] });
});

test('blank tasks are dropped and names trimmed', () => {
  const d = toDraft(phases());
  d[1].name = ' Drawers ';
  d[1].items[1].title = '  ';
  const p = fromDraft(d)[1];
  assert.equal(p.name, 'Drawers');
  assert.deepEqual(p.steps, ['Cut blanks', 'Glue up']);
});

test('a new phase never reuses a number something on the job still points at', () => {
  assert.equal(nextPhaseNumber(phases()), 8);
  assert.equal(nextPhaseNumber(phases(), [12, null, undefined]), 13);
  assert.equal(nextPhaseNumber([]), 1);
});

test('moving phases and tasks', () => {
  const d = toDraft(phases());
  movePhase(d, 0, 2);
  assert.deepEqual(d.map((p) => p.n), [5, 7, 0]);
  const drawers = d[0]; const lead = d[2];
  moveItem(drawers, drawers.items[0], drawers, 2);
  assert.deepEqual(drawers.items.map((i) => i.title), ['Cut joinery', 'Glue up', 'Cut blanks']);
  moveItem(drawers, drawers.items[0], lead);
  assert.deepEqual(lead.items.map((i) => i.title), ['Measure', 'Cut joinery']);
});

test('real tasks follow a rename, a move, a tick, a delete and an add', () => {
  const tasks = [task('a', 5, 'cut blanks'), task('b', 5, 'Cut joinery'), task('c', 5, 'Glue up'), task('d', 5, 'My own task', { source: 'hub' })];
  const d = toDraft(phases(), tasks);
  assert.deepEqual(d[1].items.map((i) => i.title), ['Cut blanks', 'Cut joinery', 'Glue up', 'My own task']); // tasks made elsewhere join the list
  d[1].items[0].title = 'Cut blanks to size';
  d[1].items[3].done = true;
  moveItem(d[1], d[1].items[1], d[0]);
  d[1].items.splice(1, 1); // Glue up
  d[1].items.push({ title: 'Laser-engrave logo', done: false, task: null }, { title: ' ', done: false, task: null });
  const r = taskChanges(d, tasks, { booked: true });
  assert.deepEqual(r.change, [{ id: 'b', data: { phase: 0 } }, { id: 'a', data: { title: 'Cut blanks to size' } }, { id: 'd', data: { done: true } }]);
  assert.deepEqual(r.remove.map((t) => t.id), ['c']);
  assert.deepEqual(r.add.map((x) => [x.title, x.phase, x.done]), [['Measure', 0, false], ['Laser-engrave logo', 5, false]]);
});

test('before a job is booked only ticked tasks become real ones', () => {
  const d = toDraft(phases());
  d[1].items[2].done = true;
  assert.deepEqual(taskChanges(d, []).add.map((x) => [x.title, x.done]), [['Glue up', true]]);
});

test('carried-over tasks stay as they were; a finished one shows ticked, after any still to do', () => {
  const tasks = [task('a', 5, 'Cut blanks', { done: true }), task('b', 5, 'Cut blanks'), task('c', 5, 'Cut joinery', { carriedTo: '2026-12-20' }), task('d', 5, 'Cut joinery')];
  const d = toDraft(phases(), tasks);
  assert.deepEqual(d[1].items.map((i) => [i.task?.id, i.done]), [['b', false], ['d', false], [undefined, false], ['a', true]]);
  const r = taskChanges(d.filter((p) => p.n !== 5), tasks);
  assert.deepEqual(r.remove.map((t) => t.id), ['a', 'b', 'd']);
});

test('tasks without a phase in use get a group that is never saved as a phase', () => {
  const tasks = [task('a', null, 'Call the client'), task('b', 7, 'Build')]; // 7 is switched off
  const d = toDraft(phases(), tasks);
  assert.deepEqual([d[3].loose, d[3].items.map((i) => i.task.id)], [true, ['a', 'b']]);
  assert.deepEqual(fromDraft(d), phases());
  assert.deepEqual(taskChanges(d, tasks), { change: [], add: [], remove: [] });
  moveItem(d[3], d[3].items[0], d[1]);
  moveItem(d[1], d[1].items[0], d[3]);
  const r = taskChanges(d, tasks);
  assert.deepEqual(r.change, [{ id: 'a', data: { phase: 5 } }]);
  assert.deepEqual(r.add.map((x) => [x.title, x.phase]), [['Cut blanks', null]]);
});

test('the job list follows a task renamed, moved or deleted on the Tasks screen', () => {
  const steps = (p) => p.map((x) => x.steps);
  const from = { phase: 5, title: 'glue up' };
  assert.deepEqual(steps(relistTask(phases(), from, { phase: 5, title: 'Clamp' })), [['Measure'], ['Cut blanks', 'Cut joinery', 'Clamp'], ['Build']]);
  assert.deepEqual(steps(relistTask(phases(), from, { phase: 0, title: 'Glue up' })), [['Measure', 'Glue up'], ['Cut blanks', 'Cut joinery'], ['Build']]);
  assert.deepEqual(steps(relistTask(phases(), from, null)), [['Measure'], ['Cut blanks', 'Cut joinery'], ['Build']]);
  assert.equal(relistTask(phases(), { phase: 5, title: 'Other' }, null), null);
});

test('phase hours add up without unbilled or switched-off phases', () => {
  const d = toDraft(phases());
  d[0].estMinutes = 120;
  assert.equal(phaseMinutes(d), 480);
});

test('a saved template keeps names, tasks and billing, and drops hours, dates and switched-off phases', () => {
  const t = templatePhases(toDraft(phases()));
  assert.deepEqual(t, [
    { n: 0, name: 'Lead and design', on: true, optional: false, billable: false, estMinutes: 0, steps: ['Measure'] },
    { n: 1, name: 'Drawer boxes', on: true, optional: false, billable: true, estMinutes: 0, steps: ['Cut blanks', 'Cut joinery', 'Glue up'] },
  ]);
});

test('saving under a name you already have replaces that template', () => {
  let l = putTemplate([], { id: 'a', name: 'Platforms ', phases: [1] });
  l = putTemplate(l, { id: 'b', name: 'platforms', phases: [2] });
  l = putTemplate(l, { id: 'c', name: 'Vanity', phases: [3] });
  assert.deepEqual(l, [{ id: 'a', name: 'platforms', phases: [2] }, { id: 'c', name: 'Vanity', phases: [3] }]);
});

const tpl = [
  { n: 1, name: 'drawer boxes', steps: ['glue up', 'Sand'] },
  { n: 2, name: 'Finishing', steps: ['Top coat'] },
];

test('adding a template keeps everything on the job and never reuses a phase number', () => {
  const d = toDraft(phases());
  const r = applyTemplate(d, tpl, { mode: 'add', used: [11] });
  assert.deepEqual(r.map((p) => [p.n, p.name, p.items.map((i) => i.title)]), [
    [0, 'Lead and design', ['Measure']],
    [5, 'Drawer boxes', ['Cut blanks', 'Cut joinery', 'Glue up', 'Sand']],
    [7, 'Countertop', ['Build']],
    [12, 'Finishing', ['Top coat']],
  ]);
  assert.equal(r[2].on, false);
  assert.deepEqual(fromDraft(d), phases()); // the old draft is untouched, so Undo can put it back
});

test('replacing keeps the phase of the same name, and any with time clocked on it', () => {
  const r = applyTemplate(toDraft(phases()), tpl, { mode: 'replace', keep: (p) => p.n === 0 });
  assert.deepEqual(r.map((p) => [p.n, p.items.map((i) => i.title)]), [[5, ['glue up', 'Sand']], [8, ['Top coat']], [0, ['Measure']]]);
  assert.equal(r[0].start, '2026-12-14');
  // A task of the same name stays the same task, and finished ones aren't dropped.
  const tasks = [task('g', 5, 'Glue up'), task('c', 5, 'Cut blanks', { done: true })];
  const r2 = applyTemplate(toDraft(phases(), tasks), tpl, { mode: 'replace' });
  assert.deepEqual(r2[0].items.map((i) => [i.title, i.task?.id]), [['glue up', 'g'], ['Sand', undefined], ['Cut blanks', 'c']]);
});

test('"not billed" travels with the template', () => {
  const d = toDraft([{ n: 0, name: 'Preliminaries', on: true, billable: false, steps: ['Order'] }, { n: 2, name: 'Build Panels', on: true, billable: true, steps: [] }]);
  const t = templatePhases(d);
  assert.deepEqual(t.map((p) => [p.n, p.billable]), [[0, false], [1, true]]);
  const job = toDraft([{ n: 1, name: 'Preliminaries', on: true, billable: true, steps: [] }]);
  assert.deepEqual(applyTemplate(job, t, { mode: 'replace' }).map((p) => [p.n, p.billable]), [[1, false], [2, true]]);
  assert.equal(applyTemplate(job, t, { mode: 'add' })[0].billable, true);
});

test('tasksByPhase: same phases and order as the job page, carried-over last, empty phases left out', () => {
  const phases = [
    { n: 4, name: 'Prelims', on: true, billable: false, steps: ['Order', 'Draw'] },
    { n: 1, name: 'Build', on: true, estMinutes: 120, steps: ['Cut'] },
    { n: 2, name: 'Finish', on: true, steps: ['Sand'] },
  ];
  const t = (id, title, phase, more = {}) => ({ id, title, phase, done: false, ...more });
  const tasks = [t('a', 'Cut', 1), t('b', 'Draw', 4), t('c', 'Order', 4), t('d', 'Extra', 1), t('e', 'Sand', 2, { done: true }), t('f', 'Cut', 1, { carriedTo: '2026-12-27' }), t('g', 'Call', null)];
  const got = tasksByPhase(phases, tasks, (x) => !x.done);
  assert.deepEqual(got.map((p) => [p.name, p.list.map((x) => x.id)]), [['Prelims', ['c', 'b']], ['Build', ['a', 'd', 'f']], ['No phase', ['g']]]);
  assert.equal(got[0].billable, false);
  assert.equal(got[1].estMinutes, 120);
  assert.deepEqual(tasksByPhase(undefined, [t('z', 'Only', 3, { carriedTo: '2026-12-27' })]).map((p) => p.name), ['No phase']);
});
