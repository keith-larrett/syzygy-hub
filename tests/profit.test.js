// Profit maths: `npm test`. Numbers from design/data/sample-data.json where the design states them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobProfit, jobActuals, classify, quoteCheck, estimatedMinutes } from '../app/js/lib/profit.js';

const settings = { shopRateCents: 7500, amberBand: 0.1 };
const near = (a, b, eps = 1) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('Fireplace Surround: running profit and rate so far match the design', () => {
  // quote $6,200, 67.5 h, materials $1,310 -> running profit -$172.50, rate so far $72.44/h
  const job = { id: 'f', quoteCents: 620000, materialsEstimateCents: 150400, phases: [{ n: 1, on: true, estMinutes: 3600 }] };
  const p = jobProfit(job, { minutes: 4050, materialsCents: 131000 }, settings);
  assert.equal(p.laborCents, 506250);
  assert.equal(p.runningProfitCents, -17250);
  assert.equal(p.losing, true);
  near(p.rateSoFar, 7244.44);
  assert.equal(p.overEstimate, true);
  // Over the estimate, so remaining hours are 0 and projected uses actual hours: (6200 - 1504) / 67.5 = 69.57
  near(p.projectedRate, 6957.04);
  assert.equal(p.status, 'warn');
});

test('Mudroom: rate so far flatters an early job; projected rate drives the colour', () => {
  const job = { id: 'm', quoteCents: 980000, materialsEstimateCents: 196000, phases: [{ n: 1, on: true, estMinutes: 96 * 60 }] };
  const p = jobProfit(job, { minutes: 41.25 * 60, materialsCents: 214500 }, settings);
  assert.equal(p.runningProfitCents, 456125); // $4,561.25
  near(p.rateSoFar, 18557.58); // $185.58/h
  // Materials so far already exceed the estimate, so the projection uses actual materials: (9800 - 2145) / 96
  near(p.projectedRate, 7973.96);
  assert.equal(p.status, 'good');
});

test('Bedroom Built-In: below the amber band is bad', () => {
  const job = { id: 'b', quoteCents: 1240000, materialsEstimateCents: 544000, phases: [{ n: 1, on: true, estMinutes: 110 * 60 }] };
  const p = jobProfit(job, { minutes: 72.5 * 60, materialsCents: 386000 }, settings);
  assert.equal(p.runningProfitCents, 310250); // $3,102.50
  near(p.projectedRate, 6327.27); // $63.27/h
  assert.equal(p.status, 'bad');
  assert.equal(p.losing, false);
});

test('classify: thresholds at the shop rate and the amber band', () => {
  assert.equal(classify(7500, 7500, 0.1), 'good');
  assert.equal(classify(7499.6, 7500, 0.1), 'good'); // rounds to 7500
  assert.equal(classify(7499, 7500, 0.1), 'warn');
  assert.equal(classify(6750, 7500, 0.1), 'warn');
  assert.equal(classify(6749, 7500, 0.1), 'bad');
  assert.equal(classify(null), null);
});

test('estimated hours skip phases switched off and overhead phases', () => {
  const phases = [
    { n: 0, on: true, billable: false, estMinutes: 360 },
    { n: 1, on: true, estMinutes: 120 },
    { n: 5, on: false, estMinutes: 480 },
    { n: 6, estMinutes: 600 },
  ];
  assert.equal(estimatedMinutes({ phases }), 720);
});

test('a job with no hours and no estimate has no rate', () => {
  const p = jobProfit({ id: 'x', quoteCents: 100000, phases: [] }, { minutes: 0, materialsCents: 0 }, settings);
  assert.equal(p.rateSoFar, null);
  assert.equal(p.projectedRate, null);
  assert.equal(p.status, null);
  assert.equal(p.runningProfitCents, 100000);
});

test('a lead with no quote has no profit numbers', () => {
  const p = jobProfit({ id: 'x', quoteCents: null, phases: [{ n: 1, estMinutes: 60 }] }, { minutes: 0, materialsCents: 0 }, settings);
  assert.equal(p.runningProfitCents, null);
  assert.equal(p.projectedRate, null);
});

test('jobActuals adds legacy totals, time entries, stock pulls and job costs', () => {
  const job = { id: 'j1', legacy: { ownerMinutes: 600, materialsCents: 10000, hiredLaborCents: 5000 } };
  const a = jobActuals(job, {
    timeEntries: [
      { jobId: 'j1', start: '2027-01-04T08:00:00Z', end: '2027-01-04T10:30:00Z' },
      { jobId: 'other', start: '2027-01-04T08:00:00Z', end: '2027-01-04T09:00:00Z' },
      { jobId: 'j1', start: '2027-01-04T11:00:00Z' }, // still running: not counted
    ],
    stockMoves: [
      { jobId: 'j1', qty: -5, unitCostCents: 6840 }, // 5 sheets pulled
      { jobId: 'j1', qty: 1, unitCostCents: 6840 }, // 1 returned
    ],
    jobCosts: [{ jobId: 'j1', amountCents: 45000 }], // Roberts Refinishing
  });
  assert.equal(a.minutes, 750);
  assert.equal(a.stockCents, 27360);
  assert.equal(a.otherCents, 60000);
  assert.equal(a.materialsCents, 87360);
});

