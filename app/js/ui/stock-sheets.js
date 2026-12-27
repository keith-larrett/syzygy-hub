// Sheets for the shop floor: Pull to job (screens/15-PullToJobPhone.png), stock count, job cost.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, moneyInput, parseMoney, todayIso, clientShort } from '../lib/format.js';
import * as store from '../data/store.js';
import * as stock from '../data/stock.js';
import { ACTIVE_STATUSES, OPEN_STATUSES } from '../data/template.js';
import { CATEGORIES, unitInfo, pullQty, pullCostCents, isLow, qtyRound, qtyText } from '../lib/inventory.js';
import { stockUsage, suggestFavorites, favoritesFirst, UNUSED_YEARS } from '../lib/stock-usage.js';
import { jobActuals, jobProfit } from '../lib/profit.js';
import { openSheet, confirmSheet } from './sheet.js';
import { toast } from './toast.js';
import { isDone } from '../lib/job-lists.js';

/** Whole-unit stepper with 56 px buttons. Non-whole units (gallons, board feet) also accept typing. */
export function stepper({ value, unit, min = 0, onChange, label = 'Quantity' }) {
  const u = unitInfo(unit);
  const input = h('input.num', { inputmode: u.whole ? 'numeric' : 'decimal', 'aria-label': label, value: qtyText(value) });
  const unitLabel = h('span.stepper-unit');
  const set = (v) => {
    const n = u.whole ? Math.max(min, Math.round(v)) : Math.max(min, qtyRound(v));
    value = n;
    input.value = qtyText(n);
    unitLabel.textContent = n === 1 ? u.label : u.plural;
    onChange(n);
  };
  input.addEventListener('change', () => { const v = parseFloat(input.value); set(Number.isFinite(v) ? v : value); });
  input.addEventListener('focus', () => input.select());
  unitLabel.textContent = value === 1 ? u.label : u.plural;
  return h('div.stepper',
    h('button', { type: 'button', 'aria-label': 'Less', onclick: () => set(value - u.step) }, '−'),
    h('div.stepper-val', input, unitLabel),
    h('button', { type: 'button', 'aria-label': 'More', onclick: () => set(value + u.step) }, '+'));
}

function jobLabel(j) {
  const c = store.client(j.clientId);
  return c ? `${clientShort(c)} · ${j.name}` : j.name;
}

/** Small star after a favorite's name in a stock picker. */
export const favMark = (item) => (item.favorite ? h('span.fav-mark', icon('star', { size: 14, label: 'Favorite' })) : null);

/** Jobs to offer first: active work, then other open jobs, most recent first. */
export function pickableJobs() {
  const rank = (j) => (ACTIVE_STATUSES.has(j.status) ? 0 : OPEN_STATUSES.has(j.status) ? 1 : 2);
  return store.jobs().filter((j) => !isDone(j))
    .sort((a, b) => rank(a) - rank(b) || (b.startDate || b.createdAt || '').localeCompare(a.startDate || a.createdAt || ''));
}

/**
 * Pull to job. Opens with the item and/or job already chosen when called from an item or a job.
 * Works offline: the write lands on this device first and syncs later.
 */
