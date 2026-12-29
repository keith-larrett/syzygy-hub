// Inventory actions: pull to a job, return, count, shopping list, purchase orders and receiving.
// Each action writes the stock move AND the item's new count/average in one undoable step,
// so Ctrl-Z or the toast puts both back together. The maths lives in lib/inventory.js.
import * as store from './store.js';
import { isFullyReturned, applyMove, landLines, pullQty, unitInfo, qtyRound, nextPoNumber, unitRound } from '../lib/inventory.js';
import { todayIso, money } from '../lib/format.js';
import { useAsJobCost, purchaseRows, editEntryMove, isHistory } from '../lib/history.js';

const now = () => new Date().toISOString();
export const qtyWord = (unit, q) => `${qtyRound(q)} ${q === 1 ? (unitInfo(unit).id === 'ea' ? 'each' : unitInfo(unit).label) : unitInfo(unit).plural}`;

/** Pull stock to a job at the current average. Whole units round up. Returns the move id. */
export function pull({ itemId, jobId, qty, phase = null, note = '' }) {
  const item = store.item(itemId);
  const job = store.job(jobId);
  if (!item || !job) throw new Error('Pick an item and a job');
  const q = pullQty(item.unit, qty);
  if (!q) throw new Error('Quantity must be more than zero');
  const move = { kind: 'pull', itemId, jobId, qty: -q, unitCostCents: item.avgCostCents ?? item.lastPriceCents ?? 0, at: now(), phase, note, unit: item.unit, itemName: item.name };
  const next = applyMove(item, move);
  const [id] = store.batch([
    { type: 'create', coll: 'stockMoves', data: move },
    { type: 'merge', coll: 'items', id: itemId, data: { onHand: next.onHand, lastPulledAt: move.at } },
  ], `Pulled ${qtyWord(item.unit, q)} of ${item.name} to ${job.name}`);
  return id;
}

/**
 * Ops for correcting how much was pulled: [{ move, qty }]. The shelf count moves by the difference;
 * the unit cost stays what it was when pulled.
 */
export function pullEditOps(edits) {
  const ops = []; const back = new Map();
  for (const { move, qty } of edits) {
    ops.push({ type: 'merge', coll: 'stockMoves', id: move.id, data: { qty: -qty } });
    back.set(move.itemId, (back.get(move.itemId) || 0) + (-move.qty - qty));
  }
  for (const [itemId, diff] of back) {
    const item = store.item(itemId);
    if (item) ops.push({ type: 'merge', coll: 'items', id: itemId, data: { onHand: qtyRound((item.onHand || 0) + diff) } });
  }
  return ops;
}

/** Put some of a pull back on the shelf at the cost it left at. The job is credited. */
export function returnToStock(pullMove, qty) {
  const item = store.item(pullMove.itemId);
  if (!item) throw new Error('That item no longer exists');
  const q = Math.min(-pullMove.qty, pullQty(item.unit, qty));
  const move = { kind: 'return', itemId: item.id, jobId: pullMove.jobId, qty: q, unitCostCents: pullMove.unitCostCents, at: now(), returnOf: pullMove.id, unit: item.unit, itemName: item.name };
  const next = applyMove(item, move);
  store.batch([
    { type: 'create', coll: 'stockMoves', data: move },
    { type: 'merge', coll: 'items', id: item.id, data: next },
  ], `Returned ${qtyWord(item.unit, q)} of ${item.name} to stock`);
}

/**
 * Remove a pull that all went back, with its returns, from the job and the item's history. The two
 * already cancel out, so the shelf count and average cost stay as they are.
 */
export function removeReturnedPull(pullMove) {
  const returns = store.movesForJob(pullMove.jobId).filter((m) => m.kind === 'return' && m.returnOf === pullMove.id);
  if (!isFullyReturned(pullMove, returns)) throw new Error('Return it to stock first');
  store.batch([pullMove, ...returns].map((m) => ({ type: 'delete', coll: 'stockMoves', id: m.id })),
    `Removed the pull and return of ${store.item(pullMove.itemId)?.name || pullMove.itemName || 'stock'}`);
}

