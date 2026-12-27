// Inventory and materials costing maths. Pure functions, no DOM, so they run under `node --test`.
// Source: design/HANDOFF-SPEC.md section 9, overridden by design/HANDOFF-ADDENDUM.md section A.5.
//
// Totals are integer cents. A UNIT cost may carry a fraction of a cent (a $0.25 clip with tax
// spread in can cost 27.67¢), so unit costs are kept to 1/100 of a cent and every total that
// leaves this file (a pull, a line, a value on hand) is rounded to whole cents.
//
//   landed unit cost = invoice unit price + (line value ÷ subtotal × (tax + freight)) ÷ qty
//   average cost     = (onHand × avg + qty × landed unit cost) ÷ (onHand + qty)
//   pull cost        = qty × average cost at the moment of the pull
//
// Only whole sheets (and whole "each" items) are ever pulled: 2.5 sheets used = 3 charged.

/** Round a unit cost to 1/100 of a cent. */
export const unitRound = (c) => Math.round(c * 100) / 100;

/** Units in the order they appear in pickers. `whole` units are only ever pulled in whole numbers. */
export const UNITS = [
  { id: 'sh', label: 'sheet', plural: 'sheets', whole: true, step: 1 },
  { id: 'bf', label: 'board foot', plural: 'board feet', step: 1 },
  { id: 'sq ft', label: 'square foot', plural: 'square feet', step: 1 },
  { id: 'lf', label: 'linear foot', plural: 'linear feet', step: 1 },
  { id: 'gal', label: 'gallon', plural: 'gallons', step: 0.125 },
  { id: 'qt', label: 'quart', plural: 'quarts', step: 1 },
  { id: 'ea', label: 'each', plural: 'each', whole: true, step: 1 },
  { id: 'pr', label: 'pair', plural: 'pairs', whole: true, step: 1 },
  { id: 'box', label: 'box', plural: 'boxes', whole: true, step: 1 },
  { id: 'roll', label: 'roll', plural: 'rolls', whole: true, step: 1 },
];
export const unitInfo = (id) => UNITS.find((u) => u.id === id) || { id, label: id, plural: id, step: 1 };

export const CATEGORIES = [
  { id: 'wood', label: 'Wood' },
  { id: 'finishes', label: 'Finishes' },
  { id: 'hardware', label: 'Hardware' },
];

/** Quantities are kept to 3 decimals so 0.1 + 0.2 never shows as 0.30000000000000004. */
export const qtyRound = (q) => Math.round(q * 1000) / 1000;

/** The quantity actually pulled: whole units round UP (2.5 sheets used = 3 charged). */
export function pullQty(unit, qty) {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return unitInfo(unit).whole ? Math.ceil(qty - 1e-9) : qtyRound(qty);
}

/** Cost of pulling `qty` of an item at its current average. Whole cents. */
export function pullCostCents(item, qty) {
  return Math.round(qty * (item.avgCostCents || 0));
}

/** Value of what is on the shelf. Whole cents. Negative counts are valued at zero. */
export function stockValueCents(item) {
  return Math.round(Math.max(0, item.onHand || 0) * (item.avgCostCents || 0));
}

/**
 * Spread tax and freight across invoice lines in proportion to each line's value (addendum A.5).
 * lines: [{ qty, invoiceUnitCents }]. Returns new lines with lineCents, extraCents and landedUnitCents.
 * The extras are shared out with a largest-remainder rule, so they always add up to the cent.
 */
export function landLines(lines, { taxCents = 0, freightCents = 0 } = {}) {
  const extra = (taxCents || 0) + (freightCents || 0);
  const values = lines.map((l) => Math.round((l.qty || 0) * (l.invoiceUnitCents || 0)));
  const subtotal = values.reduce((a, b) => a + b, 0);
  let shares = values.map(() => 0);
  if (extra && subtotal > 0) {
    const raw = values.map((v) => (v / subtotal) * extra);
    shares = raw.map(Math.floor);
    let left = extra - shares.reduce((a, b) => a + b, 0);
    const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; left > 0; k = (k + 1) % order.length, left--) shares[order[k][1]] += 1;
  } else if (extra && lines.length) {
    // Nothing has a price yet (all free?): put the extras on the first line so they aren't lost.
    shares[0] = extra;
  }
  return lines.map((l, i) => ({
    ...l,
    lineCents: values[i],
    extraCents: shares[i],
    landedUnitCents: l.qty > 0 ? unitRound((l.invoiceUnitCents || 0) + shares[i] / l.qty) : (l.invoiceUnitCents || 0),
  }));
}

/** Totals for a receiving screen: subtotal, tax, freight and invoice total, all whole cents. */
export function invoiceTotals(lines, { taxCents = 0, freightCents = 0 } = {}) {
  const subtotal = lines.reduce((s, l) => s + Math.round((l.qty || 0) * (l.invoiceUnitCents || 0)), 0);
  return { subtotalCents: subtotal, taxCents: taxCents || 0, freightCents: freightCents || 0, totalCents: subtotal + (taxCents || 0) + (freightCents || 0) };
}

/**
 * New weighted average after receiving `qty` at `unitCents`.
 * Stock counted below zero (a pull before the delivery was logged) is treated as zero,
 * so the new average is simply the landed cost rather than something odd.
 */
export function averageAfterReceipt(onHand, avgCents, qty, unitCents) {
  const have = Math.max(0, onHand || 0);
  if (!(qty > 0)) return unitRound(avgCents || 0);
  if (have === 0 || avgCents == null) return unitRound(unitCents);
  return unitRound((have * avgCents + qty * unitCents) / (have + qty));
}