export function openPullSheet({ itemId = null, jobId = null } = {}) {
  // Default to the job you last pulled for (usually the one on the bench), else the newest active job.
  const lastPull = store.stockMoves().filter((m) => m.kind === 'pull' && !isDone(store.job(m.jobId))).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0];
  const s = { itemId, jobId: jobId || lastPull?.jobId || pickableJobs()[0]?.id || null, qty: 1, q: '' };

  const offline = h('span.chip.st-warn', { hidden: navigator.onLine }, icon('cloudOff'), 'Offline · saves here');
  const jobsRow = h('div.chips.scroll-phone', { role: 'radiogroup', 'aria-label': 'Job' });
  const search = h('input', { type: 'search', placeholder: 'Find stock by name or code', 'aria-label': 'Find stock', autocomplete: 'off' });
  const results = h('div.pick-list', { role: 'listbox', 'aria-label': 'Stock' });
  const qtyBox = h('div');
  const summary = h('div.pull-summary');
  const go = h('button.btn.primary.lg', { type: 'button', style: { width: '100%' } });

  function drawJobs() {
    clear(jobsRow);
    const list = pickableJobs();
    const shown = list.slice(0, 6);
    if (s.jobId && !shown.some((j) => j.id === s.jobId)) { const j = store.job(s.jobId); if (j) shown.unshift(j); }
    for (const j of shown) {
      const on = j.id === s.jobId;
      jobsRow.append(h('button.filter.job-chip', { type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-pressed': String(on), onclick: () => { s.jobId = j.id; drawJobs(); drawSummary(); } },
        on ? icon('check', { size: 16 }) : null, jobLabel(j)));
    }
    if (list.length > shown.length) {
      const sel = h('select.input', { 'aria-label': 'Other jobs', style: { width: 'auto', minHeight: '44px' }, onchange: (e) => { if (e.target.value) { s.jobId = e.target.value; drawJobs(); drawSummary(); } } },
        h('option', { value: '' }, 'Other job…'), list.slice(6).map((j) => h('option', { value: j.id }, jobLabel(j))));
      jobsRow.append(sel);
    }
    if (!list.length) jobsRow.append(h('span.muted', 'No open jobs. Start one from Jobs first.'));
  }

  function drawResults() {
    clear(results);
    const q = s.q.trim().toLowerCase();
    let list = store.items().filter((i) => !i.archived);
    if (q) list = list.filter((i) => [i.name, i.code, i.supplierCode, i.supplier, i.kind].some((v) => String(v || '').toLowerCase().includes(q))).sort(favoritesFirst);
    else if (s.itemId) list = list.filter((i) => i.id === s.itemId);
    else list = list.filter((i) => (i.onHand || 0) > 0).sort((a, b) => favoritesFirst(a, b) || (b.lastPulledAt || '').localeCompare(a.lastPulledAt || ''));
    // Every favorite in stock, then the eight other items pulled most recently.
    list = list.slice(0, q ? 8 : 8 + list.filter((i) => i.favorite).length);
    if (!list.length) results.append(h('p.muted', { style: { margin: '8px 4px' } }, q ? 'Nothing matches.' : 'Search for the stock you used.'));
    for (const i of list) {
      const on = i.id === s.itemId;
      results.append(h('button.pick', { type: 'button', role: 'option', 'aria-selected': String(on), onclick: () => { s.itemId = i.id; s.qty = 1; drawResults(); drawQty(); drawSummary(); } },
        h('span', { style: { flex: 1, minWidth: 0 } },
          h('span.pick-title', i.name, favMark(i)),
          h('span.pick-sub', [i.supplier, i.code, i.avgCostCents != null ? money(Math.round(i.avgCostCents)) : null].filter(Boolean).join(' · '))),
        h('span.num', `${qtyText(i.onHand || 0)} ${i.unit || ''}`)));
    }
  }

  function drawQty() {
    clear(qtyBox);
    const it = store.item(s.itemId);
    if (!it) return;
    const u = unitInfo(it.unit);
    qtyBox.append(h('div.pull-qty',
      h('label', { style: { fontWeight: 600 } }, u.whole ? `How many ${u.plural}?` : `How much (${u.plural})?`),
      stepper({ value: s.qty, unit: it.unit, min: u.whole ? 1 : 0, onChange: (v) => { s.qty = v; drawSummary(); } })));
  }

  function drawSummary() {
    clear(summary);
    const it = store.item(s.itemId);
    const job = store.job(s.jobId);
    go.disabled = !(it && job && s.qty > 0);
    clear(go).append(icon('check'), it && job ? `Pull ${stock.qtyWord(it.unit, pullQty(it.unit, s.qty))} to ${job.name}` : 'Pick a job and the stock');
    if (!it) return;
    const q = pullQty(it.unit, s.qty);
    const cost = pullCostCents(it, q);
    const after = qtyRound((it.onHand || 0) - q);
    const low = isLow({ ...it, onHand: after });
    const row = (k, v) => h('div.kv', h('span', k), h('span.num', v));
    summary.append(
      row(`${qtyText(q)} × ${money(Math.round(it.avgCostCents ?? 0))} average`, money(cost)),
      h('div.kv', h('span', 'On hand after'), h(`span.num${after < 0 || low ? '.warn-text' : ''}`,
        (after < 0 || low) ? icon('warn', { size: 16 }) : null,
        `${qtyText(after)} ${it.unit}`, low ? ` · below ${qtyText(Number(it.lowAt))}` : '', after < 0 ? ' · more than the count says' : '')));
    if (job && job.quoteCents != null) {
      const before = store.profitFor(job).runningProfitCents;
      summary.append(row(`${job.name} running profit`, `${money(before)} → ${money(before - cost)}`));
    }
  }

  search.addEventListener('input', () => { s.q = search.value; drawResults(); });
  const onNet = () => { offline.hidden = navigator.onLine; };
  window.addEventListener('online', onNet); window.addEventListener('offline', onNet);

  go.addEventListener('click', () => {
    try { stock.pull({ itemId: s.itemId, jobId: s.jobId, qty: s.qty }); close(); }
    catch (e) { toast(e.message); }
  });

  drawJobs(); drawResults(); drawQty(); drawSummary();
  const { close } = openSheet({
    title: 'Pull to job',
    body: h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px' } },
      offline,
      h('div', h('p.eyebrow', { style: { marginBottom: '8px' } }, 'Job'), jobsRow),
      h('label.search.lg', icon('search', { size: 20 }), search),
      results, qtyBox, summary),
    actions: [go],
    onClose: () => { window.removeEventListener('online', onNet); window.removeEventListener('offline', onNet); },
  });
  if (!s.itemId) setTimeout(() => search.focus(), 50);
}

