// Deliveries: the card on Today, a delivery's row, its form, and what to offer once it has come.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as deliveries from '../data/deliveries.js';
import { CARRIERS, detectCarrier, trackLink, carrierText, upcoming } from '../lib/deliveries.js';
import { localDate, addDays } from '../lib/time.js';
import { blockSpan, clockLabelAmPm, firstFreeSlot, hhmm, toHHMM, span } from '../lib/plan.js';
import { parseHours, HOURS_LIKE } from '../lib/format.js';
import { navigate } from '../lib/router.js';
import { openSheet } from './sheet.js';
import { timeInput, toggleRow } from './plan-editors.js';

const dayText = (date) => {
  const today = localDate();
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
};

/** One delivery: a checkbox, what it is, when, and a way to track it. `job`: say which job it's for. */
export function deliveryRow(d, { job = true } = {}) {
  const day = store.deliveryDay(d);
  const late = !d.done && day < localDate();
  const blk = store.block(d.blockId);
  const link = trackLink(d);
  const about = [carrierText(d), d.tracking, d.window, job && d.jobId ? planner.jobName(d.jobId, { short: true }) : null,
    blk && !d.done ? `unload ${blk.allDay ? '' : `${clockLabelAmPm(blockSpan(blk).a)}, ${span(blockSpan(blk).b - blockSpan(blk).a)}`}`.trim() : null].filter(Boolean).join(' · ');
  return h('div.look-row.delivery-row',
    h('label.delivery-tick', h('input', { type: 'checkbox', checked: !!d.done, 'aria-label': `${d.what} delivered`, onchange: (e) => {
      const on = e.target.checked;
      e.target.blur(); // the list waits to redraw while a field on it is in use
      deliveries.setDelivered(d.id, on);
      if (on) offerNext(d);
    } })),
    h('button.look-text', { type: 'button', onclick: () => openDeliverySheet({ id: d.id }) }, h('span', d.what), about ? h('span.muted', about) : null),
    h('span.look-btns',
      late ? h('span.chip.st-warn', icon('warn'), `Late · ${dayText(day)}`) : h(`span.chip.${d.done ? 'st-good' : 'st-neutral'}`, d.done ? icon('check') : null, d.done ? `Delivered ${dayText(day).replace('Today', 'today')}` : dayText(day)),
      link ? h('a.btn.small', { href: link.url, target: '_blank', rel: 'noopener', title: link.orders ? 'Opens your Amazon orders: Amazon has no tracking page for its own numbers' : `Track ${d.tracking}`, 'aria-label': `${link.orders ? 'Amazon orders for' : 'Track'} ${d.what}` }, link.orders ? 'Orders' : 'Track') : null));
}

/** The card on Today: late ones first, then today and the week ahead. */
export function deliveriesCard(today) {
  const { late, soon, later } = upcoming(store.deliveries(), today, { dayOf: store.deliveryDay });
  const rows = [...late, ...soon];
  return h('section.card.pad.today-look',
    h('div.card-head', h('h2.disp', 'Deliveries'), h('a.linkish', { href: '#/deliveries' }, 'All deliveries')),
    rows.length ? rows.map((d) => deliveryRow(d)) : h('p.muted', { style: { margin: 0 } }, 'Nothing expected in the next week.'),
    later.length ? h('p.muted.small', { style: { margin: '8px 0 0' } }, `${later.length} more after ${dayText(addDays(today, 7))}.`) : null,
    h('button.add-row', { type: 'button', onclick: () => openDeliverySheet() }, icon('plus', { size: 18 }), 'Add a delivery'));
}

/** Something came: offer to receive its order and to count the unloading, if there's either. */
function offerNext(d) {
  const { po, block, minutes, early } = deliveries.afterDelivery(d);
  if (!po && !block && !early) return;
  const act = (label, ic, fn, primary) => h(`button.btn${primary ? '.primary' : ''}`, { type: 'button', style: { justifyContent: 'center', minHeight: '48px' }, onclick: () => { close(); fn(); } }, icon(ic, { size: 18 }), label);
  const { close } = openSheet({
    title: `Delivered: ${d.what}`,
    body: h('div', { style: { display: 'grid', gap: '10px' } },
      po ? [h('p', { style: { margin: 0 } }, `It's linked to ${po.number || 'an order'}${po.supplier ? ` from ${po.supplier}` : ''}. Receiving that updates On hand and average costs.`),
        act(`Receive ${po.number || 'the order'}`, 'box', () => navigate(`/purchasing/${po.id}`), true)] : null,
      block ? [h('p', { style: { margin: po ? '10px 0 0' : 0 } }, `Unloading counts as overhead, under ${store.activity(block.activityId)?.name || 'its activity'}.`),
        act('Start the clock on unloading', 'play', () => planner.startClockFor(block.id), !po),
        act(`Add ${span(minutes)} to Time without the clock`, 'time', () => deliveries.addUnloadTime(d, block, minutes))] : null,
      early ? act(`Take ${dayText(early.date)}'s unloading time off the calendar`, 'calendar', () => planner.deleteBlock(early.id)) : null),
    actions: [h('button.btn', { type: 'button', onclick: () => { close(); deliveries.setDelivered(d.id, false); } }, 'Not delivered yet'), h('button.btn', { type: 'button', onclick: () => close() }, 'Done')],
  });
}