test('quote check on New job: Pantry Built-In at $8,400', () => {
  // 86 billable hours, $1,900 materials -> (8400 - 1900) / 86 = $75.58/h, on rate
  const phases = [{ n: 0, billable: false, estMinutes: 360 }, { n: 1, estMinutes: 86 * 60 }];
  const c = quoteCheck({ quoteCents: 840000, materialsEstimateCents: 190000, phases }, settings);
  assert.equal(c.estMinutes, 86 * 60);
  assert.equal(c.laborCents, 645000);
  assert.equal(c.marginCents, 5000);
  near(c.rate, 7558.14);
  assert.equal(c.status, 'good');
});

// ---------- Phase 3: time entries, phases, margin by week, shop rate ----------
import { phaseActuals, marginByWeek, shopRateReport, effectiveRate, rateForTarget } from '../app/js/lib/profit.js';

test('time entries feed job actuals, overhead never does', () => {
  const job = { id: 'j', quoteCents: 100000, phases: [] };
  const a = jobActuals(job, { timeEntries: [
    { jobId: 'j', minutes: 120 }, { jobId: 'j', start: '2026-12-11T12:00:00Z', end: '2026-12-11T13:30:00Z' },
    { jobId: null, overhead: 'shallow-work', aboutJobId: 'j', minutes: 300 }, { jobId: 'k', minutes: 60 },
  ] });
  assert.equal(a.minutes, 210);
});

test('hours by phase: estimate vs actual, lead and design from overhead', () => {
  const job = { id: 'j', phases: [
    { n: 0, name: 'Lead and design', billable: false, estMinutes: 0 },
    { n: 4, name: 'Doors', estMinutes: 480 },
    { n: 6, name: 'Moldings', on: false, estMinutes: 120 },
  ] };
  const rows = phaseActuals(job, [
    { jobId: 'j', phase: 4, minutes: 1560 },
    { jobId: 'j', phase: null, minutes: 30 },
    { jobId: 'j', phase: 9, minutes: 15 }, // phase not on this job -> No phase
    { jobId: null, aboutJobId: 'j', minutes: 90 },
  ]);
  assert.deepEqual(rows.map((r) => [r.n, r.minutes, r.estMinutes, r.overMinutes]), [[0, 90, 0, 0], [4, 1560, 480, 1080], [6, 0, 0, 0], [null, 45, 0, 0]]);
});

test('remaining margin by week', () => {
  const job = { id: 'j', quoteCents: 620000, materialsEstimateCents: 100000, phases: [{ n: 2, estMinutes: 3600 }] };
  const { weeks, plannedEndCents } = marginByWeek(job, {
    timeEntries: [{ jobId: 'j', date: '2026-10-26', minutes: 375 }, { jobId: 'j', date: '2026-10-28', minutes: 360 }, { jobId: 'j', date: '2026-11-10', minutes: 60 }],
    stockMoves: [{ jobId: 'j', at: '2026-10-28T15:00:00Z', qty: -12, unitCostCents: 983.33 }],
    jobCosts: [{ jobId: 'j', date: '2026-11-03', amountCents: 5000 }],
  }, { shopRateCents: 7500 });
  assert.equal(plannedEndCents, 620000 - 450000 - 100000);
  assert.deepEqual(weeks.map((w) => w.week), ['2026-10-26', '2026-11-02', '2026-11-09']);
  assert.equal(weeks[0].weekCostCents, 91875 + 11800);
  assert.equal(weeks[0].remainingCents, 620000 - 91875 - 11800);
  assert.equal(weeks[2].remainingCents, 620000 - 99375 - 16800);
  assert.equal(weeks[2].planned, plannedEndCents);
});

