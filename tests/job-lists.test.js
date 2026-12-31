// Status and Job Type lists, and how older jobs read: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseJob, statusLabel, currentWorkTypes, DEFAULT_WORK_TYPES, workTypeLabel, sizeFromQuote, JOB_STATUSES, OPEN_STATUSES, DONE_STATUSES, filterJobRows, sortJobRows, nextSort, fillFinished } from '../app/js/lib/job-lists.js';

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
  assert.equal(workTypeLabel('shallow'), 'Shallow Work');
  assert.equal(workTypeLabel('career'), 'Career Capital');
  assert.equal(workTypeLabel(undefined), 'Not set');
});

test('a whole-job estimate left on one phase no longer counts as that phase', () => {
  const phases = [{ n: 1, estMinutes: 1920 }, { n: 2, estMinutes: 0 }];
  assert.equal(normaliseJob({ estMinutes: 1920, phases }).phases[0].estMinutes, 0);
  assert.equal(normaliseJob({ estMinutes: 1920, phases, phaseHours: true }).phases[0].estMinutes, 1920);
  assert.equal(normaliseJob({ estMinutes: 2400, phases }).phases[0].estMinutes, 1920);
  assert.equal(normaliseJob({ phases }).phases[0].estMinutes, 1920); // the job's only estimate
});

const row = (name, status, jobType, quoteCents, startDate, client) => ({ job: { name, status, jobType, quoteCents, startDate }, client: { name: client } });
const ROWS = [
  row('vanity', 'in-progress', 'deep-m', 500000, '2026-03-01', 'Ann'),
  row('Shelf 10', 'closed', 'deep-s', 90000, '2026-01-01', 'Bob'),
  row('Shelf 2', 'quoted', null, null, '2026-05-01', 'Ann'),
  row('Bench', 'in-progress', 'career', 90000, '2026-04-01', 'Cy'),
];
const names = (rows) => rows.map((r) => r.job.name);

test('Career Capital and Shallow Work can no longer be picked, even with settings saved before', () => {
  const saved = [{ id: 'career', symbol: '★', name: 'Career Capital' }, { id: 'shallow', symbol: '≈', name: 'Shallow Work' }, { id: 'deep-s', symbol: 'S', name: 'Small' }];
  assert.deepEqual(currentWorkTypes(saved), [saved[2]]);
  assert.deepEqual(DEFAULT_WORK_TYPES.map((t) => t.symbol), ['$', '$$', '$$$']);
});

test('Jobs list tabs: any in a row, both rows together, and an empty row shows everything', () => {
  const pick = (statuses, types, q) => names(filterJobRows(ROWS, { statuses: new Set(statuses), types: new Set(types), q }));
  assert.equal(pick([], []).length, 4);
  assert.deepEqual(pick(['in-progress', 'quoted'], []), ['vanity', 'Shelf 2', 'Bench']);
  assert.deepEqual(pick([], ['deep-s', 'deep-m']), ['vanity', 'Shelf 10']);
  assert.deepEqual(pick(['in-progress'], ['deep-s', 'deep-m']), ['vanity']);
  assert.deepEqual(pick(['in-progress', 'quoted'], [], ' ann '), ['vanity', 'Shelf 2']);
});

test('Jobs list sorting: list order for Type and Status, blanks last both ways, ties newest first', () => {
  const by = (sort, desc) => names(sortJobRows(ROWS, sort, desc));
  assert.deepEqual(by(null), ['Shelf 2', 'Bench', 'vanity', 'Shelf 10']);
  assert.deepEqual(by('name'), ['Bench', 'Shelf 2', 'Shelf 10', 'vanity']);
  assert.deepEqual(by('name', true), ['vanity', 'Shelf 10', 'Shelf 2', 'Bench']);
  assert.deepEqual(by('type'), ['Shelf 10', 'vanity', 'Bench', 'Shelf 2']);
  assert.deepEqual(by('type', true), ['Bench', 'vanity', 'Shelf 10', 'Shelf 2']);
  assert.deepEqual(by('status'), ['Shelf 2', 'Bench', 'vanity', 'Shelf 10']);
  assert.deepEqual(by('quote'), ['Bench', 'Shelf 10', 'vanity', 'Shelf 2']);
  assert.deepEqual(by('quote', true), ['vanity', 'Bench', 'Shelf 10', 'Shelf 2']);
});

test('Schedule order: jobs on the Schedule first, then estimates, then finished ones newest first', () => {
  const j = (id, status, startDate) => ({ job: { id, name: id, status, startDate } });
  const rows = [j('old', 'closed', '2020-01-01'), j('done', 'closed', '2027-06-01'), j('bid', 'quoted', '2026-01-01'), j('b', 'design', '2027-02-01'), j('a', 'production', '2027-01-01')];
  assert.deepEqual(names(sortJobRows(rows, null, false, undefined, ['a', 'hidden', 'b'])), ['a', 'b', 'bid', 'done', 'old']);
  assert.deepEqual(names(rows), ['old', 'done', 'bid', 'b', 'a']); // a sorted copy
});

test('a heading goes ascending, descending, then back to Schedule order', () => {
  const a = nextSort({ sort: null, desc: false }, 'quote');
  const b = nextSort(a, 'quote');
  assert.deepEqual([a, b, nextSort(b, 'quote'), nextSort(b, 'name')], [{ sort: 'quote', desc: false }, { sort: 'quote', desc: true }, { sort: null, desc: false }, { sort: 'name', desc: false }]);
});

test('the start date follows the bar on the Schedule until the job is finished', () => {
  const j = { status: 'production', startDate: '2026-11-19', plan: { start: '2027-01-04', end: '2027-01-15' } };
  assert.equal(normaliseJob(j).startDate, '2027-01-04');
  assert.equal(j.startDate, '2026-11-19'); // reading never changes the stored job
  assert.equal(normaliseJob({ ...j, status: 'quoted' }).startDate, '2026-11-19');
  assert.equal(normaliseJob({ ...j, status: 'closed' }).startDate, '2026-11-19');
  assert.equal(normaliseJob({ ...j, status: 'closed', startDate: null }).startDate, '2027-01-04');
  assert.equal(normaliseJob({ ...j, plan: null }).startDate, '2026-11-19');
});

test('marking a job Complete fills in the day it finished, and never over a date already there', () => {
  const d = { status: 'closed', endDate: null };
  fillFinished(d, '2026-12-24');
  assert.equal(d.endDate, '2026-12-24');
  d.status = 'in-progress'; fillFinished(d, '2026-12-24'); // changed your mind before saving
  assert.equal(d.endDate, null);
  const typed = { status: 'closed', endDate: '2026-12-19' };
  fillFinished(typed, '2026-12-24');
  typed.status = 'in-progress'; fillFinished(typed, '2026-12-24');
  assert.equal(typed.endDate, '2026-12-19');
  const lost = { status: 'unproductive', endDate: null };
  fillFinished(lost, '2026-12-24');
  assert.equal(lost.endDate, null);
});
