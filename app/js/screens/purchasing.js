// Purchasing (screens/24-PurchasingLaptop.png): shopping lists by supplier, purchase orders, receiving.
// Receiving spreads tax and freight into each line's landed cost and updates weighted averages (addendum A.5).
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, moneyInput, parseMoney, shortDate, todayIso, plural } from '../lib/format.js';
import * as store from '../data/store.js';
import * as stock from '../data/stock.js';
import { landLines, invoiceTotals, qtyText, qtyRound, unitInfo } from '../lib/inventory.js';
import { favoritesFirst } from '../lib/stock-usage.js';
import { favMark } from '../ui/stock-sheets.js';
import { navigate } from '../lib/router.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { draggable } from '../ui/drag.js';
import { toast } from '../ui/toast.js';
import { fileUrl } from '../data/files.js';
import { deliveryRow, openDeliverySheet } from '../ui/deliveries.js';
import { snapReceipt } from '../ui/claude-panel.js';

const STATUS = { list: 'Shopping list', ordered: 'Ordered', part: 'Part received', received: 'Received' };
const cents = (c) => (c == null ? '—' : money(Math.round(c)));
const supplierName = (p) => p.supplier || 'No supplier';

export function renderPurchasing(root, { id } = {}) {
  const phone = matchMedia('(max-width: 819px)').matches;
  const pos = store.purchaseOrders();
  const open = pos.filter((p) => p.status !== 'received').sort((a, b) => (a.status === 'list') - (b.status === 'list') || supplierName(a).localeCompare(supplierName(b)));
  const done = pos.filter((p) => p.status === 'received').sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || '')).slice(0, 12);
  const selected = id ? store.purchaseOrder(id) : null;
  if (!id && !phone && open.length) { navigate(`/purchasing/${open[0].id}`, { replace: true }); return; }

  const head = h('div.page-head',
    h('div.grow', h('p.eyebrow', 'Shopping list and purchase orders'), h('h1', 'Purchasing')),
    h('button.btn', { type: 'button', onclick: snapReceipt, title: 'Photograph a receipt or attach a PDF; Claude proposes the lines' }, icon('camera', { size: 18 }), 'Snap receipt'),
    h('button.btn.primary', { type: 'button', onclick: startPurchase }, icon('plus', { size: 18 }), 'New purchase'));

  const column = h('div', { style: { display: 'grid', gap: '12px', alignContent: 'start' } },
    open.length ? open.map((p) => poCard(p, p.id === id)) : h('div.card.empty', { style: { padding: '28px 16px' } }, h('h2', 'Nothing to buy'), h('p', 'Add items from Inventory with "List", or drag a row onto Shopping list.')),
    done.length ? h('details', { style: { marginTop: '8px' } },
      h('summary', { style: { cursor: 'pointer', color: 'var(--secondary)', minHeight: '44px', display: 'flex', alignItems: 'center' } }, `Recently received (${done.length})`),
      h('div', { style: { display: 'grid', gap: '8px', marginTop: '8px' } }, done.map((p) => poCard(p, p.id === id)))) : null);

  const panel = selected ? poPanel(selected) : id ? h('div.card.empty', h('h2', 'Not found'), h('p', 'This order may have been deleted.')) : null;

  if (phone) {
    if (selected) root.append(h('a', { href: '#/purchasing', style: { display: 'inline-flex', alignItems: 'center', gap: '4px', marginBottom: '12px' } }, icon('chevronLeft'), 'Purchasing'), panel);
    else root.append(head, column);
    return;
  }
  root.classList.add('wide');
  root.append(head, h('div.po-split', column, panel || h('div')));
}

