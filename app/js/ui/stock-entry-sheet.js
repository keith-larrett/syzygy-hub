// Correct one line of an item's history: an Airtable purchase or job use, or a pull made in the hub.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, moneyInput, parseMoney, todayIso } from '../lib/format.js';
import * as store from '../data/store.js';
import * as stock from '../data/stock.js';
import { pullQty, qtyRound, qtyText, unitInfo } from '../lib/inventory.js';
import { isHistory, countedSince, jobMatcher } from '../lib/history.js';
import { localDate, minuteOfDay, atMinute } from '../lib/time.js';
import { openSheet, confirmSheet } from './sheet.js';

/** `onSave` runs just before a change is written (the job page drops its unsaved edit of the same cost). */
export function openEntrySheet(moveId, { onSave = () => {} } = {}) {
  const move = store.stockMoves().find((m) => m.id === moveId);
  if (!move) return;
  const item = store.item(move.itemId);
  const moves = store.movesForItem(move.itemId);
  const old = isHistory(move);
  const buy = move.kind === 'history-buy';
  const unit = item?.unit || move.unit || '';
  const wasQty = buy ? move.qty || 0 : -(move.qty || 0);
  const wasDay = old ? (move.at || '').slice(0, 10) : localDate(new Date(move.at));
  const back = moves.filter((m) => m.kind === 'return' && m.returnOf === move.id).reduce((s, m) => s + (m.qty || 0), 0);
  const cost = store.jobCosts().find((c) => c.historyId === move.id && store.job(c.jobId)) || null;
  const jobId = cost?.jobId || (old ? (buy ? null : jobMatcher(store.jobs(), store.clients())(move.jobLabel || '', move.at)) : move.jobId);
  const job = jobId ? store.job(jobId) : null;
  const counted = countedSince(move, moves);
  // Adjustments go either way. Everything else is above zero, as it was.
  const minusOk = wasQty < 0 || (buy && !move.poNumber);

  const qty = h('input.input.num', { inputmode: minusOk ? null : 'decimal', value: qtyText(wasQty), autocomplete: 'off' });
  const date = h('input.input', { type: 'date', value: wasDay, max: todayIso() });
  const note = h('input.input', { value: move.note || '', placeholder: 'Optional' });
  const po = buy ? h('input.input', { value: move.poNumber || '' }) : null;
  const supplier = buy ? h('input.input', { value: move.supplier || '' }) : null;
  const amount = cost ? h('input.input.num', { inputmode: 'decimal', value: moneyInput(cost.amountCents) }) : null;
  const fix = h('input', { type: 'checkbox', checked: !counted });
  const fixText = h('span');
  const fixRow = h('label.fix-count', { hidden: true }, fix, fixText);
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });

  /** The quantity typed, or NaN. Pulls of whole units round up, as they do when pulled. */
  const readQty = () => {
    if (!/^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(qty.value)) return NaN;
    const v = old ? qtyRound(Number(qty.value)) : pullQty(unit, Number(qty.value));
    return v === wasQty || (v && (v > 0 || minusOk) && v >= (back || -Infinity)) ? v : NaN;
  };
  const onHand = item?.onHand || 0;
  const drawFix = () => {
    const v = readQty();
    const diff = Number.isNaN(v) ? 0 : qtyRound(buy ? v - wasQty : wasQty - v);
    fixRow.hidden = !item || !diff;
    fixText.replaceChildren(h('span', { style: { fontWeight: 600 } }, 'Correct the count on hand too: ', h('span.num', `${qtyText(onHand)} → ${qtyText(qtyRound(onHand + diff))} ${unit}`)),
      h('span.hint', { style: { display: 'block' } }, counted ? 'You have counted this item since, so the count is probably right already.' : 'The count was worked out from these entries. Untick this if it already matches your shelf.'));
  };
  let typedCost = false;
  amount?.addEventListener('input', () => { typedCost = true; });
  qty.addEventListener('input', () => {
    drawFix();
    const v = readQty();
    if (amount && !typedCost && wasQty && !Number.isNaN(v)) amount.value = moneyInput(Math.round((cost.amountCents || 0) * (v / wasQty)));
  });

  const save = () => {
    const v = readQty();
    const bad = (el, msg) => { err.textContent = msg; el.setAttribute('aria-invalid', 'true'); el.focus(); };
    for (const el of [qty, date, amount]) el?.removeAttribute('aria-invalid');
    if (Number.isNaN(v)) return bad(qty, back ? `Use a quantity of at least the ${qtyText(back)} already returned.` : minusOk ? 'Use a quantity other than zero, or delete the entry.' : 'Use a quantity above zero, or delete the entry.');
    if (!date.value) return bad(date, 'Pick a date.');
    const cents = amount ? parseMoney(amount.value) : null;
    if (amount && (cents == null || Number.isNaN(cents))) return bad(amount, 'Use a number for the cost, like 850 or 850.00.');
    const edit = { qty: v, note: note.value.trim() };
    if (date.value !== wasDay) edit.at = old ? `${date.value}T12:00:00.000Z` : atMinute(date.value, minuteOfDay(move.at));
    if (buy) { edit.poNumber = po.value.trim(); edit.supplier = supplier.value.trim(); }
    onSave();
    stock.editEntry(move, edit, { fixCount: fix.checked, cost, costCents: cents });
    close();
  };
  const del = async () => {
    const diff = qtyRound(buy ? -wasQty : wasQty - back);
    const after = `${qtyText(onHand)} to ${qtyText(qtyRound(onHand + diff))} ${unit}`;
    close();
    const ok = await confirmSheet({
      title: 'Delete this entry?',
      message: [
        `${qtyText(wasQty)} ${unit} of ${item?.name || move.itemName || 'this item'}${job ? ` on ${job.name}` : ''} will be removed${back ? ', with its return' : ''}.`,
        !item || !diff ? '' : counted ? 'The count on hand stays the same, because you have counted this item since.' : `The count on hand goes from ${after}.`,
        cost ? `${money(cost.amountCents)} comes off the job's cost.` : '',
      ].filter(Boolean).join(' '),
    });
    if (!ok) return;
    onSave();
    stock.deleteEntry(move, { fixCount: !counted, cost });
  };

  const who = old ? (buy ? null : move.jobLabel || 'No job named') : [store.client(job?.clientId)?.name, job?.name].filter(Boolean).join(' · ') || 'Deleted job';
  const u = unitInfo(unit);
  const { close } = openSheet({
    title: buy ? 'Edit purchase' : 'Edit job use',
    body: h('form', { style: { display: 'grid', gap: '14px' }, onsubmit: (e) => { e.preventDefault(); save(); } },
      h('div', h('div', { style: { fontWeight: 600 } }, item?.name || move.itemName || 'Deleted item'), who ? h('div.muted', who) : null),
      h('div.grid.cols-2',
        h('label.field', u.id === 'ea' ? 'Quantity' : `Quantity (${u.plural})`, qty, back ? h('span.hint', `${qtyText(back)} of these went back to stock.`) : null),
        h('label.field', 'Date', date)),
      buy ? h('div.grid.cols-2', h('label.field', 'PO number', po), h('label.field', 'Supplier', supplier)) : null,
      h('label.field', 'Note', note),
      amount ? h('label.field', `Cost counted on ${job.name}`, amount, h('span.hint', 'Follows the quantity unless you type over it.')) : null,
      old && !buy && job?.legacy?.materialsCents ? h('p.muted', { style: { margin: 0, fontSize: '13.5px' } }, `${job.name}'s materials total came from Airtable as one figure, so it doesn't change with this entry.`) : null,
      fixRow, err,
      h('button', { type: 'submit', hidden: true })),
    actions: [
      h('button.btn.ghost.danger', { type: 'button', style: { marginRight: 'auto' }, onclick: del }, icon('trash', { size: 18 }), 'Delete'),
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: save }, 'Save'),
    ],
  });
  setTimeout(() => { qty.focus(); qty.select(); }, 50);
}