/** Low: a level is set and what's on hand is at or under it. */
export function isLow(item) {
  return item.lowAt != null && item.lowAt !== '' && (item.onHand || 0) <= Number(item.lowAt);
}

/** Stale price: no purchase within `days`. An item never bought has no price date and counts as stale. */
export function isStale(item, days = 90, now = Date.now()) {
  if (!item.lastPurchaseAt) return true;
  const t = Date.parse(item.lastPurchaseAt.length === 10 ? item.lastPurchaseAt + 'T12:00:00' : item.lastPurchaseAt);
  return now - t > days * 86400000;
}

/** How much to put on the shopping list to get back over the low level: at least one step. */
export function suggestedOrderQty(item) {
  const step = unitInfo(item.unit).whole ? 1 : unitInfo(item.unit).step;
  if (item.lowAt == null || item.lowAt === '') return step;
  const need = Number(item.lowAt) * 2 - Math.max(0, item.onHand || 0);
  return Math.max(step, unitInfo(item.unit).whole ? Math.ceil(need) : qtyRound(need));
}

/**
 * Apply a stock move to an item, returning the item's new { onHand, avgCostCents }.
 * move: { qty (+ in, − out), unitCostCents, kind: 'receive' | 'pull' | 'return' | 'count' }
 * Receipts and returns re-average; pulls and counts leave the average alone.
 */
export function applyMove(item, move) {
  const onHand = item.onHand || 0;
  const avg = item.avgCostCents ?? null;
  if (move.kind === 'receive' || move.kind === 'return') {
    return { onHand: qtyRound(onHand + move.qty), avgCostCents: averageAfterReceipt(onHand, avg, move.qty, move.unitCostCents) };
  }
  return { onHand: qtyRound(onHand + move.qty), avgCostCents: avg == null ? null : unitRound(avg) };
}

/** True when everything on a pull has gone back to stock, so the pull and its returns cancel out. */
export function isFullyReturned(pull, returns) {
  if (pull?.kind !== 'pull' || !returns.length) return false;
  return qtyRound(returns.reduce((s, m) => s + (m.returnOf === pull.id ? m.qty || 0 : 0), pull.qty || 0)) === 0;
}

/** Materials on a job from its stock moves, by item. Returns [{ itemId, qty, cents }] with pulls positive. */
export function jobStockSummary(moves) {
  const by = new Map();
  for (const m of moves) {
    const r = by.get(m.itemId) || { itemId: m.itemId, qty: 0, cents: 0 };
    r.qty = qtyRound(r.qty - (m.qty || 0));
    r.cents += Math.round(-(m.qty || 0) * (m.unitCostCents || 0));
    by.set(m.itemId, r);
  }
  return [...by.values()].filter((r) => r.qty !== 0 || r.cents !== 0);
}

/** Next purchase order number: PO-0001, PO-0002, ... */
export function nextPoNumber(existing) {
  const max = existing.reduce((m, n) => Math.max(m, Number(String(n || '').replace(/\D/g, '')) || 0), 0);
  return `PO-${String(max + 1).padStart(4, '0')}`;
}

/** Format a quantity for display: 3, 2.5, 0.125. */
export function qtyText(q) {
  if (q == null || !Number.isFinite(q)) return '—';
  return String(qtyRound(q));
}

// ---------- Sorting the Inventory list by its headings ----------
export const ITEM_SORTS = [
  { id: 'name', label: 'Item' },
  { id: 'onHand', label: 'On hand' },
  { id: 'lowAt', label: 'Low at' },
  { id: 'avg', label: 'Avg cost' },
  { id: 'last', label: 'Last price' },
  { id: 'flags', label: 'Flags' },
];

/** The size a name starts with, as a number: "3/4 x 4 x 8 MDF" is 0.75, "1 1/2 ..." is 1.5. Null without one. */
export function leadingSize(name) {
  const m = /^\s*(?:(\d+)[\s-]+)?(\d+)\/(\d+)(?!\d)/.exec(name || '');
  if (m && Number(m[3])) return Number(m[1] || 0) + Number(m[2]) / Number(m[3]);
  const n = /^\s*(\d+(?:\.\d+)?)/.exec(name || '');
  return n ? Number(n[1]) : null;
}

const byText = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' });
/** By thickness, then the rest of the name. Names that don't start with a size follow, A to Z. */
function byName(a, b) {
  const x = leadingSize(a.name), y = leadingSize(b.name);
  if ((x === null) !== (y === null)) return x === null ? 1 : -1;
  return (x === null ? 0 : x - y) || byText(a, b);
}

/**
 * Compare two items for a picked heading. Blank levels and prices go last in both directions.
 * `rank(item)` orders Flags: lower comes first, null for no flag. Ties go by name.
 */
export function compareItems(sort, desc = false, rank = () => null) {
  if (sort === 'name') return (a, b) => (desc ? byName(b, a) : byName(a, b));
  const value = {
    onHand: (i) => i.onHand || 0,
    lowAt: (i) => (i.lowAt == null || i.lowAt === '' ? null : Number(i.lowAt)),
    avg: (i) => i.avgCostCents ?? null,
    last: (i) => i.lastPriceCents ?? null,
    flags: rank,
  }[sort];
  return (a, b) => {
    const x = value(a), y = value(b);
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    return (x === null ? 0 : desc ? y - x : x - y) || byName(a, b);
  };
}