function startPurchase() {
  const suppliers = [...new Set([...store.items().map((i) => i.supplier), ...store.purchaseOrders().map((p) => p.supplier)].filter(Boolean))].sort();
  const input = h('input.input', { list: 'po-suppliers', placeholder: 'e.g. Home Depot', autocomplete: 'off' });
  const go = () => { const id = stock.newPurchase(input.value.trim()); close(); navigate(`/purchasing/${id}`); };
  const { close } = openSheet({
    title: 'New purchase',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', { style: { margin: 0 } }, 'For an order, or a run to the store. Add the lines, then receive it to update stock and average costs.'),
      h('datalist', { id: 'po-suppliers' }, suppliers.map((s) => h('option', { value: s }))),
      h('label.field', 'Supplier', input)),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: go }, 'Start')],
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  setTimeout(() => input.focus(), 50);
}

function poCard(p, active) {
  const lines = p.lines || [];
  const chip = p.status === 'list' ? null : h(`span.chip${p.status === 'received' ? '.st-good' : p.status === 'part' ? '.st-warn' : '.status-chip'}`, p.status === 'received' ? icon('check') : null, STATUS[p.status]);
  const lineEls = lines.slice(0, 6).map((l, i) => {
    const it = store.item(l.itemId);
    const row = h('div.po-line', { 'data-line': i },
      h('span', it?.name || 'Deleted item'),
      h('span.num', `${qtyText(l.qty)} ${it?.unit || ''}`));
    if (p.status === 'list') {
      draggable(row, {
        data: { poId: p.id, lineIndex: i },
        targets: '[data-drop-supplier]',
        canDrop: (t) => t.dataset.dropSupplier !== (p.supplier || ''),
        onDrop: (t, d) => stock.moveListLine(d.poId, d.lineIndex, t.dataset.dropSupplier),
      });
    }
    return row;
  });
  return h(`div.card.po-card${active ? '.active' : ''}`, p.status === 'list' ? { 'data-drop-supplier': p.supplier || '' } : {},
    h('a.po-card-head', { href: `#/purchasing/${p.id}` },
      h('span', { style: { flex: 1, minWidth: 0 } },
        h('strong', supplierName(p)),
        h('span.sub.num', p.status === 'list' ? 'Shopping list' : `${p.number || ''}${p.orderedAt ? ` · ordered ${shortDate(p.orderedAt)}` : ''}${p.status === 'received' && p.receivedAt ? ` · in ${shortDate(p.receivedAt)}` : ''}`)),
      chip),
    lineEls.length ? h('div', lineEls) : h('p.muted', { style: { margin: '4px 0 0', fontSize: '13.5px' } }, 'No lines yet'),
    lines.length > 6 ? h('p.muted', { style: { margin: '4px 0 0', fontSize: '13px' } }, `+ ${lines.length - 6} more`) : null,
    p.status === 'list' ? h('div', { style: { marginTop: '10px' } }, h('button.btn', { type: 'button', onclick: () => { const n = stock.makePO(p.id); toast(`${n} made. Send it to ${supplierName(p)}, then receive it here.`); } }, 'Make PO')) : null);
}

// ---------- Right-hand panel ----------
function poPanel(p) {
  if (p.status === 'list') return listPanel(p);
  if (p.status === 'received') return receivedPanel(p);
  return receivePanel(p);
}

function itemPicker(onPick) {
  const input = h('input', { type: 'search', placeholder: 'Add an item: search name or code', 'aria-label': 'Add an item', autocomplete: 'off' });
  const res = h('div.pick-list', { hidden: true });
  // Favorites as soon as you're in the box; matches, favorites first, once you type.
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    clear(res);
    const live = store.items().filter((i) => !i.archived);
    const hits = q
      ? live.filter((i) => [i.name, i.code, i.supplierCode].some((v) => String(v || '').toLowerCase().includes(q))).sort(favoritesFirst).slice(0, 8)
      : live.filter((i) => i.favorite).sort((a, b) => a.name.localeCompare(b.name));
    res.hidden = !q && !hits.length;
    if (!hits.length) res.append(h('p.muted', { style: { margin: '6px' } }, 'No match. Add it in Inventory first.'));
    for (const i of hits) res.append(h('button.pick', { type: 'button', onclick: () => { onPick(i); input.value = ''; res.hidden = true; } },
      h('span', { style: { flex: 1 } }, h('span.pick-title', i.name, favMark(i)), h('span.pick-sub', [i.supplier, i.code, cents(i.lastPriceCents ?? i.avgCostCents)].filter(Boolean).join(' · '))),
      h('span.num', `${qtyText(i.onHand || 0)} ${i.unit}`)));
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', draw);
  return h('div', { style: { display: 'grid', gap: '6px' } }, h('label.search', icon('search', { size: 18 }), input), res);
}

