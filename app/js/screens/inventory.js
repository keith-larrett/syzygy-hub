// Inventory (screens/23-InventoryLaptop.png, 22-InventoryPhone.png): wood, finishes and hardware,
// with weighted average cost, low-stock and stale-price flags, pull to job and stock history.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, moneyInput, parseMoney, shortDate, plural } from '../lib/format.js';
import * as store from '../data/store.js';
import * as stock from '../data/stock.js';
import { CATEGORIES, ITEM_SORTS, compareItems, UNITS, isLow, isStale, stockValueCents, suggestedOrderQty, qtyText, unitInfo } from '../lib/inventory.js';
import { stockUsage, unusedItems, onOrderIds, usedSince, favoritesFirst, UNUSED_YEARS } from '../lib/stock-usage.js';
import { openPullSheet, openCountSheet, openSuggestFavorites, favMark } from '../ui/stock-sheets.js';
import { navigate } from '../lib/router.js';
import { openEntrySheet } from '../ui/stock-entry-sheet.js';
import { purchaseRows, useRows, jobCount, jobMatcher } from '../lib/history.js';
import { nextSort } from '../lib/job-lists.js';
import { confirmSheet } from '../ui/sheet.js';
import { draggable } from '../ui/drag.js';
import { toast } from '../ui/toast.js';

const view = { cat: 'wood', q: '', favorites: false, unused: false, flagged: false, archived: false, select: false, type: {}, sort: null, desc: false };
try { // The sort is remembered on this device.
  const saved = JSON.parse(localStorage.getItem('hub-inventory')) || {};
  if (ITEM_SORTS.some((o) => o.id === saved.sort)) { view.sort = saved.sort; view.desc = !!saved.desc; }
} catch { /* nothing saved */ }
const typeOf = (i) => i.kind || 'Other';
/** Items ticked in Select mode, kept across re-renders. */
const picked = new Set();

const shortMonth = (iso) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: sameYear ? undefined : '2-digit' });
};
const cents = (c) => (c == null ? '—' : money(Math.round(c)));

export function flagsFor(item, s = store.settings()) {
  return { low: isLow(item), stale: !item.archived && isStale(item, s.stalePriceDays) };
}

