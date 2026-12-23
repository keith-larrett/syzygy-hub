// Editing phases and tasks on the job form: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDraft, fromDraft, nextPhaseNumber, movePhase, moveItem, taskChanges, templatePhases, putTemplate, applyTemplate } from '../app/js/lib/phases.js';

const phases = () => [
  { n: 0, name: 'Lead and design', on: true, billable: false, estMinutes: 0, steps: ['Measure'] },
  { n: 5, name: 'Drawer boxes', on: true, estMinutes: 480, start: '2026-12-14', end: '2026-12-15', steps: ['Cut blanks', 'Cut joinery', 'Glue up'] },
  { n: 7, name: 'Countertop', on: false, estMinutes: 60, steps: ['Build'] },
];
const task = (id, phase, title, extra = {}) => ({ id, phase, title, done: false, carriedTo: null, source: 'template', ...extra });

test('an untouched draft saves back exactly as it was, switched-off phases and old hours included', () => {
  assert.deepEqual(fromDraft(toDraft(phases())), phases());
  assert.deepEqual(taskChanges(phases(), toDraft(phases()), [task('a', 5, 'Cut blanks')]), { change: [], add: [], remove: [] });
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

test('real tasks follow a rename, a move, a delete and an add', () => {
  const d = toDraft(phases());
  d[1].items[0].title = 'Cut blanks to size';
  moveItem(d[1], d[1].items[1], d[0]);
  d[1].items.pop(); // Glue up
  d[1].items.push({ title: 'Laser-engrave logo', from: null });
  const tasks = [task('a', 5, 'cut blanks'), task('b', 5, 'Cut joinery'), task('c', 5, 'Glue up'), task('d', 5, 'My own task', { source: 'hub' })];
  const r = taskChanges(phases(), d, tasks);
  assert.deepEqual(r.change.map((c) => [c.task.id, c.phase, c.title]), [['a', 5, 'Cut blanks to size'], ['b', 0, 'Cut joinery']]);
  assert.deepEqual(r.remove.map((t) => t.id), ['c']);
  assert.deepEqual(r.add, [{ title: 'Laser-engrave logo', phase: 5 }]);
});

test('finished and carried-over tasks stay as they were; deleting a phase removes its open planned tasks only', () => {
  const d = toDraft(phases()).filter((p) => p.n !== 5);
  const r = taskChanges(phases(), d, [task('a', 5, 'Cut blanks', { done: true }), task('b', 5, 'Cut joinery', { carriedTo: '2026-12-20' }), task('c', 5, 'Glue up'), task('d', 5, 'My own task')]);
  assert.deepEqual(r.remove.map((t) => t.id), ['c']);
  assert.deepEqual(r.change, []);
});

test('a job without starter tasks gets none from an edit, and retyping a deleted task keeps the real one', () => {
  const d = toDraft(phases());
  d[1].items.push({ title: 'New', from: null });
  assert.deepEqual(taskChanges(phases(), d, []).add, []);
  d[1].items[0] = { title: 'Cut blanks', from: null };
  assert.deepEqual(taskChanges(phases(), d, [task('a', 5, 'Cut blanks', { source: 'hub' })]), { change: [], add: [], remove: [] });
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
  assert.deepEqual(r[0].items[0].from, { n: 5, title: 'Glue up' });
});

test('"not billed" travels with the template', () => {
  const d = toDraft([{ n: 0, name: 'Preliminaries', on: true, billable: false, steps: ['Order'] }, { n: 2, name: 'Build Panels', on: true, billable: true, steps: [] }]);
  const t = templatePhases(d);
  assert.deepEqual(t.map((p) => [p.n, p.billable]), [[0, false], [1, true]]);
  const job = toDraft([{ n: 1, name: 'Preliminaries', on: true, billable: true, steps: [] }]);
  assert.deepEqual(applyTemplate(job, t, { mode: 'replace' }).map((p) => [p.n, p.billable]), [[1, false], [2, true]]);
  assert.equal(applyTemplate(job, t, { mode: 'add' })[0].billable, true);
});
