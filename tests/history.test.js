// Item purchase/use history and Airtable Job Order label matching: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { purchaseRows, useRows, jobCount, jobMatcher, splitLabel, words, isHistory, airtableUses, useCostCents, useAsJobCost, editEntryMove, countedSince } from '../app/js/lib/history.js';
import { jobActuals } from '../app/js/lib/profit.js';

const clients = [
  { id: 'c1', name: 'Walter Katz' },
  { id: 'c2', name: 'Adona Corporation', contactName: 'Paul Lemanski' },
  { id: 'c3', name: 'Dale Williams' },
  { id: 'c4', name: 'Lisa Gardner' },
  { id: 'c5', name: 'Adam Rote' },
];
const jobs = [
  { id: 'j1', clientId: 'c1', name: 'Pantry', startDate: '2020-07-13' },
  { id: 'j2', clientId: 'c1', name: 'Craft Room Table/Cubby Organizer', startDate: '2020-11-16' },
  { id: 'j3', clientId: 'c2', name: 'Platforms', number: 35, startDate: '2019-08-02' },
  { id: 'j4', clientId: 'c2', name: 'BPO Batch 1', number: 54, startDate: '2021-03-01' },
  { id: 'j5', clientId: 'c2', name: 'BPO Batch 2', number: 54, startDate: '2021-03-01' },
  { id: 'j6', clientId: 'c3', name: 'Laundry Cabinets', startDate: '2018-07-13' },
  { id: 'j7', clientId: 'c4', name: 'Kitchen', startDate: '2024-01-10' },
  { id: 'j8', clientId: 'c5', name: 'CNC Services 2019', startDate: '2019-01-01' },
  { id: 'j9', clientId: 'c5', name: 'Stars', startDate: '2018-06-19' },
];
const match = jobMatcher(jobs, clients);

test('splitLabel and words', () => {
  assert.deepEqual(splitLabel('Walter Katz - Pantry'), { who: 'Walter Katz', what: 'Pantry' });
  assert.deepEqual(splitLabel('Victoria Skripchenko › Job 01 White Oak Vanity (Etsy)'), { who: 'Victoria Skripchenko', what: 'Job 01 White Oak Vanity (Etsy)' });
  assert.deepEqual(splitLabel('Adona - Job 050 - Batch 1'), { who: 'Adona', what: 'Job 050 Batch 1' });
  assert.deepEqual(words('Carol & Bill Haley'), ['carol', 'bill', 'haley']);
  assert.deepEqual(words('Corner Cabinets'), ['corner', 'cabinet']);
});

test('links a client and job name', () => {
  assert.equal(match('Walter Katz - Pantry', '2020-10-31T12:00:00Z'), 'j1');
  assert.equal(match('Walter Katz - Cubby Organizer'), 'j2');
});

test('links Adona jobs by number and batch', () => {
  assert.equal(match('Adona - Job 035'), 'j3');
  assert.equal(match('Adona - Job 054 - Batch 2'), 'j5');
  assert.equal(match('Adona - Job 099'), null);
});

test('forgives a small spelling slip in the client name', () => {
  assert.equal(match('Lisa Gardener - Kitchen'), 'j7');
  assert.equal(match('Lisa Garden - Kitchen'), null);
});

test('does not link on a shared surname alone', () => {
  // Dale Williams has "Laundry Cabinets", but this is a different Williams household.
  assert.equal(match('Jan and Brady Williams - Corner Cabinets'), null);
  // Same first name, different family.
  assert.equal(match('Walter Smith - Pantry'), null);
});

test('leaves vague labels unlinked', () => {
  assert.equal(match('Adam Rote - Order 08202019'), null);
  assert.equal(match('Workshop - Maintenance'), null);
  assert.equal(match(''), null);
});