export function renderInventory(root, { id } = {}) {
  const phone = matchMedia('(max-width: 819px)').matches;
  const s = store.settings();
  const all = store.items();
  const selected = id ? store.item(id) : null;
  if (selected && selected.category !== view.cat && !view.q) view.cat = selected.category;

  if (phone && selected) { root.append(h('a', { href: '#/inventory', style: { display: 'inline-flex', alignItems: 'center', gap: '4px', marginBottom: '12px' } }, icon('chevronLeft'), 'Inventory'), itemDetail(selected)); return; }

  const live = all.filter((i) => !i.archived);
  const lowCount = live.filter(isLow).length;
  const staleCount = live.filter((i) => isStale(i, s.stalePriceDays) && (i.onHand || 0) > 0).length;
  const listCount = store.purchaseOrders().filter((p) => p.status === 'list').reduce((n, p) => n + (p.lines?.length || 0), 0);

  // The filter buttons apply first, so the tab counts match what each tab will show.
  let pool = view.archived ? all : live;
  const since = usedSince();
  const usage = view.unused ? stockUsage(live, store.stockMoves(), since) : null;
  if (view.unused) pool = unusedItems(live, usage, { since, onOrder: onOrderIds(store.purchaseOrders()) });
  if (view.favorites) pool = pool.filter((i) => i.favorite);
  if (view.flagged) pool = pool.filter((i) => isLow(i) || (isStale(i, s.stalePriceDays) && (i.onHand || 0) > 0));
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, pool.filter((i) => i.category === c.id).length]));

  const q = view.q.trim().toLowerCase();
  let rows = pool.filter((i) => q ? true : i.category === view.cat);
  if (q) rows = rows.filter((i) => [i.name, i.code, i.supplierCode, i.supplier, i.kind].some((v) => String(v || '').toLowerCase().includes(q)));
  // Types (Airtable's Type / Category) for this tab, with counts before the type filter.
  const typeCounts = new Map();
  if (!q) for (const i of rows) typeCounts.set(typeOf(i), (typeCounts.get(typeOf(i)) || 0) + 1);
  const types = [...typeCounts.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
  let curType = view.type[view.cat] || '';
  if (curType && !typeCounts.has(curType)) curType = '';
  if (!q && curType) rows = rows.filter((i) => typeOf(i) === curType);
  // A picked heading sorts within each type. Without one: favorites, then low, then in stock.
  const flagRank = (i) => { const f = flagsFor(i, s); return f.low ? 0 : f.stale && (i.onHand || 0) > 0 ? 1 : null; };
  const order = view.sort ? compareItems(view.sort, view.desc, flagRank)
    : (a, b) => favoritesFirst(a, b) || (isLow(b) - isLow(a)) || ((b.onHand > 0) - (a.onHand > 0)) || a.name.localeCompare(b.name);
  rows.sort((a, b) => typeOf(a).localeCompare(typeOf(b)) || order(a, b));
  const grouped = !curType;

  function rerender(focusSearch) {
    // Keeps keyboard focus on a heading, and how far each row of buttons is scrolled on the phone.
    const key = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const scrolled = [...root.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollLeft]);
    clear(root); root.className = 'content'; renderInventory(root, { id });
    for (const [name, left] of scrolled) { const el = root.querySelector(`[data-scroll="${name}"]`); if (el) el.scrollLeft = left; }
    if (key) root.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
    if (focusSearch) { const i = root.querySelector('input[aria-label="Search stock"]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }
  }

  const sortBy = (sid) => () => {
    Object.assign(view, nextSort(view, sid));
    localStorage.setItem('hub-inventory', JSON.stringify({ sort: view.sort, desc: view.desc }));
    rerender();
  };

  const listBtn = h('a.btn.primary', { href: '#/purchasing', 'data-drop': 'list', title: 'Drag an item here to add it to its supplier\'s shopping list' },
    icon('box', { size: 18 }), `Shopping list${listCount ? ` · ${listCount}` : ''}`);

  const head = h('div.page-head',
    h('div.grow',
      h('p.eyebrow', `${plural(live.length, 'item')} · ${lowCount} low · ${plural(staleCount, 'stale price')}`),
      h('h1', 'Inventory')),
    h('a.btn', { href: '#/inventory/new' }, icon('plus', { size: 18 }), 'New item'),
    listBtn);

  const tabs = h('div.seg', { role: 'tablist', 'aria-label': 'Category' }, CATEGORIES.map((c) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(!q && view.cat === c.id), onclick: () => { view.cat = c.id; view.q = ''; rerender(); } }, c.label, h('span.num', ` ${counts[c.id]}`))));

  const tools = h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '16px' } },
    tabs,
    h('label.search', { style: { flex: '1 1 220px', maxWidth: '360px' } }, icon('search', { size: 18 }),
      h('input', { type: 'search', placeholder: 'Search stock or supplier code', 'aria-label': 'Search stock', value: view.q, oninput: (e) => { view.q = e.target.value; rerender(true); } })),
    h('div.chips.scroll-phone', { role: 'group', 'aria-label': 'Filters', 'data-scroll': 'filters' },
      h('button.filter', { type: 'button', 'aria-pressed': String(view.favorites), onclick: () => { view.favorites = !view.favorites; view.unused = false; rerender(); } }, icon('star', { size: 16 }), 'Favorites'),
      h('button.filter', { type: 'button', 'aria-pressed': String(view.unused), title: `No purchase or job use in ${UNUSED_YEARS} years`, onclick: () => { view.unused = !view.unused; view.favorites = false; view.archived = false; view.select = false; picked.clear(); rerender(); } }, icon('time', { size: 16 }), 'Not used lately'),
      h('button.filter', { type: 'button', 'aria-pressed': String(view.flagged), onclick: () => { view.flagged = !view.flagged; rerender(); } }, icon('warn', { size: 16 }), 'Low or stale only'),
      h('button.filter', { type: 'button', 'aria-pressed': String(view.archived), onclick: () => { view.archived = !view.archived; view.unused = false; rerender(); } }, 'Show archived'),
      h('button.filter', { type: 'button', 'aria-pressed': String(view.select), onclick: () => { view.select = !view.select; picked.clear(); rerender(); } }, icon('check', { size: 16 }), view.select ? 'Done selecting' : 'Select')));

  const typeChips = !q && types.length > 1 ? h('div.chips.scroll-phone', { role: 'group', 'aria-label': 'Type', 'data-scroll': 'types', style: { marginBottom: '14px' } },
    [['', 'All types', rows.length], ...types.map((t) => [t, t, typeCounts.get(t)])].map(([t, label, n]) =>
      h('button.filter', { type: 'button', 'aria-pressed': String(curType === t), onclick: () => { view.type[view.cat] = t; rerender(); } }, label, h('span.num', { style: { opacity: 0.7 } }, ` ${n}`)))) : null;
  // Drop ticks for items that no longer exist.
  for (const pid of [...picked]) if (!store.item(pid)) picked.delete(pid);
  const sel = view.select ? { rows, toggle: (iid) => { picked.has(iid) ? picked.delete(iid) : picked.add(iid); rerender(); }, all: (on) => { for (const r of rows) on ? picked.add(r.id) : picked.delete(r.id); rerender(); } } : null;
  const noFavorites = view.favorites && !q && !live.some((i) => i.favorite);
  let list = rows.length ? (phone ? phoneList(rows, s, sel, grouped, usage, sortBy) : itemTable(rows, s, id, sel, grouped, usage, sortBy)) : noFavorites ? favoritesIntro() : emptyState(all.length === 0, q);
  if (view.select) list = h('div', bulkBar(rerender), list);
  if (view.unused && rows.length) list = h('div', unusedBar(rows, since, rerender), list);
  if (view.favorites && !noFavorites) list = h('div', h('div', { style: { marginBottom: '12px' } }, h('button.btn', { type: 'button', onclick: openSuggestFavorites }, icon('spark', { size: 18 }), 'Suggest favorites')), list);
  const foot = h('p.muted', { style: { fontSize: '13.5px', marginTop: '12px' } },
    `Stale price: no purchase in ${s.stalePriceDays} days (Settings). Average cost updates when a purchase is received, with tax and freight spread in. `,
    phone ? null : 'Drag a row onto Shopping list to add it.');

  if (phone || !selected) { root.append(head, tools, typeChips || '', list, foot); return; }
  root.classList.add('wide');
  root.append(head, tools, typeChips || '', h('div.inv-split', h('div', { style: { minWidth: 0 } }, list, foot), h('aside.card.pad.inv-detail', itemDetail(selected, { compact: true }))));
}

