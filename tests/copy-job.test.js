// Duplicating a job: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyJob, copyName } from '../app/js/lib/copy-job.js';
import { fromDraft, taskChanges } from '../app/js/lib/phases.js';

const job = {
  id: 'j', clientId: 'pcs', name: 'logo_2', jobType: 'deep-s', status: 'closed', number: 9, startDate: '2026-12-28', endDate: '2026-12-29',
  quoteCents: 12000, estMinutes: 150, materialsEstimateCents: 3500, notes: '1/2" PVC', plan: { start: '2026-12-28' }, mergedFrom: [{ id: 'x' }], legacy: { ownerMinutes: 60 },
  changeOrders: [{ id: 'c', amountCents: 2500, estMinutes: 30, materialsCents: 500 }],
  phases: [{ n: 1, name: 'Preliminaries', on: true, billable: false, estMinutes: 0, steps: ['Check file'] },
    { n: 4, name: 'CNC', on: true, billable: true, estMinutes: 60, start: '2026-12-28', end: '2026-12-28', done: true, steps: ['Cut', 'Sand', 'Sand'] }],
};
const tasks = [
  { id: 't1', title: 'Cut', phase: 4, done: true },
  { id: 't2', title: 'Pack', phase: 4, done: true }, { id: 't3', title: 'pack', phase: 4, done: false },
  { id: 't4', title: 'Call Fernando', phase: null, done: true },
  { id: 't5', title: 'Old day', phase: 4, done: false, carriedTo: 't9' },
];

test('takes the job as first quoted, and nothing recorded on it', () => {
  const d = copyJob(job, { tasks, names: ['logo_2'] });
  assert.deepEqual(Object.keys(d).sort(), ['clientId', 'estMinutes', 'jobType', 'materialsEstimateCents', 'name', 'notes', 'phases', 'quoteCents', 'status']);
  assert.deepEqual([d.clientId, d.name, d.jobType, d.status, d.notes], ['pcs', 'logo_2 copy', 'deep-s', 'production', '1/2" PVC']);
  assert.deepEqual([d.quoteCents, d.estMinutes, d.materialsEstimateCents], [9500, 120, 3000]);
  assert.deepEqual(fromDraft(d.phases)[1], { n: 4, name: 'CNC', on: true, billable: true, estMinutes: 60, steps: ['Cut', 'Sand', 'Sand', 'Pack'] });
});

test('every task on the job page comes along, not done and not tied to the old one', () => {
  const d = copyJob(job, { tasks });
  const { add, change, remove } = taskChanges(d.phases, [], { booked: true });
  assert.deepEqual(add.map((a) => [a.title, a.phase, a.done]), [['Check file', 1, false], ['Cut', 4, false], ['Sand', 4, false], ['Sand', 4, false], ['Pack', 4, false], ['Call Fernando', null, false]]);
  assert.equal(change.length + remove.length, 0);
  assert.equal(job.phases[1].done, true); // the original is untouched
  assert.deepEqual(job.phases[1].steps, ['Cut', 'Sand', 'Sand']);
});

test('status, and fields that are empty', () => {
  const status = (s) => copyJob({ ...job, status: s }).status;
  assert.deepEqual(['quoted', 'unproductive', 'design', 'production', 'in-progress', 'closed'].map(status), ['quoted', 'quoted', 'design', 'production', 'production', 'production']);
  const d = copyJob({ id: 'b', name: 'Bare', status: 'quoted', jobType: 'deep-s', jobTypeGuessed: true });
  assert.deepEqual([d.clientId, d.jobType, d.quoteCents, d.materialsEstimateCents, d.estMinutes, d.notes, d.phases], ['', null, null, null, 0, '', []]);
  for (const v of Object.values(d)) assert.notEqual(v, undefined); // Firestore refuses those
});

test('a copy gets a name no other job has', () => {
  assert.equal(copyName('logo_2', ['logo_2', 'Logo_2 Copy']), 'logo_2 copy 2');
  assert.equal(copyName('logo_2 copy 2', ['logo_2', 'logo_2 copy', 'logo_2 copy 2']), 'logo_2 copy 3');
});