function listPanel(p) {
  const lines = structuredClone(p.lines || []);
  const save = (label) => store.update('purchaseOrders', p.id, { lines }, label);
  const sup = h('input.input', { value: p.supplier || '', 'aria-label': 'Supplier', style: { maxWidth: '280px' } });
  sup.addEventListener('change', () => {
    const name = sup.value.trim();
    if (stock.shoppingList(name) && name !== (p.supplier || '')) { toast(`There's already a ${name} list. Drag lines onto it instead.`); sup.value = p.supplier || ''; return; }
    store.update('purchaseOrders', p.id, { supplier: name }, 'Supplier changed');
  });
  const body = h('tbody');
  lines.forEach((l, i) => {
    const it = store.item(l.itemId);
    const qty = h('input.input.num', { inputmode: 'decimal', value: qtyText(l.qty), style: { width: '90px', minHeight: '40px' }, 'aria-label': `${it?.name} quantity` });
    qty.addEventListener('change', () => { const v = parseFloat(qty.value); if (v > 0) { lines[i].qty = qtyRound(v); save('Quantity changed'); } });
    body.append(h('tr',
      h('td', h('span.title', it?.name || 'Deleted item'), h('span.sub.num', [it?.supplierCode, it ? `${qtyText(it.onHand || 0)} on hand` : null].filter(Boolean).join(' · '))),
      h('td.r', qty, h('span.muted', ` ${it?.unit || ''}`)),
      h('td.r.num', cents(l.poPriceCents)),
      h('td.r.num', l.poPriceCents != null ? money(Math.round(l.qty * l.poPriceCents)) : '—'),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${it?.name}`, onclick: () => { lines.splice(i, 1); if (lines.length) save(`${it?.name} off the list`); else { store.remove('purchaseOrders', p.id, 'Shopping list cleared'); navigate('/purchasing'); } } }, icon('close', { size: 20 })))));
  });
  const est = lines.reduce((s, l) => s + Math.round(l.qty * (l.poPriceCents || 0)), 0);
  return h('div.card.pad', { style: { display: 'grid', gap: '16px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } }, h('h2.section-title', 'Shopping list'), sup),
    h('table.table', h('thead', h('tr', h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'Last price'), h('th.r', 'Estimate'), h('th', h('span.sr-only', 'Remove')))), body,
      h('tfoot', h('tr', h('th', { colspan: 3 }, 'Estimate'), h('th.r.num', money(est)), h('th')))),
    itemPicker((it) => {
      const i = lines.findIndex((l) => l.itemId === it.id);
      if (i >= 0) lines[i].qty += 1; else lines.push({ itemId: it.id, qty: 1, poPriceCents: it.lastPriceCents ?? it.avgCostCents ?? null, received: 0 });
      save(`${it.name} on the list`);
    }),
    h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
      h('button.btn.primary', { type: 'button', disabled: !lines.length, onclick: () => stock.makePO(p.id) }, 'Make PO'),
      h('button.btn.ghost.danger', { type: 'button', onclick: async () => { if (await confirmSheet({ title: 'Clear this list?', message: `${plural(lines.length, 'line')} for ${supplierName(p)} will be removed.`, confirmLabel: 'Clear' })) { store.remove('purchaseOrders', p.id, 'Shopping list cleared'); navigate('/purchasing'); } } }, 'Clear list')),
    h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'Drag a line onto another supplier\'s list to buy it there instead.'));
}

function receivePanel(p) {
  const lines = structuredClone(p.lines || []);
  // What's arriving now, per line: defaults to everything still outstanding at the PO price.
  const got = lines.map((l) => ({ qty: qtyRound(Math.max(0, l.qty - (l.received || 0))), invoiceUnitCents: l.invoiceUnitCents ?? l.poPriceCents ?? 0 }));
  // Filled in by Claude from a receipt (Ask Claude): what arrived, at what price, plus tax and freight.
  const draft = p.draftReceipt || null;
  if (draft) {
    const left = [...(draft.lines || [])];
    lines.forEach((l, i) => {
      const k = left.findIndex((d) => d.itemId === l.itemId);
      if (l.qty - (l.received || 0) <= 0) return;
      if (k < 0) { got[i].qty = 0; return; }
      const [d] = left.splice(k, 1);
      got[i] = { qty: qtyRound(Math.min(d.qty, l.qty - (l.received || 0))), invoiceUnitCents: d.unitCents };
    });
  }
  const tax = h('input.input.num', { inputmode: 'decimal', placeholder: '0.00', value: draft?.taxCents ? moneyInput(draft.taxCents) : '', style: { width: '120px', minHeight: '40px' }, 'aria-label': 'Tax' });
  const freight = h('input.input.num', { inputmode: 'decimal', placeholder: '0.00', value: draft?.freightCents ? moneyInput(draft.freightCents) : '', style: { width: '120px', minHeight: '40px' }, 'aria-label': 'Freight and delivery' });
  const invoiceNo = h('input.input', { placeholder: 'e.g. 88213', value: draft?.invoiceNo || '', style: { maxWidth: '180px' } });
  const date = h('input.input', { type: 'date', value: draft?.date || todayIso(), style: { maxWidth: '180px' } });
  const sup = h('input.input', { value: p.supplier || '', 'aria-label': 'Supplier', style: { maxWidth: '240px', minHeight: '36px' }, list: 'po-suppliers' });
  sup.addEventListener('change', () => store.update('purchaseOrders', p.id, { supplier: sup.value.trim() }, 'Supplier changed'));
  const body = h('tbody');
  const foot = h('tfoot');
  const err = h('p.err', { role: 'alert', style: { color: 'var(--bad)', margin: 0 } });

  const extras = () => ({ taxCents: parseMoney(tax.value) || 0, freightCents: parseMoney(freight.value) || 0 });
  function draw() {
    clear(body); clear(foot);
    const arriving = got.map((g, i) => ({ ...g, i })).filter((g) => g.qty > 0);
    const landed = landLines(arriving, extras());
    const landedBy = new Map(arriving.map((g, k) => [g.i, landed[k]]));
    lines.forEach((l, i) => {
      const it = store.item(l.itemId);
      const out = qtyRound(l.qty - (l.received || 0));
      const qty = h('input.input.num', { inputmode: 'decimal', value: qtyText(got[i].qty), style: { width: '72px', minHeight: '40px' }, 'aria-label': `${it?.name} received` });
      qty.addEventListener('change', () => { const v = parseFloat(qty.value); got[i].qty = Number.isFinite(v) && v >= 0 ? qtyRound(v) : 0; draw(); });
      const price = h('input.input.num', { inputmode: 'decimal', value: moneyInput(got[i].invoiceUnitCents), style: { width: '92px', minHeight: '40px' }, 'aria-label': `${it?.name} invoice price` });
      price.addEventListener('change', () => { const c = parseMoney(price.value); if (c != null && !Number.isNaN(c)) got[i].invoiceUnitCents = c; draw(); });
      const ld = landedBy.get(i);
      const diff = l.poPriceCents ? (got[i].invoiceUnitCents - l.poPriceCents) / l.poPriceCents : 0;
      const check = out <= 0 ? h('span.chip.st-good', icon('check'), 'Received')
        : Math.abs(diff) < 0.005 ? h('span.chip.st-good', icon('check'), 'Matches')
        : h('span.chip.st-warn', icon('warn'), `Price ${diff > 0 ? 'up' : 'down'} ${Math.round(Math.abs(diff) * 100) || '<1'}%`);
      const staleClears = it && !it.lastPurchaseAt || (it?.lastPurchaseAt && Date.now() - Date.parse(it.lastPurchaseAt) > store.settings().stalePriceDays * 86400000);
      body.append(h('tr',
        h('td', h('span.title', it?.name || 'Deleted item'), h('span.sub.num', it?.supplierCode || it?.code || '')),
        h('td.r.num', `${qtyText(out)}${l.received ? ` of ${qtyText(l.qty)}` : ''}`),
        h('td.r', out > 0 ? qty : '—'),
        h('td.r.num.muted', cents(l.poPriceCents)),
        h('td.r', out > 0 ? price : cents(l.invoiceUnitCents)),
        h('td.r.num', ld ? money(ld.lineCents) : '—'),
        h('td.r.num', { title: 'Invoice price plus this line\'s share of tax and freight' }, ld ? cents(ld.landedUnitCents) : '—'),
        h('td', h('div', { style: { display: 'grid', gap: '4px', justifyItems: 'start' } }, check, out > 0 && got[i].qty > 0 && staleClears ? h('span.chip.st-good', 'Clears stale flag') : null)),
        h('td', !l.received ? h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${it?.name}`, onclick: () => { lines.splice(i, 1); got.splice(i, 1); store.update('purchaseOrders', p.id, { lines }, `${it?.name} removed from ${p.number}`); } }, icon('close', { size: 18 })) : null)));
    });
    const t = invoiceTotals(arriving, extras());
    const row = (label, value, el) => h('tr', h('th', { colspan: 5, style: { textAlign: 'right', fontWeight: 500 } }, label), h('td.r.num', el || value), h('td', { colspan: 3 }));
    foot.append(
      row('Subtotal', money(t.subtotalCents)),
      row('Tax', null, tax),
      row('Freight and delivery', null, freight),
      h('tr', h('th', { colspan: 5, style: { textAlign: 'right' } }, 'Invoice total'), h('th.r.num', money(t.totalCents)), h('td', { colspan: 3 })));
  }
  tax.addEventListener('input', draw);
  freight.addEventListener('input', draw);
  draw();

  const doReceive = () => {
    const arrive = got.map((g, i) => ({ lineIndex: i, qty: g.qty, invoiceUnitCents: g.invoiceUnitCents })).filter((g) => g.qty > 0);
    if (!arrive.length) { err.textContent = 'Enter what arrived.'; return; }
    const tx = parseMoney(tax.value); const fr = parseMoney(freight.value);
    if (Number.isNaN(tx) || Number.isNaN(fr)) { err.textContent = 'Tax and freight must be amounts like 77.43.'; return; }
    try {
      stock.receive(p.id, arrive, { taxCents: tx || 0, freightCents: fr || 0, invoiceNo: invoiceNo.value.trim(), date: date.value || todayIso() });
    } catch (e) { err.textContent = e.message; }
  };

  const suppliers = [...new Set(store.items().map((i) => i.supplier).filter(Boolean))].sort();
  return h('div.card.pad', { style: { display: 'grid', gap: '16px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', `Receive ${p.number || ''}`), sup,
      p.orderedAt ? h('span.muted.num', { style: { fontSize: '13px' } }, `ordered ${shortDate(p.orderedAt)}`) : null),
    h('datalist', { id: 'po-suppliers' }, suppliers.map((s) => h('option', { value: s }))),
    h('div', store.deliveries().filter((d) => d.poId === p.id && !d.done).map((d) => deliveryRow(d)),
      h('button.btn', { type: 'button', onclick: () => openDeliverySheet({ draft: { poId: p.id } }) }, icon('truck', { size: 18 }), 'Track a delivery')),
    p.status === 'part' ? h('div.notice', icon('warn', { size: 18 }), 'Part received. Enter what came in this time; tax and freight here are for this delivery only.') : null,
    draft ? h('div.notice.claude-filled', icon('spark', { size: 18 }), h('span', { style: { flex: 1 } }, 'Lines filled by Claude from the receipt. Check the quantities and unit prices, then press Mark received.'), attachmentLinks(p)) : (p.attachments?.length ? h('div', attachmentLinks(p)) : null),
    lines.length ? h('div', { style: { overflowX: 'auto', position: 'relative' } }, h('table.table.recv-table',
      h('thead', h('tr', h('th', 'Item'), h('th.r', 'Due'), h('th.r', 'Arrived'), h('th.r', 'PO price'), h('th.r', 'Invoice price'), h('th.r', 'Line'), h('th.r', 'Landed'), h('th', 'Check'), h('th', h('span.sr-only', 'Remove')))),
      body, foot)) : h('p.muted', { style: { margin: 0 } }, 'Add what you bought below.'),
    lines.length ? h('p.muted', { style: { margin: '-6px 0 0', fontSize: '13px' } }, 'Landed = invoice price plus the line\'s share of tax and freight, by value. That is the cost that goes into the average.') : null,
    itemPicker((it) => {
      lines.push({ itemId: it.id, qty: 1, poPriceCents: it.lastPriceCents ?? it.avgCostCents ?? null, received: 0 });
      store.update('purchaseOrders', p.id, { lines }, `${it.name} added to ${p.number}`);
    }),
    h('div.grid.cols-3', h('label.field', 'Invoice number', invoiceNo), h('label.field', 'Received on', date), h('div')),
    err,
    h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' } },
      h('button.btn.primary.lg', { type: 'button', disabled: !lines.length, onclick: doReceive }, icon('check'), 'Mark received'),
      h('span.muted', { style: { fontSize: '13px' } }, 'Short-shipped? Lower "Arrived" and the rest stays open for the next delivery.'),
      h('button.btn.ghost.danger', { type: 'button', style: { marginLeft: 'auto' }, hidden: !!(p.receipts?.length), onclick: async () => {
        if (await confirmSheet({ title: `Delete ${p.number}?`, message: 'Nothing has been received on it, so stock is unchanged.' })) { store.remove('purchaseOrders', p.id, `Deleted ${p.number}`); navigate('/purchasing'); }
      } }, 'Delete order')));
}