/** Star on a list row (beside an open item the list is narrow, so it shows favMark instead). Filled when it's a favorite. */
function starBtn(item) {
  return h(`button.icon-btn.star${item.favorite ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(!!item.favorite), 'aria-label': `Favorite ${item.name}`, title: item.favorite ? 'Remove from favorites' : 'Add to favorites', onclick: (e) => { e.stopPropagation(); stock.setFavorite([item], !item.favorite); } }, icon('star', { size: 20 }));
}

const lastUsedText = (item, usage) => { const last = usage.get(item.id)?.last; return last ? `Last used ${shortMonth(last)}` : 'No use on record'; };

function favoritesIntro() {
  return h('div.card.empty',
    h('h2', 'No favorites yet'),
    h('p', 'Press the star beside an item to make it a favorite. Favorites sit at the top of their type and come up first when you pull stock to a job or add to an order.'),
    h('button.btn.primary', { type: 'button', onclick: openSuggestFavorites }, icon('spark', { size: 18 }), 'Suggest favorites'));
}

/** Above the "Not used lately" list: what it shows, and one press to tick the lot for archiving. */
function unusedBar(rows, since, rerender) {
  const empty = rows.filter((i) => !(i.onHand > 0));
  const stocked = rows.length - empty.length;
  const pick = (list) => { view.select = true; picked.clear(); for (const i of list) picked.add(i.id); rerender(); };
  return h('div.card.unused-bar',
    h('p', `${plural(rows.length, 'item')} here with no purchase or job use since ${shortMonth(since)}. `,
      stocked ? h('strong', `${stocked} still ${stocked === 1 ? 'shows' : 'show'} stock, so check the rack before you archive ${stocked === 1 ? 'it' : 'them'}.`) : null),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      stocked && empty.length ? h('button.btn', { type: 'button', onclick: () => pick(empty) }, `Tick the ${empty.length} with no stock`) : null,
      h('button.btn', { type: 'button', onclick: () => pick(rows) }, `Tick all ${rows.length}`)));
}

function flagChips(item, s) {
  const f = flagsFor(item, s);
  return [
    f.low ? h('span.chip.st-warn', icon('warn'), 'Low') : null,
    f.stale && (item.onHand || 0) > 0 ? h('span.chip.status-chip', icon('time'), item.lastPurchaseAt ? 'Stale price' : 'No price date') : null,
    item.archived ? h('span.chip.status-chip', 'Archived') : null,
  ];
}

function pullBtn(item) {
  return h('button.btn', { type: 'button', onclick: (e) => { e.stopPropagation(); openPullSheet({ itemId: item.id }); }, disabled: item.archived, 'aria-label': `Pull ${item.name} to a job` }, icon('box', { size: 18 }), 'Pull');
}

function bulkBar(rerender) {
  const items = [...picked].map((pid) => store.item(pid)).filter(Boolean);
  const toArchive = items.filter((i) => !i.archived);
  const toRestore = items.filter((i) => i.archived);
  const stocked = toArchive.filter((i) => i.onHand > 0).length;
  const toStar = items.filter((i) => !i.favorite);
  const setArchived = (list, archived) => {
    store.batch(list.map((i) => ({ type: 'merge', coll: 'items', id: i.id, data: { archived } })),
      `${archived ? 'Archived' : 'Unarchived'} ${plural(list.length, 'item')}`);
    picked.clear(); rerender();
  };
  return h('div.bulk-bar', { role: 'region', 'aria-label': 'Selected items' },
    h('span', { style: { fontWeight: 600 } }, items.length ? `${items.length} selected` : 'Tick items to archive or favorite'),
    stocked ? h('span.chip.st-warn', icon('warn'), `${stocked} still ${stocked === 1 ? 'shows' : 'show'} stock`) : null,
    h('div', { style: { flex: 1 } }),
    h('button.btn.primary', { type: 'button', disabled: !toArchive.length, onclick: () => setArchived(toArchive, true) }, `Archive${toArchive.length ? ` ${toArchive.length}` : ''}`),
    h('button.btn', { type: 'button', disabled: !toStar.length, onclick: () => { stock.setFavorite(toStar, true); picked.clear(); rerender(); } }, icon('star', { size: 18 }), `Favorite${toStar.length ? ` ${toStar.length}` : ''}`),
    view.archived || toRestore.length ? h('button.btn', { type: 'button', disabled: !toRestore.length, onclick: () => setArchived(toRestore, false) }, `Unarchive${toRestore.length ? ` ${toRestore.length}` : ''}`) : null,
    items.length ? h('button.btn.ghost', { type: 'button', onclick: () => { picked.clear(); rerender(); } }, 'Clear') : null);
}

function tick(item, sel) {
  return h('label.tick', { onclick: (e) => e.stopPropagation() },
    h('input', { type: 'checkbox', checked: picked.has(item.id), 'aria-label': `Select ${item.name}`, onchange: () => sel.toggle(item.id) }));
}

/** A heading that sorts: up, then down, then back to the usual order. */
function sortButton({ id, label }, sortBy, text = label) {
  const on = view.sort === id;
  return h(`button.sort${on ? '.on' : ''}`, { type: 'button', 'data-key': `sort-${id}`, onclick: sortBy(id), title: `Sort by ${label.toLowerCase()}` },
    text, icon(!on ? 'sort' : view.desc ? 'down' : 'up', { size: 14 }));
}

function itemTable(rows, s, selectedId, sel, grouped, usage, sortBy) {
  const sortHead = (o) => h(`th.sorts${['onHand', 'lowAt', 'avg'].includes(o.id) ? '.r' : ''}`, { scope: 'col', 'aria-sort': view.sort === o.id ? (view.desc ? 'descending' : 'ascending') : 'none' },
    sortButton(o, sortBy, o.id === 'name' ? 'Item and supplier code' : o.label));
  const body = h('tbody');
  const cols = (sel ? 8 : 7) + (selectedId ? 0 : 1);
  let lastType = null;
  for (const i of rows) {
    if (grouped && typeOf(i) !== lastType) {
      lastType = typeOf(i);
      body.append(h('tr.group-row', h('th', { colspan: cols, scope: 'colgroup' }, lastType, h('span.num.muted', ` ${rows.filter((r) => typeOf(r) === lastType).length}`))));
    }
    const low = isLow(i);
    const tr = h(`tr.link${i.id === selectedId ? '.selected' : ''}${sel && picked.has(i.id) ? '.picked' : ''}`, { onclick: () => sel ? sel.toggle(i.id) : navigate(`/inventory/${i.id}`) },
      sel ? h('td.tick-cell', tick(i, sel)) : null,
      selectedId ? null : h('td.star-cell', starBtn(i)),
      h('td', h('a.title', { href: `#/inventory/${i.id}`, onclick: (e) => e.stopPropagation() }, i.name), selectedId ? favMark(i) : null, h('span.sub.num', [i.supplier, i.code, i.supplierCode].filter(Boolean).join(' · ') || '—'), usage ? h('span.sub', lastUsedText(i, usage)) : null),
      h('td.r.num', { style: { whiteSpace: 'nowrap' } }, h(low ? 'span.warn-text' : 'span', { style: { fontWeight: low ? 600 : 400 } }, `${qtyText(i.onHand || 0)} ${i.unit || ''}`)),
      h('td.r.num.muted', i.lowAt == null || i.lowAt === '' ? '—' : qtyText(Number(i.lowAt))),
      h('td.r.num', cents(i.avgCostCents)),
      h('td.num', { style: { whiteSpace: 'nowrap' } }, i.lastPriceCents != null ? cents(i.lastPriceCents) : '—', h('span.sub', i.lastPurchaseAt ? shortMonth(i.lastPurchaseAt) : '')),
      h('td', h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, flagChips(i, s))),
      h('td.r', sel ? null : pullBtn(i)));
    if (!sel) draggable(tr, {
      data: i.id, targets: '[data-drop="list"]',
      onDrop: () => { stock.addToList(i.id, suggestedOrderQty(i)); },
    });
    body.append(tr);
  }
  return h('div', { style: { overflowX: 'auto' } }, h('table.table.inv-table',
    h('thead', h('tr',
      sel ? h('th.tick-cell', { scope: 'col' }, h('label.tick', h('input', { type: 'checkbox', 'aria-label': 'Select all shown', checked: rows.every((r) => picked.has(r.id)), onchange: (e) => sel.all(e.target.checked) }))) : null,
      selectedId ? null : h('th.star-cell', { scope: 'col' }, h('span.sr-only', 'Favorite')),
      ITEM_SORTS.map(sortHead), h('th', { scope: 'col' }, h('span.sr-only', 'Actions')))),
    body));
}