/** Set the count after a stock check. Logged as a move so history explains the jump. */
export function count(itemId, newOnHand, note = '') {
  const item = store.item(itemId);
  const diff = qtyRound(newOnHand - (item.onHand || 0));
  if (!diff) return;
  const move = { kind: 'count', itemId, jobId: null, qty: diff, unitCostCents: item.avgCostCents ?? 0, at: now(), note, unit: item.unit, itemName: item.name };
  store.batch([
    { type: 'create', coll: 'stockMoves', data: move },
    { type: 'merge', coll: 'items', id: itemId, data: { onHand: qtyRound(newOnHand) } },
  ], `${item.name} counted: ${qtyRound(newOnHand)} on hand`);
}

/** Star or unstar items. Favorites sort first in Inventory and in the stock pickers. */
export function setFavorite(items, favorite) {
  if (!items.length) return;
  store.batch(items.map((i) => ({ type: 'merge', coll: 'items', id: i.id, data: { favorite } })),
    `${items.length === 1 ? items[0].name : `${items.length} items`} ${favorite ? 'added to' : 'removed from'} favorites`);
}

// ---------- Shopping list and purchase orders ----------
// A shopping list is a purchaseOrders doc with status 'list', one per supplier.
// "Make PO" turns it into an order (status 'ordered'); receiving makes it 'part' or 'received'.

export function shoppingList(supplier) {
  return store.purchaseOrders().find((p) => p.status === 'list' && (p.supplier || '') === (supplier || '')) || null;
}

/** Add an item to its supplier's shopping list (or bump the quantity if it's already there). */
export function addToList(itemId, qty, supplier) {
  const item = store.item(itemId);
  const sup = supplier ?? item.supplier ?? '';
  const list = shoppingList(sup);
  const line = { itemId, qty, poPriceCents: item.lastPriceCents ?? item.avgCostCents ?? null, received: 0 };
  if (list) {
    const lines = structuredClone(list.lines || []);
    const i = lines.findIndex((l) => l.itemId === itemId);
    if (i >= 0) lines[i].qty = qtyRound(Math.max(lines[i].qty, qty)); else lines.push(line);
    store.update('purchaseOrders', list.id, { lines }, `${item.name} on the ${sup || 'shopping'} list`);
    return list.id;
  }
  return store.create('purchaseOrders', { status: 'list', supplier: sup, lines: [line] }, `${item.name} on the ${sup || 'shopping'} list`);
}

/** Move one shopping-list line to another supplier's list (drag and drop between supplier cards). */
export function moveListLine(fromPoId, lineIndex, toSupplier) {
  const from = store.purchaseOrder(fromPoId);
  if (!from || (from.supplier || '') === (toSupplier || '')) return;
  const lines = structuredClone(from.lines || []);
  const [line] = lines.splice(lineIndex, 1);
  if (!line) return;
  const item = store.item(line.itemId);
  const to = shoppingList(toSupplier);
  const ops = [];
  if (lines.length) ops.push({ type: 'merge', coll: 'purchaseOrders', id: from.id, data: { lines } });
  else ops.push({ type: 'delete', coll: 'purchaseOrders', id: from.id });
  if (to) {
    const toLines = structuredClone(to.lines || []);
    const j = toLines.findIndex((l) => l.itemId === line.itemId);
    if (j >= 0) toLines[j].qty = qtyRound(toLines[j].qty + line.qty); else toLines.push(line);
    ops.push({ type: 'merge', coll: 'purchaseOrders', id: to.id, data: { lines: toLines } });
  } else {
    ops.push({ type: 'create', coll: 'purchaseOrders', data: { status: 'list', supplier: toSupplier || '', lines: [line] } });
  }
  store.batch(ops, `${item?.name || 'Item'} moved to ${toSupplier || 'no supplier'}`);
}

/** Shopping list -> purchase order with the next PO number. */
export function makePO(listId) {
  const list = store.purchaseOrder(listId);
  const number = nextPoNumber(store.purchaseOrders().map((p) => p.number));
  store.update('purchaseOrders', listId, { status: 'ordered', number, orderedAt: todayIso() }, `${number} made for ${list.supplier || 'no supplier'}`);
  return number;
}

