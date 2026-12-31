// Gantt schedule maths: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  workdaysBetween, addWorkdays, workdayDelta, endFor, onOrAfterWorkday, jobSpan, spreadPhases, shiftJob, setJobDates,
  setPhaseDates, cascade, makesLoop, barState, jobState, scheduledDates, resolveOldGantt, daysFromEstimate, followerStart, joinPhases, timelineRange, scheduleOrder,
} from '../app/js/lib/schedule.js';
import { addDays, weekStart } from '../app/js/lib/time.js';

// 2026-12-14 is a Monday.
const job = (id, extra = {}) => ({ id, status: 'in-progress', phases: [
  { n: 0, name: 'Lead and design', on: true, billable: false, estMinutes: 600 },
  { n: 1, name: 'Preliminaries', on: true, estMinutes: 360 },
  { n: 2, name: 'Cabinet boxes', on: true, estMinutes: 1440 },
  { n: 3, name: 'Shelves', on: false, estMinutes: 0 },
  { n: 10, name: 'Finishing', on: true, estMinutes: 720 },
], ...extra });

test('working days', () => {
  assert.equal(workdaysBetween('2026-12-14', '2026-12-18'), 5);
  assert.equal(workdaysBetween('2026-12-14', '2026-12-21'), 6);
  assert.equal(workdaysBetween('2026-12-19', '2026-12-20'), 0);
  assert.equal(addWorkdays('2026-12-18', 1), '2026-12-21');
  assert.equal(addWorkdays('2026-12-21', -1), '2026-12-18');
  assert.equal(workdayDelta('2026-12-18', '2026-12-22'), 2);
  assert.equal(workdayDelta('2026-12-22', '2026-12-18'), -2);
  assert.equal(endFor('2026-12-19', 3), '2026-12-23'); // a Saturday start rolls to Monday
  assert.equal(onOrAfterWorkday('2026-12-20'), '2026-12-21');
  assert.equal(workdaysBetween('2026-12-14', '2026-12-19', [1, 2, 3, 4, 5, 6]), 6);
});

test('spread phases by estimate, skipping lead and design and switched-off phases', () => {
  const ph = spreadPhases(job('a'), '2026-12-14', '2026-12-25'); // 10 working days, 42 h est: 6 / 24 / 12
  const by = Object.fromEntries(ph.map((p) => [p.n, p]));
  assert.equal(by[0].start, undefined);
  assert.equal(by[3].start, undefined);
  assert.deepEqual([by[1].start, by[1].end], ['2026-12-14', '2026-12-14']);
  assert.deepEqual([by[2].start, by[2].end], ['2026-12-15', '2026-12-22']);
  assert.deepEqual([by[10].start, by[10].end], ['2026-12-23', '2026-12-25']);
  // No estimates: equal shares; more phases than days still gives each one a day.
  const none = job('b'); none.phases.forEach((p) => { p.estMinutes = 0; });
  const two = spreadPhases(none, '2026-12-14', '2026-12-15');
  assert.ok(two.filter((p) => p.start).every((p) => p.start >= '2026-12-14' && p.end <= '2026-12-15' && p.start <= p.end));
  assert.deepEqual(jobSpan({ ...none, phases: two }), { start: '2026-12-14', end: '2026-12-15' });
});

test('job span, estimate days, shift and set dates', () => {
  const j = job('a', { plan: { start: '2026-12-14', end: '2026-12-18' } });
  assert.deepEqual(jobSpan(j), { start: '2026-12-14', end: '2026-12-18' });
  assert.equal(jobSpan(job('x')), null);
  assert.equal(daysFromEstimate(j, 6), 7); // 42 billable hours at 6 a day
  const sh = shiftJob(j, 2);
  assert.deepEqual([sh.plan.start, sh.plan.end], ['2026-12-16', '2026-12-22']);
  const split = { ...j, phases: spreadPhases(j, '2026-12-14', '2026-12-18') };
  const sh2 = shiftJob(split, 5);
  assert.deepEqual([sh2.plan.start, sh2.plan.end], ['2026-12-21', '2026-12-25']);
  assert.equal(sh2.phases.find((p) => p.n === 1).start, '2026-12-21');
  const set = setJobDates(split, '2027-01-04', '2027-01-15');
  assert.deepEqual([set.plan.start, set.plan.end], ['2027-01-04', '2027-01-15']);
  assert.equal(set.phases.find((p) => p.n === 10).end, '2027-01-15');
  const joined = joinPhases(split);
  assert.equal(joined.phases.some((p) => p.start), false);
  assert.deepEqual([joined.plan.start, joined.plan.end], ['2026-12-14', '2026-12-18']);
});

