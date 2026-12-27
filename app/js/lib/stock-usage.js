// How often stock gets used: "Not used lately", suggested favorites, and favorites-first order.
// Pure functions, no DOM, so they run under `node --test`.
//
// "Used" means bought or used on a job, in the hub or in the Airtable history. Stock counts don't
// count as use, and neither does a pull that all went back on the shelf.
import { purchaseRows, useRows } from './history.js';

/** An item is "not used lately" after this many years without a purchase or job use. */
export const UNUSED_YEARS = 2;
/** Suggested favorites: at most this many per category, each bought or used at least this often. */
export const SUGGEST_MAX = 10;
export const SUGGEST_MIN_TIMES = 5;

const day = (iso) => (iso || '').slice(0, 10);

/** The first day that counts as "lately", as an ISO date. */
export function usedSince(now = new Date()) {
  const d = new Date(now);
  d.setFullYear(d.getFullYear() - UNUSED_YEARS);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Usage of every item: Map of item id -> { last, buys, uses }. `last` is the newest purchase or job
 * use ever (ISO date, '' for none); `buys` and `uses` count the ones on or after `since`.
 */
export function stockUsage(items, moves, since = usedSince()) {
  const byItem = new Map(items.map((i) => [i.id, []]));
  for (const m of moves) byItem.get(m.itemId)?.push(m);
  const out = new Map();
  for (const i of items) {
    const list = byItem.get(i.id);
    const buys = purchaseRows(list).map((r) => day(r.at));
    const uses = useRows(list).map((r) => day(r.at));
    out.set(i.id, {
      last: [day(i.lastPurchaseAt), ...buys, ...uses].reduce((a, b) => (b > a ? b : a), ''),
      buys: buys.filter((d) => d >= since).length,
      uses: uses.filter((d) => d >= since).length,
    });
  }
  return out;
}

/** Item ids on a shopping list or on an order that hasn't fully arrived. */
export function onOrderIds(purchaseOrders) {
  return new Set(purchaseOrders.filter((p) => p.status !== 'received').flatMap((p) => (p.lines || []).map((l) => l.itemId)));
}

/**
 * Items with no purchase or job use since `since`. Favorites, archived items, anything on order and
 * items added to the hub since then are left out.
 */
export function unusedItems(items, usage, { since = usedSince(), onOrder = new Set() } = {}) {
  return items.filter((i) => !i.archived && !i.favorite && !onOrder.has(i.id)
    && !((usage.get(i.id)?.last || '') >= since)
    && !(i.source !== 'airtable' && day(i.createdAt) >= since));
}

/**
 * The most used items in each category, most used first: [{ item, buys, uses }]. Items that are
 * already favorites keep their place in the top list but aren't suggested again.
 */
export function suggestFavorites(items, usage, categories) {
  return categories.flatMap((c) => items
    .filter((i) => !i.archived && i.category === c.id)
    .map((item) => ({ item, buys: 0, uses: 0, ...usage.get(item.id) }))
    .filter((r) => r.buys + r.uses >= SUGGEST_MIN_TIMES)
    .sort((a, b) => (b.buys + b.uses) - (a.buys + a.uses) || a.item.name.localeCompare(b.item.name))
    .slice(0, SUGGEST_MAX)
    .filter((r) => !r.item.favorite));
}

/** Sort comparator: favorites before everything else. */
export const favoritesFirst = (a, b) => !!b.favorite - !!a.favorite;