function phoneList(rows, s, sel, grouped, usage, sortBy) {
  let lastType = null;
  const now = ITEM_SORTS.find((o) => o.id === view.sort);
  // The row has no room for every column, so it shows the one you sorted by.
  const sorted = (i) => (view.sort === 'lowAt' && i.lowAt != null && i.lowAt !== '' ? `Low at ${qtyText(Number(i.lowAt))}`
    : view.sort === 'avg' && i.avgCostCents != null ? `Avg ${cents(i.avgCostCents)}` : view.sort === 'last' && i.lastPriceCents != null ? `Last ${cents(i.lastPriceCents)}` : null);
  const sorts = h('div.jobs-sort.inv-sort', { role: 'group', 'aria-label': 'Sort stock', 'data-scroll': 'sort' }, h('span.muted', 'Sort'), ITEM_SORTS.map((o) => sortButton(o, sortBy)),
    h('span.sr-only', { role: 'status' }, now ? `Sorted by ${now.label}, ${view.desc ? 'descending' : 'ascending'}` : 'Favorites first'));
  return h('div', sorts, h('div.card', rows.flatMap((i, n) => [grouped && typeOf(i) !== lastType ? h('div.group-row', { role: 'heading', 'aria-level': '3' }, (lastType = typeOf(i))) : null, h(`div${sel && picked.has(i.id) ? '.picked' : ''}`, { style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '10px 14px', minHeight: '64px', borderTop: n ? '1px solid var(--line)' : '0' } },
    sel ? tick(i, sel) : starBtn(i),
    h('a', { href: `#/inventory/${i.id}`, onclick: sel ? (e) => { e.preventDefault(); sel.toggle(i.id); } : null, style: { flex: 1, minWidth: 0, textDecoration: 'none', color: 'inherit' } },
      h('div', { style: { fontWeight: 600, color: 'var(--heading)' } }, i.name),
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', marginTop: '2px' } }, h('span.num.muted', { style: { fontSize: '13px' } }, i.code || i.supplierCode || ''), sorted(i) ? h('span.num', { style: { fontSize: '13px' } }, sorted(i)) : null, usage ? h('span.muted', { style: { fontSize: '13px' } }, lastUsedText(i, usage)) : null, sel && i.favorite ? h('span.chip.status-chip', icon('star'), 'Favorite') : null, flagChips(i, s))),
    h(`span.num${isLow(i) ? '.warn-text' : ''}`, { style: { fontWeight: isLow(i) ? 600 : 400, whiteSpace: 'nowrap' } }, `${qtyText(i.onHand || 0)} ${i.unit || ''}`),
    sel ? null : pullBtn(i))])));
}

