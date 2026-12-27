// Inventory costing maths: `npm test`. Numbers from design/screens/24-PurchasingLaptop.png where it shows them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  landLines, invoiceTotals, averageAfterReceipt, applyMove, pullQty, pullCostCents, isLow, isStale,
  suggestedOrderQty, jobStockSummary, nextPoNumber, stockValueCents, unitRound, isFullyReturned, compareItems } from '../app/js/lib/inventory.js';
import { jobActuals, jobProfit } from '../app/js/lib/profit.js';

// PO-0047 from the design: Certainly Wood invoice #88213, tax $77.43.
const po47 = [
  { qty: 10, invoiceUnitCents: 6910 }, // 3/4" maple plywood, A1
  { qty: 4, invoiceUnitCents: 5480 }, // 1/2" maple plywood, B2
  { qty: 2, invoiceUnitCents: 9800 }, // Rustic white oak veneer
];

test('Invoice totals match the receiving screen', () => {
  const t = invoiceTotals(po47, { taxCents: 7743 });
  assert.equal(t.subtotalCents, 110620); // $1,106.20
  assert.equal(t.totalCents, 118363);
});

test('Tax and freight are spread by line value and add up to the cent', () => {
  const landed = landLines(po47, { taxCents: 7743, freightCents: 4500 });
  const extras = landed.reduce((s, l) => s + l.extraCents, 0);
  assert.equal(extras, 7743 + 4500);
  // Line 1 is 691.00 / 1106.20 = 62.47% of the value, so it carries 62.47% of $122.43 = $76.47 (rounded share)
  assert.ok(Math.abs(landed[0].extraCents - 7647.6) <= 1);
  // Landed unit = 69.10 + 76.48 / 10 sheets ≈ $76.75
  assert.ok(Math.abs(landed[0].landedUnitCents - 7674.76) < 0.2, String(landed[0].landedUnitCents));
  // Every sheet's landed cost is above its invoice price by the same percentage (11.07%)
  for (const l of landed) assert.ok(Math.abs(l.landedUnitCents / l.invoiceUnitCents - 1.11067) < 0.0005);
});

test('No tax or freight: landed equals invoice price', () => {
  const landed = landLines(po47);
  assert.deepEqual(landed.map((l) => l.landedUnitCents), [6910, 5480, 9800]);
});

test('Extras with an all-zero invoice land on the first line rather than vanishing', () => {
  const landed = landLines([{ qty: 2, invoiceUnitCents: 0 }, { qty: 1, invoiceUnitCents: 0 }], { freightCents: 1000 });
  assert.equal(landed[0].extraCents, 1000);
  assert.equal(landed[0].landedUnitCents, 500);
});

test('Weighted average: 3 sheets at $68.40 plus 10 at $69.10 = $68.94', () => {
  assert.equal(averageAfterReceipt(3, 6840, 10, 6910), unitRound((3 * 6840 + 10 * 6910) / 13));
  assert.ok(Math.abs(averageAfterReceipt(3, 6840, 10, 6910) - 6893.85) < 0.01);
});

test('Weighted average starts fresh from empty or negative stock', () => {
  assert.equal(averageAfterReceipt(0, 6840, 5, 7000), 7000);
  assert.equal(averageAfterReceipt(-2, 6840, 5, 7000), 7000);
  assert.equal(averageAfterReceipt(4, null, 5, 7000), 7000);
});

test('Fractions of a cent survive in unit cost but not in totals', () => {
  // Tenso clips: 300 at $0.25 plus $8.01 tax -> 27.67¢ each
  const [l] = landLines([{ qty: 300, invoiceUnitCents: 25 }], { taxCents: 801 });
  assert.equal(l.landedUnitCents, 27.67);
  assert.equal(pullCostCents({ avgCostCents: 27.67 }, 7), 194); // 7 × 27.67¢ = $1.94
});

test('Only whole sheets are pulled: 2.5 used = 3 charged', () => {
  assert.equal(pullQty('sh', 2.5), 3);
  assert.equal(pullQty('sh', 3), 3);
  assert.equal(pullQty('ea', 0.2), 1);
  assert.equal(pullQty('gal', 0.375), 0.375);
  assert.equal(pullQty('sh', 0), 0);
  assert.equal(pullQty('sh', -1), 0);
});

test('Pull to job from the design: 5 × $68.40 = $342.00 and running profit drops by that', () => {
  const item = { id: 'mpl', unit: 'sh', onHand: 8, avgCostCents: 6840, lowAt: 6 };
  assert.equal(pullCostCents(item, 5), 34200);
  const after = applyMove(item, { kind: 'pull', qty: -5, unitCostCents: 6840 });
  assert.deepEqual(after, { onHand: 3, avgCostCents: 6840 });
  assert.equal(isLow({ ...item, ...after }), true);

  const job = { id: 'mud', quoteCents: 980000, materialsEstimateCents: 196000, phases: [{ n: 1, on: true, estMinutes: 5760 }], legacy: { ownerMinutes: 2475, materialsCents: 214500 } };
  const before = jobProfit(job, jobActuals(job, {}), {});
  const move = { jobId: 'mud', itemId: 'mpl', qty: -5, unitCostCents: 6840 };
  const now = jobProfit(job, jobActuals(job, { stockMoves: [move] }), {});
  assert.equal(before.runningProfitCents, 456125); // $4,561.25
  assert.equal(now.runningProfitCents, 421925); // $4,219.25
});