/** A purchase made without a list (e.g. a Home Depot run): an empty order ready to receive. */
export function newPurchase(supplier) {
  const number = nextPoNumber(store.purchaseOrders().map((p) => p.number));
  const id = store.create('purchaseOrders', { status: 'ordered', number, supplier: supplier || '', orderedAt: todayIso(), lines: [] }, `${number} started`);
  return id;
}

/**
 * Receive an invoice against a PO.
 * got: [{ lineIndex, qty, invoiceUnitCents }] for the lines that arrived (qty > 0).
 * Tax and freight are spread across these lines by value (addendum A.5), then each item's
 * weighted average is updated. Lines short-shipped leave the PO as 'part' for a later delivery.
 */
export function receive(poId, got, { taxCents = 0, freightCents = 0, invoiceNo = '', date = todayIso() } = {}) {
  const po = store.purchaseOrder(poId);
  const arrived = got.filter((g) => g.qty > 0);
  if (!arrived.length) throw new Error('Nothing to receive');
  const landed = landLines(arrived.map((g) => ({ qty: g.qty, invoiceUnitCents: g.invoiceUnitCents })), { taxCents, freightCents });
  const lines = structuredClone(po.lines || []);
  const items = new Map();
  const ops = [];
  const at = new Date(date + 'T12:00:00').toISOString();
  arrived.forEach((g, k) => {
    const line = lines[g.lineIndex];
    const base = items.get(line.itemId) || store.item(line.itemId);
    const move = { kind: 'receive', itemId: line.itemId, jobId: null, qty: g.qty, unitCostCents: landed[k].landedUnitCents, invoiceUnitCents: g.invoiceUnitCents, at, poId, poNumber: po.number || null, supplier: po.supplier || '', unit: base.unit, itemName: base.name };
    const next = applyMove(base, move);
    items.set(line.itemId, { ...base, ...next, lastPriceCents: g.invoiceUnitCents, lastLandedCents: landed[k].landedUnitCents, lastPurchaseAt: date, supplier: base.supplier || po.supplier || '' });
    ops.push({ type: 'create', coll: 'stockMoves', data: move });
    line.received = qtyRound((line.received || 0) + g.qty);
    line.invoiceUnitCents = g.invoiceUnitCents;
    line.landedUnitCents = landed[k].landedUnitCents;
  });
  for (const [id, it] of items) {
    ops.push({ type: 'merge', coll: 'items', id, data: { onHand: it.onHand, avgCostCents: it.avgCostCents, lastPriceCents: it.lastPriceCents, lastLandedCents: unitRound(it.lastLandedCents), lastPurchaseAt: it.lastPurchaseAt, supplier: it.supplier } });
  }
  const complete = lines.every((l) => (l.received || 0) >= l.qty);
  const receipts = [...(po.receipts || []), { at: now(), date, invoiceNo, taxCents, freightCents, lines: arrived.map((g, k) => ({ lineIndex: g.lineIndex, qty: g.qty, invoiceUnitCents: g.invoiceUnitCents, landedUnitCents: landed[k].landedUnitCents })) }];
  ops.push({ type: 'merge', coll: 'purchaseOrders', id: poId, data: { lines, receipts, status: complete ? 'received' : 'part', draftReceipt: null, taxCents: (po.taxCents || 0) + taxCents, freightCents: (po.freightCents || 0) + freightCents, receivedAt: date } });
  // All of it is in, so its deliveries have come.
  if (complete) for (const d of store.deliveries()) if (d.poId === poId && !d.done) ops.push({ type: 'merge', coll: 'deliveries', id: d.id, data: { done: true, deliveredOn: date } });
  store.batch(ops, `${po.number || 'Purchase'} received: ${arrived.length} ${arrived.length === 1 ? 'line' : 'lines'}, ${items.size} average ${items.size === 1 ? 'cost' : 'costs'} updated`);
}

// ---------- Job costs outside inventory (addendum B) ----------
export function saveJobCost(id, data) {
  const job = store.job(data.jobId);
  const label = `${data.vendor || data.description || 'Cost'} ${id ? 'updated' : 'added'} on ${job?.name || 'job'}`;
  if (id) store.update('jobCosts', id, data, label);
  else store.create('jobCosts', { source: 'manual', ...data }, label);
}

