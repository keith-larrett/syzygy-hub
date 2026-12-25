import test from 'node:test';
import assert from 'node:assert/strict';
import { periodRange, rangeText, projectReport, comparedToJobPage, PERIODS } from '../app/js/lib/reports.js';
import { jobActuals } from '../app/js/lib/profit.js';

const range = (id, today, custom) => { const r = periodRange(id, today, custom); return [r.from, r.to]; };

test('periods, across year ends and leap days', () => {
  const d = '2026-12-25';
  assert.deepEqual(range('month', d), ['2026-12-01', d]);
  assert.deepEqual(range('last-month', d), ['2026-11-01', '2026-11-30']);
  assert.deepEqual(range('quarter', d), ['2026-10-01', d]);
  assert.deepEqual(range('last-quarter', d), ['2026-07-01', '2026-09-30']);
  assert.deepEqual(range('last-year', d), ['2025-01-01', '2025-12-31']);
  assert.deepEqual(range('last-month', '2027-01-04'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(range('last-quarter', '2027-01-04'), ['2026-10-01', '2026-12-31']);
  assert.deepEqual(range('last-month', '2028-03-31'), ['2028-02-01', '2028-02-29']);
  const [a, b] = range('last-week', d);
  assert.equal((Date.parse(b) - Date.parse(a)) / 86400000, 6);
  assert.ok(b < range('week', d)[0]);
  assert.deepEqual(range('all', d), [null, null]);
  assert.deepEqual(range('custom', d, { from: '2026-07-01' }), ['2026-07-01', null]);
  for (const [id] of PERIODS) assert.ok(periodRange(id, d));
});

test('a range in words', () => {
  assert.equal(rangeText({ from: '2026-07-01', to: '2026-12-25' }), 'Jul 1, 2026 to Dec 25, 2026');
  assert.equal(rangeText({ from: '2026-07-01', to: null }), 'From Jul 1, 2026');
  assert.equal(rangeText({ from: null, to: null }), 'All dates');
});

const job = { id: 'j1', clientId: 'adona', phases: [{ n: 0, billable: false }, { n: 2 }] };
const jobs = { j1: job, j2: { id: 'j2', clientId: 'adona' }, j3: { id: 'j3', clientId: 'araujo' } };
const jobOf = (id) => jobs[id] || null;
const e = (id, date, hhmm, minutes, x) => ({ id, date, start: `${date}T${hhmm}:00.000Z`, end: 'x', minutes, jobId: null, phase: null, ...x });
const entries = [
  e('c', '2026-12-17', '16:30', 45, { jobId: 'j1', phase: 2 }),
  e('b', '2026-12-09', '09:15', 45, { jobId: 'j1', phase: 2 }),
  e('a', '2026-12-09', '08:00', 75, { jobId: 'j1', phase: 0 }),
  e('d', '2026-06-30', '08:00', 60, { jobId: 'j1' }),
  e('f', '2026-12-10', '08:00', 30, { jobId: 'j2' }),
  e('g', '2026-12-10', '09:00', 20, { jobId: 'j3' }),
  e('h', '2026-12-10', '10:00', 15, { overhead: 'app-development' }),
];
const half = { from: '2026-07-01', to: '2026-12-25' };

test('timesheets for a job: oldest first, with a running total that ends on the report hours', () => {
  const r = projectReport(entries, { target: 'j:j1', range: half, jobOf });
  assert.deepEqual(r.rows.map((x) => [x.t.id, x.minutes, x.running]), [['a', 75, 75], ['b', 45, 120], ['c', 45, 165]]);
  assert.equal(r.minutes, 165);
});

test('a client, all jobs, an activity, everything', () => {
  const total = (target) => projectReport(entries, { target, range: half, jobOf }).minutes;
  assert.equal(total('c:adona'), 195);
  assert.equal(total('jobs'), 215);
  assert.equal(total('a:app-development'), 15);
  assert.equal(total('all'), 230);
  assert.deepEqual(projectReport(entries, { target: 'all', range: half, jobOf }).groups.map((g) => [g.target, g.minutes, g.count]),
    [['j:j1', 165, 3], ['j:j2', 30, 1], ['j:j3', 20, 1], ['a:app-development', 15, 1]]);
});

test('the difference from the job page is fully accounted for', () => {
  const j = { ...job, legacy: { ownerMinutes: 120 } };
  const c = comparedToJobPage(j, entries, half);
  assert.deepEqual(c, { page: 270, unbilled: 75, outside: 60, imported: 120 });
  assert.equal(c.page, jobActuals(j, { timeEntries: entries }).minutes);
});