/** Suggested favorites from what's been bought and used most. Nothing is starred until Keith presses Add. */
export function openSuggestFavorites() {
  const items = store.items();
  const found = suggestFavorites(items, stockUsage(items, store.stockMoves()), CATEGORIES);
  const on = new Set(found.map((r) => r.item.id));
  const go = h('button.btn.primary', { type: 'button', onclick: () => { stock.setFavorite(found.map((r) => r.item).filter((i) => on.has(i.id)), true); close(); } });
  const draw = () => { go.disabled = !on.size; go.textContent = on.size ? `Add ${on.size} to favorites` : 'Add to favorites'; };
  const times = (n, word) => (n ? `${word} ${n === 1 ? 'once' : `${n} times`}` : null);
  const row = (r) => h('label.suggest-row',
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { e.target.checked ? on.add(r.item.id) : on.delete(r.item.id); draw(); } }),
    h('span', h('span.pick-title', r.item.name), h('span.pick-sub', [times(r.uses, 'used'), times(r.buys, 'bought')].filter(Boolean).join(' · '))));
  draw();
  const { close, el } = openSheet({
    title: 'Suggested favorites',
    body: found.length ? h('div', { style: { display: 'grid', gap: '10px' } },
      h('p', { style: { margin: 0 } }, `What you've used and bought most in the last ${UNUSED_YEARS} years. Untick anything you don't want.`),
      CATEGORIES.map((c) => {
        const list = found.filter((r) => r.item.category === c.id);
        return list.length ? h('section', h('h3.eyebrow', { style: { margin: '6px 0 2px' } }, c.label), list.map(row)) : null;
      }))
      : h('p', { style: { margin: 0 } }, 'Nothing more to suggest. The items you use most are already favorites, or there isn\'t enough purchase and job history yet.'),
    actions: found.length ? [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), go] : [h('button.btn', { type: 'button', onclick: () => close() }, 'Close')],
  });
  el.classList.add('suggest-sheet');
}