test('shop rate report: pooled rate, by type, overrun, billed share and overhead', () => {
  const mk = (id, type, quote, mat, minutes, end, phases = []) => ({ job: { id, jobType: type, status: 'closed', quoteCents: quote, endDate: end }, actuals: { minutes, materialsCents: mat }, phases });
  const r = shopRateReport({
    jobs: [
      mk('a', 'deep-m', 1000000, 200000, 600 * 10, '2026-05-01', [{ n: 4, name: 'Doors', billable: true, estMinutes: 480, minutes: 660 }]), // $80/h
      mk('b', 'career', 600000, 100000, 60 * 70, '2026-08-01', [{ n: 4, name: 'Doors', billable: true, estMinutes: 480, minutes: 1560 }]), // $71.43/h
      mk('c', 'deep-m', 300000, 0, 0, '2026-09-01'), // no hours: skipped
      { job: { id: 'd', type: 'Built-ins', status: 'closed', quoteCents: null, endDate: '2026-09-01' }, actuals: { minutes: 600, materialsCents: 0 } },
      mk('e', 'deep-m', 500000, 0, 600, '2025-01-01'), // outside range
      { job: { id: 'f', type: 'Built-ins', status: 'in-progress', quoteCents: 500000 }, actuals: { minutes: 600, materialsCents: 0 } },
    ],
    entries: [
      { date: '2026-03-01', jobId: 'a', minutes: 640 },
      { date: '2026-03-01', overhead: 'shallow-work', minutes: 240 },
      { date: '2026-03-02', overhead: 'workshop-maintenance', minutes: 120 },
      { date: '2025-12-31', overhead: 'shallow-work', minutes: 999 },
    ],
    from: '2026-01-01', to: '2026-12-31', settings: { shopRateCents: 7500, amberBand: 0.1 },
  });
  assert.equal(r.jobs.length, 2);
  assert.equal(r.missingQuote, 1);
  near(r.average, (800000 + 500000) / 170 * 1);
  assert.equal(r.status, 'good');
  assert.deepEqual(r.byType.map((t) => [t.type, t.status]), [['$$', 'good'], ['★ Career Capital', 'warn']]);
  assert.equal(r.overrun[0].name, 'Doors');
  near(r.overrun[0].ratio, (2220 - 960) / 960, 0.001);
  assert.equal(r.billed.share, 0.64);
  near(r.overhead.share, 0.36, 0.0001);
  assert.equal(r.overhead.byCategory[0].id, 'shallow-work');
  near(r.perHourWorked, r.average * 0.64, 0.01);
  near(rateForTarget(5000, 0.64), 7812.5, 0.01);
  assert.equal(effectiveRate({ quoteCents: null }, { minutes: 60 }), null);
});

test('overrun ignores jobs whose hours were not clocked by phase', () => {
  const r = shopRateReport({ jobs: [{ job: { id: 'a', type: 'X', status: 'closed', quoteCents: 100000, endDate: '2026-02-01' }, actuals: { minutes: 600, materialsCents: 0 }, phases: [{ n: 2, name: 'Boxes', billable: true, estMinutes: 300, minutes: 0 }] }] });
  assert.equal(r.overrun.length, 0);
});

test('money uses the job\'s one estimate, never the phase hours, even when it is 0', () => {
  const phases = [{ n: 1, name: 'Prelim', estMinutes: 1920 }, { n: 2, name: 'Boxes', on: false, estMinutes: 600 }];
  assert.equal(jobProfit({ quoteCents: 276500, phases }, {}, settings).estMinutes, 1920);
  assert.equal(jobProfit({ quoteCents: 276500, estMinutes: 2400, phases }, {}, settings).estMinutes, 2400);
  assert.equal(quoteCheck({ quoteCents: 276500, estMinutes: 0, phases }, settings).estMinutes, 0);
  assert.deepEqual(phaseActuals({ id: 'x', estMinutes: 2400, phases }, []).map((r) => r.estMinutes), [1920, 0]); // still there to compare with
  assert.deepEqual(phaseActuals({ id: 'x', phases }, []).map((r) => r.estMinutes), [1920, 0]);
});

test('a complete job: final rate from actual hours and materials, never the estimates', () => {
  // Order 099: $459 quote, estimated 5 h and $100, took 4.25 h and two sheets of MDF at $62.59.
  const job = { id: 'o99', quoteCents: 45900, materialsEstimateCents: 10000, estMinutes: 300 };
  const actuals = { minutes: 255, materialsCents: 12518 };
  const p = jobProfit({ ...job, status: 'closed' }, actuals, settings);
  near(p.projectedRate, 7854.59);
  assert.equal(p.projectedRate, p.rateSoFar);
  assert.equal(p.status, 'good');
  assert.equal(p.runningProfitCents, 1507);
  assert.equal(p.noMaterials, false);
  near(jobProfit({ ...job, status: 'production' }, actuals, settings).projectedRate, 6676.4); // still projects while open
});

test('a complete job with no materials or hours entered says so instead of using the estimate', () => {
  const job = { id: 'o', status: 'closed', quoteCents: 45900, materialsEstimateCents: 10000, estMinutes: 300 };
  const p = jobProfit(job, { minutes: 255, materialsCents: 0 }, settings);
  near(p.projectedRate, 10800);
  assert.equal(p.noMaterials, true);
  assert.equal(jobProfit({ ...job, materialsEstimateCents: 0 }, { minutes: 255 }, settings).noMaterials, false);
  assert.equal(jobProfit({ ...job, status: 'production' }, { minutes: 255 }, settings).noMaterials, false);
  assert.equal(jobProfit(job, { minutes: 0, materialsCents: 0 }, settings).projectedRate, null);
});
