// Preliminaries and Close-out aren't billed, and time on phases that aren't billed never counts as job labor: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUnbilledPhase, markUnbilled, renamePhase } from '../app/js/lib/phases.js';
import { normaliseJob } from '../app/js/lib/job-lists.js';
import { STARTER_PHASES, phasesFromTemplate } from '../app/js/data/template.js';
import { jobActuals, jobProfit, marginByWeek, shopRateReport, phaseActuals } from '../app/js/lib/profit.js';
import { isBilled, summarise } from '../app/js/lib/time.js';

// Order 100: 5 h on the bench, half an hour each side of it.
const stored = { id: 'o100', status: 'closed', endDate: '2026-11-30', quoteCents: 68000, estMinutes: 300, materialsEstimateCents: 20000, phaseHours: true,
  phases: [{ n: 0, name: 'Preliminaries', billable: false, estMinutes: 30 }, { n: 1, name: 'Build Panels', estMinutes: 300 }, { n: 2, name: 'Close Out', estMinutes: 30 }] };
const job = normaliseJob(stored);
const settings = { shopRateCents: 7500, amberBand: 0.1 };
const te = (phase, minutes) => ({ jobId: 'o100', phase, minutes, date: '2026-11-20' });
const entries = [te(1, 300), te(0, 30), te(2, 45), { jobId: null, overhead: 'admin', minutes: 60, date: '2026-11-20' }];

test('Preliminaries and Close-out are known by name, however they are spelled', () => {
  for (const n of ['Preliminaries', 'preliminary', 'Prelims', 'Close Out', 'Closeout', 'close-out', ' Close out ']) assert.equal(isUnbilledPhase(n), true, n);
  for (const n of ['Close', 'Close out panels', 'Preliminary sanding', 'Finishing', '', null]) assert.equal(isUnbilledPhase(n), false, String(n));
  assert.equal(job.phases[2].billable, false);
  assert.equal(stored.phases[2].billable, undefined); // reading never changes the stored job
  assert.equal(phasesFromTemplate(STARTER_PHASES).at(-1).billable, false);
  assert.deepEqual(STARTER_PHASES.filter((p) => p.billable === false).map((p) => p.name), ['Lead and design', 'Preliminaries', 'Close-out']);
  const same = [{ n: 1, name: 'Boxes' }];
  assert.equal(markUnbilled(same), same);
});

test('the mark follows a rename in and out, but phase 0 keeps its own', () => {
  const p = { n: 4, name: '', billable: true };
  renamePhase(p, 'Closeout'); assert.equal(p.billable, false);
  renamePhase(p, 'Closeout panels'); assert.equal(p.billable, true);
  const pre = { n: 0, name: 'Preliminaries', billable: false };
  renamePhase(pre, 'Prelims'); assert.equal(pre.billable, false);
});

test('time on phases that are not billed stays out of hours, labor, rate and margin', () => {
  const a = jobActuals(job, { timeEntries: entries });
  assert.deepEqual([a.minutes, a.unbilledMinutes], [300, 75]);
  const p = jobProfit(job, a, settings);
  assert.deepEqual([p.laborCents, p.unbilledMinutes, p.projectedRate], [37500, 75, 13600]); // complete: $680 over the 5 h worked
  assert.equal(marginByWeek(job, { timeEntries: entries }, settings).weeks[0].minutes, 300);
  assert.deepEqual(phaseActuals(job, entries).map((r) => r.minutes), [30, 300, 45]); // still shown on its phase
});

test('it counts as overhead in the week and the shop rate report', () => {
  const billed = (t) => isBilled(t, t.jobId ? job : null);
  const s = summarise(entries, Date.now(), billed);
  assert.deepEqual([s.jobMinutes, s.overheadMinutes, s.byOverhead.get('shallow-work')], [300, 135, 75]);
  const r = shopRateReport({ jobs: [{ job, actuals: jobActuals(job, { timeEntries: entries }) }], entries, settings, billed });
  assert.deepEqual([r.billed.jobMinutes, r.billed.allMinutes], [300, 435]);
});

test('an old job with its whole estimate on Preliminaries keeps it as the job estimate', () => {
  const old = { quoteCents: 276500, phases: [{ n: 1, name: 'Preliminaries', estMinutes: 1920 }, { n: 2, name: 'Boxes', estMinutes: 0 }] };
  assert.equal(jobProfit(normaliseJob(old), {}, settings).estMinutes, 1920);
  const mixed = { ...old, phases: [old.phases[0], { n: 2, name: 'Boxes', estMinutes: 600 }] };
  assert.equal(jobProfit(normaliseJob(mixed), {}, settings).estMinutes, 600);
  assert.equal(normaliseJob({ phases: [{ n: 1, name: 'Boxes' }] }).estMinutes, undefined);
});
