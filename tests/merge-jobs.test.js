// Merging jobs, and change orders: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMerge, mergePhases } from '../app/js/lib/merge-jobs.js';
import { withChangeOrders, changeOrderTotals, originalQuote, quoteFromOriginal, jobActuals, jobProfit } from '../app/js/lib/profit.js';
import { jobMatcher } from '../app/js/lib/history.js';
import { jobNames } from '../app/js/lib/job-lists.js';

const ph = (n, name, extra = {}) => ({ n, name, on: true, billable: true, estMinutes: 0, steps: [], ...extra });
const builtIn = { id: 'b', clientId: 'c', name: 'Bedroom Built-In', status: 'in-progress', quoteCents: 826000, materialsEstimateCents: 200000, estMinutes: 4800, notes: 'Paint: Alabaster',
  phases: [ph(1, 'Preliminaries', { billable: false, steps: ['Order materials'] }), ph(2, 'Cabinet boxes', { estMinutes: 600, steps: ['Cut parts'] }), ph(3, 'Closeout', { billable: false, steps: ['Invoice'] })] };
const stands = { id: 'n', clientId: 'c', name: 'Nightstands/Footboard', status: 'in-progress', quoteCents: 460000, materialsEstimateCents: 50000, estMinutes: 3000, notes: 'Walnut',
  phases: [ph(1, 'Preliminaries', { billable: false, steps: ['Order materials', 'Pick veneer'] }), ph(2, 'Drawers', { steps: ['Dovetails'] }), ph(3, 'Cabinet Boxes', { estMinutes: 120, steps: ['Glue up'] }), ph(4, 'Closeout', { billable: false, steps: ['Invoice'] })] };
const op = (r, coll, id) => r.ops.find((o) => o.coll === coll && o.id === id);

test('quotes and estimates add up, and the other job goes', () => {
  const r = planMerge({ keep: builtIn, from: stands, jobs: [builtIn, stands] });
  assert.equal(r.job.quoteCents, 1286000);
  assert.equal(r.job.materialsEstimateCents, 250000);
  assert.equal(r.job.estMinutes, 7800);
  assert.equal(r.job.notes, 'Paint: Alabaster\n\nFrom Nightstands/Footboard:\nWalnut');
  assert.deepEqual(r.job.mergedFrom.map((m) => [m.id, m.name, m.quoteCents]), [['n', 'Nightstands/Footboard', 460000]]);
  assert.equal(op(r, 'jobs', 'n').type, 'delete');
  assert.equal(r.ops.at(-1).type, 'delete');
  assert.ok(!JSON.stringify(op(r, 'jobs', 'b')).includes('undefined'));
  for (const v of Object.values(op(r, 'jobs', 'b').data)) assert.notEqual(v, undefined); // Firestore refuses those
  assert.equal(planMerge({ keep: builtIn, from: { ...stands, quoteCents: null } }).job.quoteCents, 826000);
  assert.equal(planMerge({ keep: { ...builtIn, quoteCents: null }, from: { ...stands, quoteCents: null } }).job.quoteCents, null);
});

test('phases with the same name become one, others keep their place', () => {
  const r = planMerge({ keep: builtIn, from: stands });
  assert.deepEqual(r.job.phases.map((p) => [p.n, p.name]), [[1, 'Preliminaries'], [4, 'Drawers'], [2, 'Cabinet boxes'], [3, 'Closeout']]);
  assert.deepEqual(r.added, ['Drawers']);
  const p = (n) => r.job.phases.find((x) => x.n === n);
  assert.equal(p(2).estMinutes, 720);
  assert.deepEqual(p(2).steps, ['Cut parts', 'Glue up']);
  assert.deepEqual(p(1).steps, ['Order materials', 'Order materials (Nightstands/Footboard)', 'Pick veneer']);
  // Nothing in common: new ones go before Close-out, with numbers nothing has used.
  const m = mergePhases(builtIn.phases, [ph(1, 'Veneer'), ph(2, 'Never used', { on: false })], { used: [9] });
  assert.deepEqual(m.phases.map((x) => [x.n, x.name]), [[1, 'Preliminaries'], [2, 'Cabinet boxes'], [10, 'Veneer'], [3, 'Closeout']]);
});