/** Stock count: set what's really on the shelf. */
export function openCountSheet(itemId) {
  const it = store.item(itemId);
  let v = it.onHand || 0;
  const note = h('input.input', { placeholder: 'Optional, e.g. "Year-end count"' });
  const { close } = openSheet({
    title: `Count ${it.name}`,
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p', { style: { margin: 0 } }, `The hub thinks there ${v === 1 ? 'is' : 'are'} ${qtyText(v)} ${it.unit}. Enter what's on the shelf. The average cost doesn't change.`),
      stepper({ value: v, unit: it.unit, onChange: (n) => { v = n; } }),
      h('label.field', 'Note', note)),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { stock.count(itemId, v, note.value.trim()); close(); } }, 'Save count'),
    ],
  });
}

/** Add or edit a job cost outside inventory (addendum B): outsourced finishing, one-offs, delivery. */
export function openJobCostSheet({ jobId, costId = null }) {
  const existing = costId ? store.jobCost(costId) : null;
  const job = store.job(jobId || existing?.jobId);
  const vendors = [...new Set(store.jobCosts().map((c) => c.vendor).filter(Boolean))].sort();
  const vendor = h('input.input', { list: 'vendor-list', value: existing?.vendor || '', placeholder: 'e.g. Roberts Refinishing', autocomplete: 'off' });
  const desc = h('input.input', { value: existing?.description || '', placeholder: 'e.g. Spray finish, doors and panels' });
  const amount = h('input.input.num', { inputmode: 'decimal', value: moneyInput(existing?.amountCents), placeholder: '0.00' });
  const date = h('input.input', { type: 'date', value: existing?.date || todayIso() });
  const phase = h('select.input', h('option', { value: '' }, 'No phase'),
    (job?.phases || []).filter((p) => p.on !== false).map((p) => h('option', { value: String(p.n), selected: existing?.phase === p.n }, `${p.n} · ${p.name}`)));
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const save = () => {
    const cents = parseMoney(amount.value);
    if (cents == null || Number.isNaN(cents)) { err.textContent = 'Enter the amount, including tax and freight.'; amount.setAttribute('aria-invalid', 'true'); return; }
    if (!vendor.value.trim() && !desc.value.trim()) { err.textContent = 'Add a vendor or a description.'; return; }
    stock.saveJobCost(costId, {
      jobId: job.id, vendor: vendor.value.trim(), description: desc.value.trim(), amountCents: cents,
      date: date.value || todayIso(), phase: phase.value === '' ? null : Number(phase.value),
    });
    close();
  };
  const actions = [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: save }, existing ? 'Save' : 'Add cost')];
  if (existing) {
    actions.unshift(h('button.btn.ghost.danger', { type: 'button', style: { marginRight: 'auto' }, onclick: async () => {
      close();
      if (await confirmSheet({ title: 'Delete this cost?', message: `${existing.vendor || existing.description} · ${money(existing.amountCents)} comes off ${job.name}.` })) store.remove('jobCosts', costId, `Deleted ${existing.vendor || 'cost'} from ${job.name}`);
    } }, icon('trash', { size: 18 }), 'Delete'));
  }
  const { close } = openSheet({
    title: existing ? 'Edit other cost' : `Other cost · ${job.name}`,
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p.muted', { style: { margin: 0 } }, 'Anything that never sits on your shelf: outsourced finishing, a one-off purchase for this job, a delivery fee, a subcontractor.'),
      h('datalist', { id: 'vendor-list' }, vendors.map((v) => h('option', { value: v }))),
      h('div.grid.cols-2', h('label.field', 'Vendor', vendor), h('label.field', 'Amount incl. tax and freight', amount)),
      h('label.field', 'What for', desc),
      h('div.grid.cols-2', h('label.field', 'Date', date), h('label.field', 'Phase', phase)),
      err),
    actions,
  });
  setTimeout(() => (existing ? amount : vendor).focus(), 50);
}
