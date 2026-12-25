import test from 'node:test';
import assert from 'node:assert/strict';
import { clearGroups } from '../app/js/lib/clear-calendar.js';

const b = (id, date, title, source, extra = {}) => ({ id, date, title, source, ...extra });
const range = { from: '2026-01-01', to: '2026-12-31' };

test('only the dates asked for, both ends included, and not ones already deleted', () => {
  const g = clearGroups([
    b('a', '2025-12-31', 'Lunch', 'google'), b('b', '2026-01-01', 'Lunch', 'google'), b('c', '2026-12-31', 'lunch ', 'google'),
    b('d', '2027-01-01', 'Lunch', 'google'), b('e', '2026-06-01', 'Lunch', 'google', { deleted: true }), b('f', null, 'Lunch', 'google'),
  ], range);
  assert.equal(g.google.length, 1);
  assert.deepEqual(g.google[0].blocks.map((x) => x.id), ['b', 'c']);
  assert.deepEqual([g.google[0].first, g.google[0].last], ['2026-01-01', '2026-12-31']);
});
test('entries made in the hub are kept apart, also with the same name or an event in Google', () => {
  const g = clearGroups([b('a', '2026-12-01', 'Lunch', 'google'), b('b', '2026-12-02', 'Lunch', 'hub', { gId: 'hub1' }), b('c', '2026-12-03', '', undefined)], range);
  assert.deepEqual(g.google.flatMap((x) => x.blocks.map((y) => y.id)), ['a']);
  assert.deepEqual(g.hub.map((x) => [x.title, x.blocks[0].id]), [['Lunch', 'b'], ['No name', 'c']]);
});