test('phase move, stretch and push later', () => {
  const j = job('a'); j.phases = spreadPhases(j, '2026-12-14', '2026-12-25');
  // Stretch boxes by 2 days without push: finishing stays, the job span stays.
  let r = setPhaseDates(j, 2, '2026-12-15', '2026-12-24');
  assert.equal(r.phases.find((p) => p.n === 10).start, '2026-12-23');
  assert.equal(r.plan.end, '2026-12-25');
  // With push: finishing moves 2 working days later, over the weekend.
  r = setPhaseDates(j, 2, '2026-12-15', '2026-12-24', { push: true });
  assert.deepEqual([r.phases.find((p) => p.n === 10).start, r.phases.find((p) => p.n === 10).end], ['2026-12-25', '2026-12-29']);
  assert.equal(r.phases.find((p) => p.n === 1).start, '2026-12-14');
  assert.equal(r.plan.end, '2026-12-29');
});

test('dependent jobs follow, down a chain, keeping their length', () => {
  const a = job('a', { plan: { start: '2026-12-14', end: '2026-12-18' } });
  const b = job('b', { plan: { start: '2026-12-21', end: '2026-12-23', after: 'a', afterType: 'finish' } });
  const c = job('c', { plan: { start: '2026-12-24', end: '2026-12-24', after: 'b', afterType: 'finish' } });
  const d = job('d', { plan: { start: '2026-12-14', end: '2026-12-15', after: 'a', afterType: 'start' } });
  const done = job('e', { status: 'closed', plan: { start: '2026-12-21', end: '2026-12-22', after: 'a' } });
  const all = [a, b, c, d, done];
  const out = cascade(all, new Map([['a', shiftJob(a, 3)]]));
  assert.deepEqual([out.get('a').plan.start, out.get('a').plan.end], ['2026-12-17', '2026-12-23']);
  assert.deepEqual([out.get('b').plan.start, out.get('b').plan.end], ['2026-12-24', '2026-12-28']);
  assert.deepEqual([out.get('c').plan.start, out.get('c').plan.end], ['2026-12-29', '2026-12-29']);
  assert.deepEqual([out.get('d').plan.start, out.get('d').plan.end], ['2026-12-17', '2026-12-18']);
  assert.equal(out.has('e'), false);
  assert.equal(makesLoop(all, 'a', 'c'), true);
  assert.equal(makesLoop(all, 'c', 'd'), false);
  assert.equal(followerStart({ start: '2026-12-14', end: '2026-12-18' }), '2026-12-21');
});

test('the Schedule goes by Job Status alone; estimates and unproductive bids are not on it', () => {
  const past = { start: '2026-12-01', end: '2026-12-05' }; const ahead = { start: '2027-01-04', end: '2027-02-10' };
  const st = (status, plan) => [jobState(job('a', { status, plan })), scheduledDates(job('a', { status, plan }))?.start ?? null];
  assert.deepEqual(st('design', past), ['notstarted', '2026-12-01']); // its start date arriving changes nothing
  assert.deepEqual(st('production', ahead), ['notstarted', '2027-01-04']);
  assert.deepEqual(st('in-progress', ahead), ['progress', '2027-01-04']);
  assert.deepEqual(st('closed', past), ['complete', '2026-12-01']);
  assert.deepEqual(st('quoted', past), [null, null]);
  assert.deepEqual(st('unproductive', past), [null, null]);
  assert.deepEqual(st('production', null), ['notstarted', null]); // waits to be placed
});

test('bars look like their job status; phases of a job in progress go by today', () => {
  const t = '2026-12-16';
  const ahead = { start: '2027-01-04', end: '2027-02-10' };
  assert.equal(barState(job('a', { status: 'in-progress', plan: ahead }), null, t), 'progress');
  assert.equal(barState(job('a', { status: 'production', plan: { start: '2026-12-14', end: '2026-12-18' } }), null, t), 'notstarted');
  const a = job('a', { status: 'in-progress' });
  assert.equal(barState(a, { start: '2026-12-01', end: '2026-12-10' }, t), 'complete');
  assert.equal(barState(a, { start: '2026-12-14', end: '2026-12-18' }, t), 'progress');
  assert.equal(barState(a, { start: '2026-12-17', end: '2026-12-18' }, t), 'notstarted');
  assert.equal(barState(a, { start: '2026-12-17', end: '2026-12-18', done: true }, t), 'complete');
  assert.equal(barState(job('a', { status: 'design' }), { start: '2026-12-01', end: '2026-12-10' }, t), 'notstarted');
});