test('purchaseRows mixes hub receipts and Airtable purchases, newest first', () => {
  const rows = purchaseRows([
    { id: 'a', kind: 'history-buy', qty: 5, at: '2023-11-12T12:00:00Z', poNumber: '51488', supplier: 'Target Coatings' },
    { id: 'b', kind: 'receive', qty: 2, at: '2026-12-01T10:00:00Z', poNumber: 'PO-0003', supplier: 'Target Coatings', unitCostCents: 7350 },
    { id: 'c', kind: 'pull', qty: -1, at: '2026-12-05T10:00:00Z' },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ['b', 'a']);
  assert.equal(rows[0].unitCostCents, 7350);
  assert.equal(rows[1].unitCostCents, null);
  assert.equal(rows[1].source, 'airtable');
});

test('useRows nets returns and links Airtable labels', () => {
  const rows = useRows([
    { id: 'p1', kind: 'pull', jobId: 'jX', qty: -5, at: '2026-12-02T10:00:00Z', unitCostCents: 4600 },
    { id: 'r1', kind: 'return', returnOf: 'p1', jobId: 'jX', qty: 2, at: '2026-12-03T10:00:00Z' },
    { id: 'p2', kind: 'pull', jobId: 'jY', qty: -1, at: '2026-12-04T10:00:00Z' },
    { id: 'r2', kind: 'return', returnOf: 'p2', jobId: 'jY', qty: 1, at: '2026-12-04T11:00:00Z' },
    { id: 'h1', kind: 'history-use', qty: -3, at: '2020-10-31T12:00:00Z', jobLabel: 'Walter Katz - Pantry', note: 'CNC parts' },
    { id: 'h2', kind: 'history-use', qty: -1, at: '2022-01-01T12:00:00Z', jobLabel: 'Workshop - Maintenance' },
  ], match);
  assert.deepEqual(rows.map((r) => [r.id, r.qty, r.jobId]), [['p1', 3, 'jX'], ['h2', 1, null], ['h1', 3, 'j1']]);
  assert.equal(rows[2].note, 'CNC parts');
  assert.equal(jobCount(rows), 3);
});

test('history moves are recognised', () => {
  assert.equal(isHistory({ kind: 'history-use' }), true);
  assert.equal(isHistory({ kind: 'pull' }), false);
});

test('counting an Airtable use in a job\'s cost adds to materials and leaves stock moves alone', () => {
  const move = { id: 'h9', kind: 'history-use', itemId: 'mdf', qty: -2, unit: 'sh', at: '2026-10-08T12:00:00Z', jobLabel: 'Adona - Job 099' };
  const item = { id: 'mdf', name: '3/4 MDF', avgCostCents: 6259, unit: 'sh' };
  const cost = useAsJobCost(move, item, 'o99');
  assert.equal(cost.amountCents, 12518);
  assert.equal(cost.date, '2026-10-08');
  assert.equal(cost.description, '3/4 MDF, 2 sh');
  assert.equal(jobActuals({ id: 'o99' }, { stockMoves: [move] }).materialsCents, 0);
  assert.equal(jobActuals({ id: 'o99' }, { stockMoves: [move], jobCosts: [cost] }).materialsCents, 12518);
  assert.equal(useCostCents(move, { name: 'No price' }), null);
  assert.equal(useAsJobCost(move, { name: 'No price' }, 'o99').amountCents, 0);
});

test('a counted Airtable use stays with its job and never shows on two', () => {
  const moves = [{ id: 'h2', kind: 'history-use', qty: -1, at: '2026-10-09', jobLabel: 'x' }, { id: 'h1', kind: 'history-use', qty: -1, at: '2026-10-08', jobLabel: 'x' }, { id: 'p', kind: 'pull', qty: -1, jobId: 'a' }];
  const matchJob = () => 'b';
  const costs = [{ id: 'c1', historyId: 'h1', jobId: 'a' }, { id: 'c2', jobId: 'a' }];
  assert.deepEqual(airtableUses(moves, 'b', { matchJob }).map((u) => u.move.id), ['h1', 'h2']);
  assert.deepEqual(airtableUses(moves, 'b', { matchJob, costs }).map((u) => u.move.id), ['h2']);
  assert.deepEqual(airtableUses(moves, 'a', { matchJob, costs }).map((u) => [u.move.id, u.cost.id]), [['h1', 'c1']]);
});

test('correcting an entry changes only what was edited, and says what it does to the count', () => {
  const use = { id: 'h', kind: 'history-use', qty: -14, at: '2026-11-17T12:00:00.000Z', jobLabel: 'x', note: '' };
  assert.deepEqual(editEntryMove(use, { qty: 8, note: '' }), { patch: { qty: -8 }, diff: 6 });
  assert.deepEqual(editEntryMove(use, { qty: 14, note: 'Upper doors' }), { patch: { note: 'Upper doors' }, diff: 0 });
  const buy = { id: 'b', kind: 'history-buy', qty: 50, poNumber: '7', supplier: 'Hafele' };
  assert.deepEqual(editEntryMove(buy, { qty: 60, poNumber: '8', supplier: 'Hafele' }), { patch: { qty: 60, poNumber: '8' }, diff: 10 });
  assert.equal(editEntryMove({ kind: 'pull', qty: -0.3 }, { qty: 0.1 }).diff, 0.2);
});

test('a count made after an entry means the count on hand already takes it in', () => {
  const count = { kind: 'count', at: '2026-12-20T12:00:00Z' };
  assert.equal(countedSince({ kind: 'history-use', at: '2026-11-17T12:00:00Z' }, []), false);
  assert.equal(countedSince({ kind: 'history-use', at: '2026-11-17T12:00:00Z' }, [count]), true);
  assert.equal(countedSince({ kind: 'pull', at: '2026-12-22T12:00:00Z' }, [count]), false);
});