function receivedPanel(p) {
  const lines = p.lines || [];
  const receipts = p.receipts || [];
  return h('div.card.pad', { style: { display: 'grid', gap: '16px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', `${p.number || 'Purchase'}`), h('span.muted.num', `${supplierName(p)} · received ${shortDate(p.receivedAt)}`)),
    p.attachments?.length ? h('div', attachmentLinks(p)) : null,
    h('table.table',
      h('thead', h('tr', h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'Invoice price'), h('th.r', 'Landed'))),
      h('tbody', lines.map((l) => { const it = store.item(l.itemId); return h('tr', h('td', it ? h('a', { href: `#/inventory/${it.id}` }, it.name) : 'Deleted item'), h('td.r.num', `${qtyText(l.received || 0)} ${it ? unitInfo(it.unit).id : ''}`), h('td.r.num', cents(l.invoiceUnitCents)), h('td.r.num', cents(l.landedUnitCents))); }))),
    h('div', receipts.map((r) => h('p.muted.num', { style: { margin: '2px 0', fontSize: '13.5px' } }, `${shortDate(r.date)}${r.invoiceNo ? ` · invoice ${r.invoiceNo}` : ''} · tax ${money(r.taxCents)} · freight ${money(r.freightCents)}`))),
    h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'To correct a receipt, undo it right away (Ctrl-Z), or use Count on the item.'));
}

/** Links to receipt photos or PDFs kept with a purchase (attached through Ask Claude). */
function attachmentLinks(p) {
  return (p.attachments || []).map((a) => h('button.btn', { type: 'button', style: { minHeight: '36px' }, onclick: async () => {
    const w = window.open('', '_blank');
    try { const url = await fileUrl(a.path); if (w) w.location = url; else location.href = url; } catch { w?.close(); toast('That receipt is still uploading or could not be found.'); }
  } }, icon('attach', { size: 16 }), a.type === 'application/pdf' ? 'Receipt PDF' : 'Receipt photo'));
}