/** Count Airtable uses in a job's cost. Stock isn't touched: it left the shelf before the hub. */
export function countAirtableUses(jobId, moves) {
  const data = moves.map((m) => useAsJobCost(m, store.item(m.itemId), jobId));
  const total = data.reduce((s, c) => s + c.amountCents, 0);
  // One fixed id per use, so counting it on two devices still counts it once.
  store.batch(data.map((d) => ({ type: 'create', coll: 'jobCosts', id: `use_${d.historyId}`, data: d })),
    `${money(total)} from Airtable counted in ${store.job(jobId)?.name || 'job'}`);
}

/** Take counted Airtable uses back out of the job's cost. The Airtable record stays. */
export function uncountAirtableUses(jobId, costs) {
  store.batch(costs.map((c) => ({ type: 'delete', coll: 'jobCosts', id: c.id })), `Airtable materials taken out of ${store.job(jobId)?.name || 'job'}`);
}

// ---------- Correcting an entry in an item's history ----------
/** Ops that keep the item in step with a changed or deleted entry. `fixCount` moves the count on hand by `diff`. */
function entryItemOps(move, diff, fixCount, movesAfter) {
  const item = store.item(move.itemId);
  if (!item) return [];
  const data = {};
  if (fixCount && diff) data.onHand = qtyRound((item.onHand || 0) + diff);
  // The date of the last price follows the purchase it came from.
  const day = (m) => (m.at || '').slice(0, 10);
  if (move.kind === 'history-buy' && item.lastPurchaseAt && item.lastPurchaseAt.slice(0, 10) === day(move)) {
    const last = purchaseRows(movesAfter)[0];
    if (last && day(last) !== day(move)) data.lastPurchaseAt = day(last);
  }
  return Object.keys(data).length ? [{ type: 'merge', coll: 'items', id: item.id, data }] : [];
}

/**
 * Correct a pull or an Airtable purchase or use. `edit` is described at editEntryMove. `cost` is the
 * job cost that counts an Airtable use, if any, and `costCents` what it should now come to.
 */
export function editEntry(move, edit, { fixCount = false, cost = null, costCents = null } = {}) {
  const { patch, diff } = editEntryMove(move, edit);
  const item = store.item(move.itemId);
  const ops = [];
  if (Object.keys(patch).length) {
    ops.push({ type: 'merge', coll: 'stockMoves', id: move.id, data: isHistory(move) ? { ...patch, editedAt: now() } : patch });
    ops.push(...entryItemOps(move, diff, fixCount, store.movesForItem(move.itemId).map((m) => (m.id === move.id ? { ...m, ...patch } : m))));
  }
  if (cost) {
    const { description, date } = useAsJobCost({ ...move, ...patch }, item, cost.jobId);
    const was = useAsJobCost(move, item, cost.jobId);
    const data = {};
    if (costCents != null && costCents !== cost.amountCents) data.amountCents = costCents;
    // A description or date typed over on the job stays.
    if (description !== was.description && cost.description === was.description) data.description = description;
    if (date !== was.date && cost.date === was.date) data.date = date;
    if (Object.keys(data).length) ops.push({ type: 'merge', coll: 'jobCosts', id: cost.id, data });
  }
  if (ops.length) store.batch(ops, `${item?.name || move.itemName || 'Entry'} corrected`);
}

/** Delete a pull (with its returns) or an Airtable entry, and the job cost that counted it. */
export function deleteEntry(move, { fixCount = false, cost = null } = {}) {
  const gone = [move, ...(move.kind === 'pull' ? store.movesForItem(move.itemId).filter((m) => m.kind === 'return' && m.returnOf === move.id) : [])];
  const ids = new Set(gone.map((m) => m.id));
  const diff = qtyRound(-gone.reduce((s, m) => s + (m.qty || 0), 0));
  store.batch([
    ...gone.map((m) => ({ type: 'delete', coll: 'stockMoves', id: m.id })),
    ...entryItemOps(move, diff, fixCount, store.movesForItem(move.itemId).filter((m) => !ids.has(m.id))),
    ...(cost ? [{ type: 'delete', coll: 'jobCosts', id: cost.id }] : []),
  ], `Deleted an entry for ${store.item(move.itemId)?.name || move.itemName || 'stock'}`);
}