test('everything recorded moves, onto the right phase', () => {
  const theirs = {
    timeEntries: [{ id: 't1', jobId: 'n', phase: 3, minutes: 60 }, { id: 't2', jobId: 'n', phase: null, minutes: 30 }, { id: 't3', jobId: 'n', phase: 7, minutes: 15 }, { id: 't4', jobId: 'n', phase: 1, minutes: 45 }],
    leadEntries: [{ id: 'l1', jobId: null, aboutJobId: 'n', minutes: 20 }],
    stockMoves: [{ id: 'm1', jobId: 'n', phase: 3, qty: -2, unitCostCents: 5000 }], jobCosts: [{ id: 'c1', jobId: 'n', phase: null, amountCents: 1000 }],
    tasks: [{ id: 'k1', jobId: 'n', phase: 1, title: 'Order materials' }, { id: 'k2', jobId: 'n', phase: 2, title: 'Dovetails' }],
    blocks: [{ id: 'x1', jobId: 'n', phase: 2, title: 'Nightstands/Footboard' }], deliveries: [{ id: 'd1', jobId: 'n' }],
  };
  const r = planMerge({ keep: builtIn, from: stands, name: 'Bedroom', theirs, myBlocks: [{ id: 'x2', title: 'Bedroom Built-In' }, { id: 'x3', title: 'Site visit' }], jobMap: { a: 'n', z: 'q' } });
  assert.deepEqual(['t1', 't2', 't3', 't4'].map((id) => op(r, 'timeEntries', id).data), [{ jobId: 'b', phase: 2 }, { jobId: 'b' }, { jobId: 'b', phase: null }, { jobId: 'b', phase: 1 }]);
  assert.deepEqual(op(r, 'timeEntries', 'l1').data, { aboutJobId: 'b' });
  assert.deepEqual(op(r, 'tasks', 'k1').data, { jobId: 'b', phase: 1, title: 'Order materials (Nightstands/Footboard)' });
  assert.deepEqual(op(r, 'tasks', 'k2').data, { jobId: 'b', phase: 4 });
  assert.equal(r.renamed, 1);
  assert.deepEqual(op(r, 'blocks', 'x1').data, { jobId: 'b', phase: 4, title: 'Bedroom' });
  assert.equal(op(r, 'blocks', 'x2').data.title, 'Bedroom');
  assert.equal(op(r, 'blocks', 'x3'), undefined);
  assert.equal(op(r, 'deliveries', 'd1').data.jobId, 'b');
  assert.deepEqual(op(r, 'settings', 'main').data.tsheetsJobMap, { a: 'b', z: 'q' });
  // Money after the merge is the two jobs' money added up; Preliminaries stays unbilled.
  const a = jobActuals(r.job, r.records);
  assert.deepEqual([a.minutes, a.unbilledMinutes, a.materialsCents], [105, 45, 11000]);
  assert.equal(jobProfit(r.job, a).runningProfitCents, 1286000 - 13125 - 11000);
  assert.equal(new Set(r.ops.map((o) => `${o.coll}/${o.id}`)).size, r.ops.length); // one write per record, so undo is exact
});

test('the Schedule keeps the staying job\'s dates, or takes the other\'s when it has none', () => {
  const d = (start, end, after = null) => ({ start, end, after, afterType: 'finish' });
  const k = { ...builtIn, plan: d('2026-12-07', '2027-01-08', 'n') };
  const f = { ...stands, plan: d('2026-12-14', '2026-12-31') };
  const next = { id: 'z', name: 'Pantry', plan: d('2027-01-04', '2027-01-15', 'n') };
  const r = planMerge({ keep: k, from: f, jobs: [k, f, next] });
  assert.equal(r.schedule, 'keep');
  assert.deepEqual(r.job.plan, d('2026-12-07', '2027-01-08'));
  assert.deepEqual(op(r, 'jobs', 'z').data.plan, d('2027-01-04', '2027-01-15'));
  assert.deepEqual(r.unlinked, ['Pantry']);
  const dated = { ...stands, phases: [ph(2, 'Drawers', { start: '2026-12-14', end: '2026-12-18' })] };
  assert.equal(planMerge({ keep: k, from: dated }).job.phases.find((p) => p.name === 'Drawers').start, undefined);
  const s = planMerge({ keep: builtIn, from: f, jobs: [builtIn, f, next] });
  assert.equal(s.schedule, 'from');
  assert.equal(s.job.plan.start, '2026-12-14');
  assert.equal(op(s, 'jobs', 'z').data.plan.after, 'b');
});

test('a merged job still answers to both names', () => {
  const r = planMerge({ keep: builtIn, from: stands, name: 'Master Suite' });
  assert.deepEqual(jobNames(r.job), ['Master Suite', 'Bedroom Built-In', 'Nightstands/Footboard']);
  const match = jobMatcher([r.job, { id: 't', clientId: 'c', name: 'Ceiling Tray' }], [{ id: 'c', name: 'Nikki Vandenbord' }]);
  assert.equal(match('Nikki Vandenbord - Nightstands'), 'b');
  assert.equal(match('Nikki Vandenbord - Bedroom Built-In'), 'b');
  assert.equal(match('Nikki Vandenbord - Ceiling Tray'), 't');
});

test('change orders are part of the quote, and the original stays known', () => {
  const list = [{ id: '1', amountCents: 60000, estMinutes: 240, materialsCents: 12000 }, { id: '2', amountCents: -15000 }];
  const j = { ...builtIn, ...withChangeOrders(builtIn, list) };
  assert.deepEqual([j.quoteCents, j.estMinutes, j.materialsEstimateCents], [871000, 5040, 212000]);
  assert.equal(originalQuote(j), 826000);
  assert.equal(quoteFromOriginal(j, 900000), 945000);
  assert.deepEqual(changeOrderTotals(j), { count: 2, amountCents: 45000, estMinutes: 240, materialsCents: 12000 });
  assert.equal(jobProfit(j, { minutes: 0, materialsCents: 0 }).runningProfitCents, 871000);
  // Taking them all off puts every figure back.
  const back = { ...j, ...withChangeOrders(j, []) };
  assert.deepEqual([back.quoteCents, back.estMinutes, back.materialsEstimateCents], [826000, 4800, 200000]);
  // No quote yet: change orders alone aren't its price. They count once the original is in.
  const none = { ...builtIn, quoteCents: null, ...withChangeOrders({ ...builtIn, quoteCents: null }, list) };
  assert.equal(none.quoteCents, null);
  assert.equal(originalQuote(none), null);
  assert.equal(quoteFromOriginal(none, 100000), 145000);
  const m = planMerge({ keep: j, from: { ...stands, ...withChangeOrders(stands, [{ id: '3', amountCents: 5000 }]) } }).job;
  assert.deepEqual([m.quoteCents, originalQuote(m), m.changeOrders.length], [1336000, 1286000, 3]);
});
