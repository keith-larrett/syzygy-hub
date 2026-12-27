// "Not used lately", suggested favorites and favorites-first order: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockUsage, unusedItems, onOrderIds, suggestFavorites, favoritesFirst, usedSince } from '../app/js/lib/stock-usage.js';

const since = '2024-12-27';
const item = (id, extra = {}) => ({ id, name: id, category: 'wood', source: 'airtable', ...extra });
const move = (itemId, kind, at, qty = kind === 'pull' || kind === 'history-use' ? -1 : 1, extra = {}) => ({ id: `${itemId}-${kind}-${at}`, itemId, kind, at: `${at}T12:00:00.000Z`, qty, ...extra });
const unusedIds = (items, moves, opts) => unusedItems(items, stockUsage(items, moves, since), { since, ...opts }).map((i) => i.id);

test('the cutoff is two years back', () => {
  assert.equal(usedSince(new Date(2026, 11, 27)), since);
});

test('Airtable history and hub moves both count as use', () => {
  const items = ['a', 'b', 'c', 'd', 'old', 'none'].map((id) => item(id));
  const moves = [move('a', 'history-buy', '2025-03-01'), move('b', 'history-use', '2025-03-01'), move('c', 'receive', '2026-12-20'), move('d', 'pull', '2024-12-27'), move('old', 'history-use', '2024-12-26')];
  assert.deepEqual(unusedIds(items, moves), ['old', 'none']);
});

test('a stock count is not use, nor is a pull that all went back', () => {
  const pull = move('b', 'pull', '2026-05-01', -3);
  const moves = [move('a', 'count', '2026-12-20', 4), pull, move('b', 'return', '2026-05-02', 3, { returnOf: pull.id })];
  assert.deepEqual(unusedIds([item('a'), item('b')], moves), ['a', 'b']);
});

test('a purchase date on the item itself counts', () => {
  assert.deepEqual(unusedIds([item('a', { lastPurchaseAt: '2025-06-01' }), item('b', { lastPurchaseAt: '2023-06-01' })], []), ['b']);
});

test('leaves out favorites, archived items, items on order and items new to the hub', () => {
  const items = [item('fav', { favorite: true }), item('arch', { archived: true }), item('ord'), item('done'),
    item('new', { source: undefined, createdAt: '2026-12-01T10:00:00Z' }), item('imported', { createdAt: '2026-12-12T10:00:00Z' })];
  const onOrder = onOrderIds([{ status: 'list', lines: [{ itemId: 'ord' }] }, { status: 'received', lines: [{ itemId: 'done' }] }, { status: 'ordered' }]);
  assert.deepEqual(unusedIds(items, [], { onOrder }), ['done', 'imported']);
});

test('suggests the most used per category, and never repeats a favorite', () => {
  const times = (id, n, at = '2026-03-01') => Array.from({ length: n }, (_, k) => ({ ...move(id, 'history-use', at), id: `${id}${k}${at}` }));
  const items = [item('six'), item('nine'), item('four'), item('starred', { favorite: true }), item('gone', { archived: true }), item('longago'), item('hinge', { category: 'hardware' })];
  const moves = [...times('six', 6), ...times('nine', 9), ...times('four', 4), ...times('starred', 20), ...times('gone', 20), ...times('longago', 20, '2022-01-01'), ...times('hinge', 5)];
  const got = suggestFavorites(items, stockUsage(items, moves, since), [{ id: 'wood' }, { id: 'hardware' }]);
  assert.deepEqual(got.map((r) => [r.item.id, r.uses]), [['nine', 9], ['six', 6], ['hinge', 5]]);
  const many = Array.from({ length: 12 }, (_, k) => item(`m${k}`, { favorite: k < 10 }));
  const tied = many.flatMap((i, k) => times(i.id, 30 - k));
  assert.equal(suggestFavorites(many, stockUsage(many, tied, since), [{ id: 'wood' }]).length, 0);
});

test('favorites sort first and the rest keep their order', () => {
  assert.deepEqual([item('a'), item('b', { favorite: true }), item('c'), item('d', { favorite: true })].sort(favoritesFirst).map((i) => i.id), ['b', 'd', 'a', 'c']);
});
