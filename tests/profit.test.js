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