function emptyState(none, q) {
  return h('div.card.empty',
    h('h2', none ? 'No stock yet' : 'Nothing here'),
    h('p', none ? 'Add items one by one, or import your Airtable wood, finishes and hardware from Settings.' : q ? 'Nothing matches that search.' : 'No items in this category with these filters.'),
    none ? h('div', { style: { display: 'flex', gap: '10px', justifyContent: 'center' } }, h('a.btn.primary', { href: '#/inventory/new' }, 'New item'), h('a.btn', { href: '#/settings' }, 'Import')) : null);
}

// ---------- Item detail ----------
function itemDetail(item, { compact = false } = {}) {
  const s = store.settings();
  const moves = store.movesForItem(item.id);
  const low = isLow(item);
  const cat = CATEGORIES.find((c) => c.id === item.category)?.label || '';
  const stat = (label, value, warn) => h('div.stat', h('p.eyebrow', label), h(`div.val${warn ? '.warn-text' : ''}`, value));

  const matchJob = jobMatcher(store.jobs(), store.clients());
  const buys = purchaseRows(moves);
  const uses = useRows(moves, matchJob);
  const other = moves.filter((m) => m.kind === 'count' || m.kind === 'import');
  return h('div', { style: { display: 'grid', gap: '18px' } },
    h('div',
      h('p.eyebrow', [cat, item.kind].filter(Boolean).join(' · ')),
      h(compact ? 'h2.section-title' : 'h1.disp', { style: compact ? {} : { font: 'var(--type-display-l)' } }, item.name),
      h('p.muted.num', { style: { margin: '4px 0 0', fontSize: '13px' } }, [item.supplier, item.code, item.supplierCode].filter(Boolean).join(' · '))),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' } },
      stat('On hand', `${qtyText(item.onHand || 0)} ${item.unit}`, low),
      stat('Low at', item.lowAt == null || item.lowAt === '' ? '—' : `${qtyText(Number(item.lowAt))} ${item.unit}`),
      stat('Average', cents(item.avgCostCents))),
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button.btn.primary', { type: 'button', disabled: item.archived, onclick: () => openPullSheet({ itemId: item.id }) }, icon('box', { size: 18 }), 'Pull to job'),
      h('button.btn', { type: 'button', onclick: () => openCountSheet(item.id) }, 'Count'),
      h('button.btn', { type: 'button', onclick: () => { stock.addToList(item.id, suggestedOrderQty(item)); } }, icon('plus', { size: 18 }), 'List'),
      h(`button.btn.star${item.favorite ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(!!item.favorite), onclick: () => stock.setFavorite([item], !item.favorite) }, icon('star', { size: 18 }), item.favorite ? 'Favorited' : 'Favorite'),
      h('a.btn', { href: `#/inventory/${item.id}/edit` }, icon('edit', { size: 18 }), 'Edit')),
    h('div.card', { style: { padding: '12px 14px', background: 'var(--surface-2)', display: 'grid', gap: '4px', fontSize: '14px' } },
      h('div.kv', h('span', 'Last price'), h('span.num', item.lastPriceCents != null ? `${cents(item.lastPriceCents)}${item.lastPurchaseAt ? ` · ${shortDate(item.lastPurchaseAt)}` : ''}` : '—')),
      item.lastLandedCents != null ? h('div.kv', h('span', 'Last landed (tax and freight in)'), h('span.num', cents(item.lastLandedCents))) : null,
      h('div.kv', h('span', 'Value on hand'), h('span.num', money(stockValueCents(item)))),
      isStale(item, s.stalePriceDays) ? h('p.muted', { style: { margin: '6px 0 0', fontSize: '13px' } }, icon('time', { size: 16 }), item.lastPurchaseAt ? ` No purchase in ${s.stalePriceDays} days: check the price next time you order.` : ' No purchase date yet: the average is the Airtable cost until you receive a delivery.') : null),
    item.notes ? h('p', { style: { margin: 0 } }, item.notes) : null,
    purchasesSection(item, buys, compact),
    usesSection(item, uses, compact),
    other.length ? otherMovesSection(other) : null);
}

