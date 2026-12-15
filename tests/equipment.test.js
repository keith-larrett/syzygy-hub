// Equipment maths: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addInterval, nextDue, machineStatus, dueList, logTotals, everyText, sortedLog } from '../app/js/lib/equipment.js';

test('intervals', () => {
  assert.equal(addInterval('2026-01-31', 1, 'months'), '2026-02-28');
  assert.equal(addInterval('2026-12-14', 2, 'weeks'), '2026-12-28');
  assert.equal(addInterval('2026-12-14', 1, 'years'), '2027-12-14');
  assert.equal(addInterval('2026-12-14', 10, 'days'), '2026-12-24');
  assert.equal(everyText({ every: 1, unit: 'months' }), 'Every month');
  assert.equal(everyText({ every: 3, unit: 'months' }), 'Every 3 months');
  assert.equal(everyText({ every: 400, unit: 'hours' }), 'About 400 h');
});

test('when maintenance is due', () => {
  const t = '2026-12-14';
  assert.deepEqual(nextDue({ every: 1, unit: 'months', lastDone: '2026-11-14' }, {}, t).status, 'due');
  assert.equal(nextDue({ every: 1, unit: 'months', lastDone: '2026-11-01' }, {}, t).status, 'overdue');
  assert.equal(nextDue({ every: 1, unit: 'months', lastDone: '2026-11-20' }, {}, t).status, 'soon');
  const ok = nextDue({ every: 6, unit: 'months', lastDone: '2026-10-14' }, {}, t);
  assert.deepEqual([ok.status, ok.date], ['ok', '2027-04-14']);
  // Never done: counts from the purchase date.
  assert.equal(nextDue({ every: 1, unit: 'years' }, { boughtAt: '2019-03-01' }, t).status, 'overdue');
  // Meter tasks.
  const cnc = { meter: 1642 };
  assert.deepEqual(nextDue({ every: 400, unit: 'hours', lastMeter: 1420 }, cnc, t), { date: null, meter: 1820, status: 'ok', days: null, left: 178 });
  assert.equal(nextDue({ every: 400, unit: 'hours', lastMeter: 1250 }, cnc, t).status, 'soon');
  assert.equal(nextDue({ every: 400, unit: 'hours', lastMeter: 1200 }, cnc, t).status, 'overdue');
  assert.equal(nextDue({ every: 400, unit: 'hours' }, {}, t).status, 'unknown');
});

test('machine status, due list and log totals', () => {
  const t = '2026-12-14';
  const a = { name: 'CNC', schedule: [{ every: 1, unit: 'months', lastDone: '2026-11-14' }, { every: 6, unit: 'months', lastDone: '2026-12-01' }] };
  const b = { name: 'Saw', schedule: [{ every: 1, unit: 'months', lastDone: '2026-10-01' }] };
  const c = { name: 'Old', archived: true, schedule: [{ every: 1, unit: 'days', lastDone: '2020-01-01' }] };
  assert.equal(machineStatus(a, t), 'due');
  assert.deepEqual(dueList([a, b, c], t).map((x) => x.eq.name), ['Saw', 'CNC']);
  const log = [{ date: '2026-11-14', costCents: 0 }, { date: '2026-10-02', costCents: 4680 }, { date: '2025-06-03', costCents: 6495 }];
  assert.deepEqual(logTotals(log, 2026), { count: 2, costCents: 4680 });
  assert.deepEqual(logTotals(log), { count: 3, costCents: 11175 });
  assert.equal(sortedLog(log)[0].date, '2026-11-14');
});