const orderName = (p) => `${p.number || 'Order'}${p.supplier ? ` · ${p.supplier}` : ''}`;

/** Add a delivery (`draft`: what's known already), or change one (`id`). */
export function openDeliverySheet({ id = null, draft = {} } = {}) {
  const d = id ? store.delivery(id) : { what: '', date: localDate(), carrier: '', merchant: '', tracking: '', window: '', notes: '', jobId: null, poId: null, ...draft };
  if (!d) return;
  const blk = id ? store.block(d.blockId) : null;
  const sp = blk && !blk.allDay ? blockSpan(blk) : null;

  const what = h('input.input', { value: d.what, placeholder: 'e.g. 10 sheets of maple plywood', autocomplete: 'off' });
  const date = h('input.input.num', { type: 'date', value: store.deliveryDay({ ...d, done: false }), style: { textAlign: 'left' } });
  const cameOn = d.done ? h('input.input.num', { type: 'date', value: d.deliveredOn || '', style: { textAlign: 'left' } }) : null;
  const windowEl = h('input.input', { value: d.window, placeholder: 'e.g. 8 to 10 am', autocomplete: 'off' });
  const carrier = h('select.input', h('option', { value: '', selected: !d.carrier }, 'Choose a carrier'), CARRIERS.map((c) => h('option', { value: c.id, selected: c.id === d.carrier }, c.name)));
  const names = [...new Set([...store.deliveries().map((x) => x.merchant), ...store.purchaseOrders().map((p) => p.supplier), ...store.items().map((i) => i.supplier)].filter(Boolean))].sort();
  const merchant = h('input.input', { value: d.merchant, list: 'delivery-merchants', autocomplete: 'off' });
  const merchantLabel = h('span');
  const tracking = h('input.input', { value: d.tracking, placeholder: 'Optional', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const notes = h('textarea.input', { rows: 2, placeholder: 'e.g. call first' }, d.notes);

  const open = store.purchaseOrders().filter((p) => p.status === 'ordered' || p.status === 'part' || p.id === d.poId).sort((a, b) => (b.orderedAt || '').localeCompare(a.orderedAt || ''));
  const order = h('select.input', h('option', { value: '', selected: !d.poId }, 'No order'), open.map((p) => h('option', { value: p.id, selected: p.id === d.poId }, orderName(p))));
  const jobs = planner.openJobs();
  if (d.jobId && !jobs.some((j) => j.id === d.jobId) && store.job(d.jobId)) jobs.unshift(store.job(d.jobId));
  const job = h('select.input', h('option', { value: '', selected: !d.jobId }, 'No job'), jobs.map((j) => h('option', { value: j.id, selected: j.id === d.jobId }, planner.jobName(j.id))));

  // ---- The carrier follows the tracking number until one is picked by hand.
  let picked = !!d.carrier;
  const showCarrier = () => {
    const local = carrier.value === 'local';
    merchantLabel.textContent = local ? 'Merchant' : carrier.value === 'other' ? 'Carrier or sender' : 'Ordered from';
    merchant.placeholder = local ? 'e.g. Florida Southern Plywood' : 'Optional';
  };
  carrier.addEventListener('change', () => { picked = !!carrier.value; fromOrder(); showCarrier(); });
  tracking.addEventListener('input', () => {
    if (picked) return;
    carrier.value = detectCarrier(tracking.value) || '';
    showCarrier();
  });
  // An order says who it's from.
  const fromOrder = () => {
    const p = store.purchaseOrder(order.value);
    if (!p?.supplier) return;
    if (!merchant.value.trim()) merchant.value = p.supplier;
    if (!what.value.trim()) what.value = `${p.supplier} order`;
  };
  order.addEventListener('change', fromOrder);
  if (!id) fromOrder();
  showCarrier();

  // ---- Time on the calendar to unload it.
  const time = toggleRow('Set aside time to unload', !!blk, 'Goes on the calendar as overhead, never billed to a job');
  const choices = deliveries.activityChoices(blk?.activityId);
  const activity = h('select.input', choices.list.map((a) => h('option', { value: a.id, selected: a.id === choices.start }, a.name)),
    choices.canAdd ? h('option', { value: deliveries.NEW_ACTIVITY, selected: choices.start === deliveries.NEW_ACTIVITY }, 'Deliveries (new activity)') : null);
  const length = h('input.input.num', { value: span(sp ? sp.b - sp.a : 30), style: { textAlign: 'left' } });
  const start = timeInput(sp ? sp.a : null);
  let startSet = !!sp;
  const clash = h('p.muted.pick-note', { 'aria-live': 'polite' });
  const busy = () => (date.value ? store.blocksOn(date.value) : []).filter((b) => !b.allDay && !b.readOnly && b.id !== blk?.id).map((b) => ({ title: b.title || 'a block', ...blockSpan(b) }));
  const readLength = () => { const m = parseHours(length.value); return m >= 5 && m <= 1440 ? m : null; };
  // The first time to suggest: trucks don't come before 8, nor earlier today.
  const earliest = () => {
    const t = new Date();
    return Math.max(planner.dayStartMin(), 8 * 60, date.value === localDate() ? Math.ceil((t.getHours() * 60 + t.getMinutes()) / 15) * 15 : 0);
  };
  const drawTime = () => {
    timeBox.hidden = !time.input.checked;
    const m = readLength();
    if (!startSet && date.value) start.value = toHHMM(Math.min(1425, firstFreeSlot(busy(), earliest(), m || 30, planner.dayEndMin())));
    const a = hhmm(start.value);
    const over = a == null || !m ? [] : busy().filter((x) => x.a < a + m && a < x.b);
    clash.hidden = !over.length;
    clear(clash).append(`Overlaps ${over.map((x) => `${x.title} (${clockLabelAmPm(x.a)} to ${clockLabelAmPm(x.b)})`).join(', ')}.`);
  };
  const timeBox = h('div', { style: { display: 'grid', gap: '12px' } },
    h('div.grid.cols-2.keep', { style: { gap: '12px' } }, h('label.field', 'Start', start), h('label.field', 'How long', length)), clash, h('label.field', 'Counts as', activity));
  // While typing, not on leaving the field: a note that comes or goes then moves Save from under the click.
  start.addEventListener('input', () => { startSet = true; drawTime(); });
  for (const el of [date, length]) el.addEventListener('input', drawTime);
  time.input.addEventListener('change', drawTime);
  drawTime();

  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  function save() {
    const fail = (text, el) => { err.textContent = text; el.focus(); err.scrollIntoView({ block: 'nearest' }); };
    if (!what.value.trim()) return fail('Say what\'s being delivered.', what);
    if (!date.value) return fail('Pick the day it\'s expected.', date);
    if (cameOn && !cameOn.value) return fail('Pick the day it came.', cameOn);
    let set = null;
    if (time.input.checked) {
      const a = hhmm(start.value); const m = readLength();
      if (a == null) return fail('Give a time to start unloading.', start);
      if (!m) return fail(/^\s*\d+\s*$/.test(length.value) ? `A plain number is hours. For minutes, type ${length.value.trim()}m.` : `Type how long ${HOURS_LIKE}.`, length);
      if (a + m > 1440) return fail('That runs past midnight.', length);
      set = { a, minutes: m, activityId: activity.value };
    }
    deliveries.save(id, {
      what: what.value.trim(), date: date.value, carrier: carrier.value, merchant: merchant.value.trim(), tracking: tracking.value.trim(), window: windowEl.value.trim(),
      notes: notes.value.trim(), jobId: job.value || null, poId: order.value || null, ...(cameOn ? { deliveredOn: cameOn.value } : {}),
    }, set);
    close();
    return true;
  }
  const { close } = openSheet({
    title: id ? 'Delivery' : 'New delivery',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('datalist', { id: 'delivery-merchants' }, names.map((n) => h('option', { value: n }))),
      h('label.field', 'What\'s being delivered', what),
      h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Expected', date), cameOn ? h('label.field', 'Delivered', cameOn) : h('label.field', 'Time window', windowEl)),
      h('label.field', 'Tracking number', tracking),
      h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Carrier', carrier), h('label.field', merchantLabel, merchant)),
      h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Material order', order), h('label.field', 'For a job', job)),
      h('label.field', 'Notes', notes),
      h('div', { style: { display: 'grid', gap: '12px' } }, time.el, timeBox),
      err),
    actions: [
      id ? h('button.btn.ghost.danger', { type: 'button', style: { marginRight: 'auto' }, onclick: () => { close(); deliveries.remove(id); } }, 'Delete') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: save }, id ? 'Save' : 'Add delivery')].filter(Boolean),
  });
  if (!id) setTimeout(() => what.focus(), 50);
}