/** Items whose history lists are showing every row (survives re-renders while you browse). */
const showAll = new Set();
const HIST_ROWS = 8;

function histSection(key, title, summary, rows, empty, rerow) {
  const list = h('div');
  const draw = () => {
    clear(list);
    const shown = showAll.has(key) ? rows : rows.slice(0, HIST_ROWS);
    list.append(...shown.map(rerow));
    if (rows.length > HIST_ROWS) list.append(h('button.btn.ghost', { type: 'button', style: { marginTop: '4px' }, 'aria-expanded': String(showAll.has(key)), onclick: () => { showAll.has(key) ? showAll.delete(key) : showAll.add(key); draw(); } },
      showAll.has(key) ? 'Show fewer' : `Show all ${rows.length}`));
  };
  if (rows.length) draw();
  return h('section',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' } },
      h('h3', { style: { font: '600 15px var(--font-ui)', margin: 0, flex: 1 } }, title),
      summary ? h('span.muted.num', { style: { fontSize: '13px' } }, summary) : null),
    rows.length ? list : h('p.muted', { style: { margin: '4px 0 0', fontSize: '14px' } }, empty));
}

/** Pencil at the end of a history row. Hub deliveries have none: they belong to their purchase order. */
const entryBtn = (r, what) => h('button.icon-btn', { type: 'button', 'aria-label': `Edit ${what}, ${shortDate(r.at)}`, title: 'Edit', onclick: () => openEntrySheet(r.id) }, icon('edit', { size: 16 }));

