// Editing phases and tasks on the job form: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toDraft, fromDraft, nextPhaseNumber, movePhase, moveItem, taskChanges } from '../app/js/lib/phases.js';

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