test('A pull keeps its cost even if the average later changes', () => {
  const job = { id: 'j' };
  const moves = [{ jobId: 'j', itemId: 'a', qty: -2, unitCostCents: 5000 }];
  // later receipt raises the item average; the job is untouched because the move stored its own cost
  assert.equal(jobActuals(job, { stockMoves: moves }).stockCents, 10000);
});

test('Returning stock re-averages at the cost it left at and credits the job', () => {
  const item = { onHand: 3, avgCostCents: 7000 };
  const after = applyMove(item, { kind: 'return', qty: 1, unitCostCents: 6000 });
  assert.equal(after.onHand, 4);
  assert.equal(after.avgCostCents, 6750);
  const sum = jobStockSummary([
    { itemId: 'a', qty: -3, unitCostCents: 6000 },
    { itemId: 'a', qty: 1, unitCostCents: 6000 },
  ]);
  assert.deepEqual(sum, [{ itemId: 'a', qty: 2, cents: 12000 }]);
});

test('Counts change quantity, never the average', () => {
  assert.deepEqual(applyMove({ onHand: 5, avgCostCents: 1234.5 }, { kind: 'count', qty: -2 }), { onHand: 3, avgCostCents: 1234.5 });
});

test('Quantities stay tidy: no floating point dust', () => {
  assert.equal(applyMove({ onHand: 0.1, avgCostCents: 100 }, { kind: 'count', qty: 0.2 }).onHand, 0.3);
});

test('Low and stale flags', () => {
  assert.equal(isLow({ onHand: 6, lowAt: 6 }), true);
  assert.equal(isLow({ onHand: 7, lowAt: 6 }), false);
  assert.equal(isLow({ onHand: 0 }), false); // no level set
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(isStale({ lastPurchaseAt: '2026-11-30' }, 90, now), false);
  assert.equal(isStale({ lastPurchaseAt: '2026-08-18' }, 90, now), true);
  assert.equal(isStale({}, 90, now), true);
});

test('Shopping list suggestion refills to twice the low level', () => {
  assert.equal(suggestedOrderQty({ unit: 'sh', onHand: 3, lowAt: 6 }), 9);
  assert.equal(suggestedOrderQty({ unit: 'sh', onHand: 30, lowAt: 6 }), 1);
  assert.equal(suggestedOrderQty({ unit: 'gal' }), 0.125);
});

test('Stock value ignores negative counts', () => {
  assert.equal(stockValueCents({ onHand: 3, avgCostCents: 6840 }), 20520);
  assert.equal(stockValueCents({ onHand: -2, avgCostCents: 6840 }), 0);
});

test('PO numbers count up', () => {
  assert.equal(nextPoNumber([]), 'PO-0001');
  assert.equal(nextPoNumber(['PO-0046', 'PO-0009', undefined]), 'PO-0047');
});

test('a pull can be removed only once all of it has gone back', () => {
  const pull = { id: 'p', kind: 'pull', qty: -2 };
  const back = (qty, returnOf = 'p') => ({ kind: 'return', qty, returnOf });
  assert.equal(isFullyReturned(pull, [back(2)]), true);
  assert.equal(isFullyReturned(pull, [back(1), back(1)]), true);
  assert.equal(isFullyReturned({ ...pull, qty: -0.3 }, [back(0.1), back(0.2)]), true);
  assert.equal(isFullyReturned(pull, [back(1)]), false);
  assert.equal(isFullyReturned(pull, [back(2, 'other')]), false);
  assert.equal(isFullyReturned(pull, []), false);
});

test('sorting by a heading', () => {
  const it = (name, extra = {}) => ({ name, onHand: 0, lowAt: null, avgCostCents: null, lastPriceCents: null, ...extra });
  const names = (list, ...args) => [...list].sort(compareItems(...args)).map((i) => i.name);
  const sheets = ['1/2 x 4 x 8 MDF', '1/4 x 4 x 8 MDF', '1x4x8 MDF', '3/4 x 4 x 8 Birch', '3/4 x 4 x 8 Ash', 'Maple 8/4', 'Maple 4/4', '1 1/2" slab'].map((n) => it(n));
  const thin = ['1/4 x 4 x 8 MDF', '1/2 x 4 x 8 MDF', '3/4 x 4 x 8 Ash', '3/4 x 4 x 8 Birch', '1x4x8 MDF', '1 1/2" slab', 'Maple 4/4', 'Maple 8/4'];
  assert.deepEqual(names(sheets, 'name'), thin);
  assert.deepEqual(names(sheets, 'name', true), [...thin].reverse());
  const stock = [it('a', { onHand: 5, avgCostCents: 300, lowAt: 0 }), it('b', { onHand: -1 }), it('c', { onHand: 24.5, avgCostCents: 100, lowAt: 4 }), it('d', { onHand: 5, lowAt: '' })];
  assert.deepEqual(names(stock, 'onHand'), ['b', 'a', 'd', 'c']);
  assert.deepEqual(names(stock, 'onHand', true), ['c', 'a', 'd', 'b']);
  // Blanks stay last both ways; a level of 0 isn't blank.
  assert.deepEqual(names(stock, 'avg'), ['c', 'a', 'b', 'd']);
  assert.deepEqual(names(stock, 'avg', true), ['a', 'c', 'b', 'd']);
  assert.deepEqual(names(stock, 'lowAt'), ['a', 'c', 'b', 'd']);
  assert.deepEqual(names(stock, 'flags', false, (i) => ({ d: 0, c: 1 })[i.name] ?? null), ['d', 'c', 'a', 'b']);
});