function purchasesSection(item, rows, compact) {
  const total = rows.reduce((n, r) => n + r.qty, 0);
  const priced = rows.some((r) => r.unitCostCents == null);
  const anyCost = rows.some((r) => r.unitCostCents != null);
  return h('div',
    histSection(`buy:${item.id}`, 'Purchases', rows.length ? `${plural(rows.length, 'order')} · ${qtyText(total)} ${item.unit}` : '', rows,
      'No purchases recorded yet. Receiving a purchase order adds it here.',
      (r) => h(`div.hist-row.ed${anyCost ? '.h4' : ''}`,
        h('span.num.muted', shortMonth(r.at)),
        h('span', h('span', r.poNumber ? `PO ${r.poNumber}` : (r.note || 'Purchase')), r.supplier ? h('span.muted', ` · ${r.supplier}`) : null),
        h('span.num', `${qtyText(r.qty)} ${item.unit}`),
        anyCost ? h('span.num.muted', { style: { minWidth: compact ? '0' : '72px', textAlign: 'right' } }, r.unitCostCents != null ? `${cents(r.unitCostCents)} ea` : '—') : null,
        r.source === 'airtable' ? entryBtn(r, 'purchase') : h('span'))),
    priced ? h('p.muted', { style: { fontSize: '12.5px', margin: '6px 0 0' } }, 'Airtable kept only each item\'s current price, so its older purchases show no cost.') : null);
}

function usesSection(item, rows, compact) {
  const total = rows.reduce((n, r) => n + r.qty, 0);
  return histSection(`use:${item.id}`, 'Used on jobs', rows.length ? `${plural(jobCount(rows), 'job')} · ${qtyText(total)} ${item.unit}` : '', rows,
    'Not used on a job yet. Pull to job adds it here.',
    (r) => {
      const j = r.jobId ? store.job(r.jobId) : null;
      const c = j ? store.client(j.clientId) : null;
      const label = r.source === 'airtable' ? r.jobLabel || 'No job named' : [c?.name, j?.name].filter(Boolean).join(' · ') || 'Deleted job';
      return h('div.hist-row.ed',
        h('span.num.muted', shortMonth(r.at)),
        h('span', j ? h('a', { href: `#/jobs/${j.id}` }, label) : h('span', label),
          r.note ? h('span.muted', { style: { display: 'block', fontSize: '13px' } }, r.note) : null),
        h('span.num', `${qtyText(r.qty)} ${item.unit}`),
        entryBtn(r, 'use'));
    });
}

function otherMovesSection(moves) {
  return h('details.hist-more',
    h('summary', `Counts and adjustments (${moves.length})`),
    moves.map((m) => h('div.hist-row',
      h('span.num.muted', shortMonth(m.at)),
      h('span', m.kind === 'import' ? 'Imported from Airtable' : `Count adjusted${m.note ? ` · ${m.note}` : ''}`),
      h(`span.num${m.qty < 0 ? '.neg' : '.pos'}`, `${m.qty > 0 ? '+' : ''}${qtyText(m.qty)}`))));
}