test('old Gantt app projects resolve like the old app drew them', () => {
  const old = [
    { id: 1, start: '2026-10-08', end: '2026-10-27', status: 'Not Started', dependsOn: null },
    { id: 2, start: '2026-10-08', end: '2026-10-09', status: 'Not Started', dependsOn: 1, dependsOnType: 'finish' }, // stale dates
    { id: 3, start: '2026-01-01', end: '2026-01-02', status: 'Not Started', dependsOn: 2, dependsOnType: 'finish' },
  ];
  const r = resolveOldGantt(old);
  assert.deepEqual([r[0].start, r[0].end], ['2026-10-08', '2026-10-27']);
  assert.deepEqual([r[1].start, r[1].end], ['2026-10-28', '2026-10-29']);
  assert.deepEqual([r[2].start, r[2].end], ['2026-10-30', '2026-11-02']); // 2 working days, over a weekend
});

test('a job with one estimate and no phase hours: sized from it, split evenly, and kept in proportion when stretched', () => {
  const a = job('a');
  const j = { ...a, estMinutes: 30 * 60, phases: a.phases.map((p) => ({ ...p, estMinutes: 0 })) };
  assert.equal(daysFromEstimate(j, 6), 5);
  const first = spreadPhases(j, '2026-12-14', '2026-12-21').filter((p) => p.start); // 6 working days, 3 phases
  assert.deepEqual(first.map((p) => workdaysBetween(p.start, p.end)), [2, 2, 2]);
  const dated = { ...j, phases: j.phases.map((p) => ({ 1: { ...p, start: '2026-12-14', end: '2026-12-14' }, 2: { ...p, start: '2026-12-15', end: '2026-12-17' }, 10: { ...p, start: '2026-12-18', end: '2026-12-18' } }[p.n] || p)) };
  const twice = spreadPhases(dated, '2026-12-14', '2026-12-25').filter((p) => p.start); // 5 days become 10
  assert.deepEqual(twice.map((p) => workdaysBetween(p.start, p.end)), [2, 6, 2]);
});

test('the timeline reaches past every job, today and the day being looked at', () => {
  const spans = [{ start: '2026-03-30', end: '2026-04-10' }, { start: '2027-04-05', end: '2027-05-01' }];
  const r = timelineRange(spans, { today: '2026-12-24', pad: 120 });
  assert.ok(r.from <= addDays('2026-03-30', -120) && r.to >= addDays('2027-05-01', 120));
  assert.equal(r.from, weekStart(r.from));
  const far = timelineRange(spans, { today: '2026-12-24', at: '2031-01-01', pad: 120 });
  assert.ok(far.to >= addDays('2031-01-01', 120));
});

test('the timeline keeps what it has grown to, and a mistyped year does not stretch it', () => {
  const base = timelineRange([], { today: '2026-12-24', pad: 30 });
  const grown = timelineRange([], { today: '2026-12-24', pad: 30, reach: { from: addDays(base.from, -70), to: addDays(base.to, 30) } });
  assert.equal(grown.from, addDays(base.from, -70));
  assert.equal(grown.to, addDays(base.to, 30));
  assert.deepEqual(timelineRange([{ start: '2206-01-01', end: '2206-02-01' }], { today: '2026-12-24', pad: 30 }), base);
});

test('Jobs list order matches the Schedule: by start, a client\'s jobs together, not yet placed last', () => {
  const j = (id, clientId, status, start, order) => ({ id, clientId, status, plan: start ? { start, end: '2027-12-31', order } : null });
  const jobs = [
    j('late', 'ann', 'production', '2027-03-01'), j('unplaced', 'cy', 'design'), j('tie2', 'bob', 'design', '2027-02-01', 2),
    j('first', 'ann', 'in-progress', '2027-01-04'), j('tie1', 'cy', 'production', '2027-02-01', 1),
    j('bid', 'bob', 'quoted', '2026-12-01'), j('done', 'bob', 'closed', '2020-01-01'),
  ];
  assert.deepEqual(scheduleOrder(jobs, (x) => x.clientId), ['first', 'late', 'tie1', 'tie2', 'unplaced']);
});
