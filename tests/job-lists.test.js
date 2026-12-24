// Status and Job Type lists, and how older jobs read: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseJob, statusLabel, workTypeLabel, sizeFromQuote, JOB_STATUSES, OPEN_STATUSES, DONE_STATUSES } from '../app/js/lib/job-lists.js';

test('every old status lands on one of the new ones, and the old one is remembered', () => {
  const map = (status) => { const j = normaliseJob({ status, jobType: null }); return [statusLabel(j.status), j.wasStatus]; };
  assert.deepEqual(map('lead'), ['Estimate Submitted', 'lead']);
  assert.deepEqual(map('quoted'), ['Estimate Submitted', undefined]);
  assert.deepEqual(map('on-hold'), ['Scheduled - Production', 'on-hold']);
  assert.deepEqual(map('in-progress'), ['In Progress', undefined]);
  assert.deepEqual(map('finishing'), ['In Progress', 'finishing']);
  assert.deepEqual(map('installing'), ['In Progress', 'installing']);
  assert.deepEqual(map('closed'), ['Complete', undefined]);
  for (const s of JOB_STATUSES) assert.equal(OPEN_STATUSES.has(s.id) !== DONE_STATUSES.has(s.id), true, s.id);
});

test('jobs without a type are sized from the quote until one is picked; the old type stays in the data', () => {
  const job = { status: 'closed', type: 'Built-ins', quoteCents: 276500 };
  const j = normaliseJob(job);
  assert.deepEqual([workTypeLabel(j.jobType), j.jobTypeGuessed, j.type], ['$$', true, 'Built-ins']);
  assert.deepEqual([199999, 200000, 799999, 800000, null].map(sizeFromQuote), ['deep-s', 'deep-m', 'deep-m', 'deep-l', null]);
  assert.equal(normaliseJob({ ...job, jobType: 'career' }).jobType, 'career');
  assert.equal(normaliseJob({ ...job, jobType: null }).jobType, null); // "Choose a type", picked on purpose
  assert.equal(job.jobType, undefined); // reading never changes the stored job
});

test('symbols come from Settings; Deep Work shows only its size', () => {
  assert.equal(workTypeLabel('shallow'), '≈ Shallow Work');
  assert.equal(workTypeLabel('career', [{ id: 'career', symbol: '☆', name: 'Career Capital' }]), '☆ Career Capital');
  assert.equal(workTypeLabel(undefined), 'Not set');
});

test('a whole-job estimate left on one phase no longer counts as that phase', () => {
  const phases = [{ n: 1, estMinutes: 1920 }, { n: 2, estMinutes: 0 }];
  assert.equal(normaliseJob({ estMinutes: 1920, phases }).phases[0].estMinutes, 0);
  assert.equal(normaliseJob({ estMinutes: 1920, phases, phaseHours: true }).phases[0].estMinutes, 1920);
  assert.equal(normaliseJob({ estMinutes: 2400, phases }).phases[0].estMinutes, 1920);
  assert.equal(normaliseJob({ phases }).phases[0].estMinutes, 1920); // the job's only estimate
});