// ---------- New / edit item ----------
export function renderItemForm(root, { id } = {}) {
  const existing = id ? store.item(id) : null;
  if (id && !existing) { root.append(h('div.card.empty', h('h2', 'Item not found'), h('a.btn', { href: '#/inventory' }, 'Back to inventory'))); return; }
  const it = existing || { category: view.cat, unit: view.cat === 'wood' ? 'sh' : view.cat === 'finishes' ? 'gal' : 'ea', onHand: 0 };
  const suppliers = [...new Set(store.items().map((i) => i.supplier).filter(Boolean))].sort();
  const kinds = [...new Set(store.items().filter((i) => i.category === it.category).map((i) => i.kind).filter(Boolean))].sort();

  const f = {
    name: h('input.input', { value: it.name || '', required: true, placeholder: 'e.g. 3/4" maple plywood, A1' }),
    category: h('select.input', CATEGORIES.map((c) => h('option', { value: c.id, selected: c.id === it.category }, c.label))),
    kind: h('input.input', { value: it.kind || '', list: 'kind-list', placeholder: 'e.g. Plywood, Hinges, Pigmented lacquer' }),
    unit: h('select.input', UNITS.map((u) => h('option', { value: u.id, selected: u.id === it.unit }, `${u.id} · ${u.label}${u.whole ? ' (whole only)' : ''}`))),
    supplier: h('input.input', { value: it.supplier || '', list: 'supplier-list', placeholder: 'e.g. Certainly Wood' }),
    code: h('input.input', { value: it.code || '', placeholder: 'Your code, e.g. SG 0013' }),
    supplierCode: h('input.input', { value: it.supplierCode || '', placeholder: 'e.g. MPL-34-A1' }),
    lowAt: h('input.input.num', { inputmode: 'decimal', value: it.lowAt ?? '' }),
    onHand: h('input.input.num', { inputmode: 'decimal', value: existing ? '' : '0', disabled: !!existing }),
    cost: h('input.input.num', { inputmode: 'decimal', value: moneyInput(existing ? null : it.avgCostCents), disabled: !!existing, placeholder: '0.00' }),
    notes: h('textarea.input', { rows: 3 }, it.notes || ''),
    archived: h('input', { type: 'checkbox', checked: !!it.archived }),
  };
  const err = h('p.err', { role: 'alert', style: { color: 'var(--bad)', margin: 0 } });

  const save = () => {
    const name = f.name.value.trim();
    if (!name) { err.textContent = 'Give the item a name.'; f.name.focus(); return; }
    const lowAt = f.lowAt.value.trim() === '' ? null : parseFloat(f.lowAt.value);
    if (lowAt != null && !(lowAt >= 0)) { err.textContent = 'Low at must be a number, or blank for no alert.'; return; }
    const data = {
      name, category: f.category.value, kind: f.kind.value.trim(), unit: f.unit.value, supplier: f.supplier.value.trim(),
      code: f.code.value.trim(), supplierCode: f.supplierCode.value.trim(), lowAt, notes: f.notes.value.trim(), archived: f.archived.checked,
    };
    if (existing) {
      store.update('items', id, data, `${name} updated`);
      navigate(`/inventory/${id}`);
    } else {
      const onHand = parseFloat(f.onHand.value) || 0;
      const cost = parseMoney(f.cost.value);
      if (Number.isNaN(cost)) { err.textContent = 'Cost must be an amount like 68.40.'; return; }
      const [newId] = store.batch([
        { type: 'create', coll: 'items', data: { ...data, onHand, avgCostCents: cost, lastPriceCents: cost } },
      ], `${name} added`);
      view.cat = data.category;
      navigate(`/inventory/${newId}`);
    }
  };

  root.append(
    h('nav.crumbs', h('a', { href: '#/inventory' }, 'Inventory'), icon('chevronRight'), h('span', existing ? existing.name : 'New item')),
    h('div.page-head', h('div.grow', h('h1', existing ? 'Edit item' : 'New item'))),
    h('datalist', { id: 'supplier-list' }, suppliers.map((v) => h('option', { value: v }))),
    h('datalist', { id: 'kind-list' }, kinds.map((v) => h('option', { value: v }))),
    h('form.card.pad', { style: { display: 'grid', gap: '16px', maxWidth: '760px' }, onsubmit: (e) => { e.preventDefault(); save(); } },
      h('label.field', 'Name', f.name),
      h('div.grid.cols-3', h('label.field', 'Category', f.category), h('label.field', 'Type', f.kind), h('label.field', 'Unit', f.unit)),
      h('div.grid.cols-3', h('label.field', 'Supplier', f.supplier), h('label.field', 'Supplier code', f.supplierCode), h('label.field', 'Your code', f.code)),
      h('div.grid.cols-3',
        h('label.field', 'Low at', f.lowAt, h('span.hint', 'Flag as low at or under this. Blank for no alert.')),
        h('label.field', 'On hand now', f.onHand, h('span.hint', existing ? 'Use Count on the item to change it.' : 'Starting count.')),
        h('label.field', `Cost per ${unitInfo(it.unit).label}`, f.cost, h('span.hint', existing ? 'Changes when you receive a purchase.' : 'Starting average cost.'))),
      h('label.field', 'Notes', f.notes),
      h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, h('label.switch', f.archived, h('span')), 'Archived (hidden from lists and pulls; history kept)'),
      err,
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
        h('button.btn.primary', { type: 'submit' }, existing ? 'Save' : 'Add item'),
        h('a.btn', { href: existing ? `#/inventory/${id}` : '#/inventory' }, 'Cancel'),
        existing ? h('button.btn.ghost.danger', { type: 'button', style: { marginLeft: 'auto' }, onclick: async () => {
          const n = store.movesForItem(id).length;
          if (n) { toast('This item has stock history, so archive it instead of deleting.'); f.archived.checked = true; return; }
          if (await confirmSheet({ title: 'Delete this item?', message: `${existing.name} will be removed. You can undo for a few seconds.` })) { store.remove('items', id, `Deleted ${existing.name}`); navigate('/inventory'); }
        } }, icon('trash', { size: 18 }), 'Delete') : null)));
}
