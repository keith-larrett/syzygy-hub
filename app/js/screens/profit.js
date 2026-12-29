// Profit overview (screens/13-ProfitOverviewLaptop.png, 12-ProfitOverviewPhone.png)
// and job profit detail (screens/14-JobProfitDetailLaptop.png). All maths in lib/profit.js.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, clientShort as shortName } from '../lib/format.js';
import * as store from '../data/store.js';
import { OPEN_STATUSES, statusLabel } from '../data/template.js';
import { marginByWeek, changeOrderTotals } from '../lib/profit.js';
import { addDays, entryMinutes } from '../lib/time.js';
import { profitText, hoursBar, profitChip } from '../ui/bits.js';
import { phaseHours, estActualBars } from './job-detail.js';
import { navigate } from '../lib/router.js';

const view = { tab: 'open', sort: 'risk' };
const RISK = { bad: 0, warn: 1, good: 2 };

const clientShort = (j) => shortName(store.client(j.clientId));

export function renderProfit(root) {
  root.classList.add('wide');
  const s = store.settings();
  const all = store.jobs().map((j) => ({ j, p: store.profitFor(j) }));
  const open = all.filter(({ j }) => OPEN_STATUSES.has(j.status) && !(j.status === 'quoted' && j.quoteCents == null));
  const closed = all.filter(({ j }) => j.status === 'closed').sort((a, b) => (b.j.endDate || '').localeCompare(a.j.endDate || ''));
  const list = view.tab === 'open' ? open : closed;
  const sorted = [...list].sort({
    risk: (a, b) => (RISK[a.p.status] ?? 3) - (RISK[b.p.status] ?? 3) || (a.p.runningProfitCents ?? 0) - (b.p.runningProfitCents ?? 0),
    profit: (a, b) => (a.p.runningProfitCents ?? 1e12) - (b.p.runningProfitCents ?? 1e12),
    rate: (a, b) => (a.p.projectedRate ?? 1e12) - (b.p.projectedRate ?? 1e12),
    name: (a, b) => a.j.name.localeCompare(b.j.name),
    recent: (a, b) => (b.j.endDate || b.j.startDate || '').localeCompare(a.j.endDate || a.j.startDate || ''),
  }[view.sort] || (() => 0));

  const tot = list.reduce((t, { j, p }) => {
    if (j.quoteCents != null) { t.quote += j.quoteCents; t.profit += p.runningProfitCents; }
    t.minutes += p.minutes; t.est += p.estMinutes; t.labor += p.laborCents; t.mat += p.materialsCents;
    if (p.status === 'warn') t.close++;
    if (p.status === 'bad') t.below++;
    if (j.quoteCents == null && p.minutes) t.noQuote++;
    return t;
  }, { quote: 0, profit: 0, minutes: 0, est: 0, labor: 0, mat: 0, close: 0, below: 0, noQuote: 0 });

  const redraw = () => { clear(root); renderProfit(root); };
  root.append(h('div.page-head',
    h('div.grow', h('p.eyebrow', h('a', { href: '#/settings' }, `Labor valued at shop rate ${money(s.shopRateCents, { whole: true })}/h · Settings`)), h('h1', 'Profit')),
    h('div.seg', { role: 'tablist' },
      [['open', 'Open jobs', open.length], ['closed', 'Complete jobs', closed.length]].map(([id, label, n]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.tab === id), onclick: () => { view.tab = id; view.sort = id === 'open' ? 'risk' : 'recent'; redraw(); } }, `${label} `, h('span.num', n)))),
    h('select.input', { 'aria-label': 'Sort', style: { width: 'auto' }, onchange: (e) => { view.sort = e.target.value; redraw(); } },
      [['risk', 'Sort: at risk first'], ['profit', 'Sort: running profit'], ['rate', view.tab === 'open' ? 'Sort: projected rate' : 'Sort: final rate'], ['recent', 'Sort: most recent'], ['name', 'Sort: name']]
        .map(([v, l]) => h('option', { value: v, selected: v === view.sort }, l))),
    h('a.btn', { href: '#/reports/shop-rate' }, icon('reports', { size: 18 }), 'Shop rate')));

  const card = (label, value, note) => h('div.card.pad.stat', h('p.eyebrow', label), h('div.val', value), note ? h('div.note', note) : null);
  root.append(h('div.profit-stats',
    card(view.tab === 'open' ? 'Open quotes' : 'Quoted', money(tot.quote), `${list.length} jobs${tot.noQuote ? ` · ${tot.noQuote} with hours but no quote` : ''}`),
    card(view.tab === 'open' ? 'Running profit' : 'Profit', profitText(tot.profit), 'Quote − labor − materials so far'),
    card('Hours', `${hours(tot.minutes)} / ${hours(tot.est)}`, tot.est ? `${Math.round((tot.minutes / tot.est) * 100)}% of estimated hours used` : 'No estimates yet'),
    h('div.card.pad.stat', h('p.eyebrow', 'At risk'),
      h('div.chips', { style: { marginTop: '6px' } },
        tot.close ? h('span.chip.st-warn', icon('warn'), `${tot.close} close`) : null,
        tot.below ? h('span.chip.st-bad', icon('down'), `${tot.below} below`) : null,
        !tot.close && !tot.below ? h('span.chip.st-good', icon('check'), 'None') : null),
      h('div.note', view.tab === 'open' ? 'By projected rate at finish' : 'By final rate'))));

  if (!sorted.length) {
    root.append(h('div.card.empty', h('h2', view.tab === 'open' ? 'No open jobs' : 'No closed jobs'), h('p', 'Jobs with a quote show their running profit here.')));
    return;
  }
  const shown = view.tab === 'closed' && !view.allClosed ? sorted.slice(0, 60) : sorted;
  root.append(h('div', { style: { overflowX: 'auto' } }, h('table.table.profit-table',
    h('thead', h('tr', h('th', 'Job'), h('th.r', 'Quoted'), h('th', 'Hours vs estimate'), h('th.r.hide-phone', `Labor at ${money(s.shopRateCents, { whole: true })}`), h('th.r.hide-phone', 'Materials'),
      h('th.r', view.tab === 'open' ? 'Running profit' : 'Profit'), view.tab === 'open' ? h('th.r.hide-phone', 'Rate so far') : null, h('th.r', view.tab === 'open' ? 'Projected rate' : 'Final rate'), h('th', 'Status'))),
    h('tbody', shown.map(({ j, p }) => h(`tr.link.row-${p.status || 'none'}`, { onclick: () => navigate(`/profit/${j.id}`) },
      h('td', h('a.title', { href: `#/profit/${j.id}`, onclick: (e) => e.stopPropagation() }, [clientShort(j), j.name].filter(Boolean).join(' · ')), h('span.sub', `${statusLabel(j.status)}${j.quoteCents == null ? ' · no quote yet' : ''}`)),
      h('td.r.num', money(j.quoteCents)),
      h('td', hoursBar(p)),
      h('td.r.num.hide-phone', money(p.laborCents)),
      h('td.r.num.hide-phone', money(p.materialsCents)),
      h('td.r', profitText(j.quoteCents == null ? null : p.runningProfitCents)),
      view.tab === 'open' ? h('td.r.num.muted.hide-phone', p.rateSoFar == null ? '—' : rate(p.rateSoFar)) : null,
      h('td.r.num', { style: { fontWeight: 600 } }, p.projectedRate == null ? '—' : rate(p.projectedRate)),
      h('td', profitChip(p))))),
    view.tab === 'open' ? h('tfoot', h('tr', h('th', `Totals · ${list.length} open jobs`), h('th.r.num', money(tot.quote)), h('th.num', `${hours(tot.minutes)} / ${hours(tot.est)} h`),
      h('th.r.num.hide-phone', money(tot.labor)), h('th.r.num.hide-phone', money(tot.mat)), h('th.r', profitText(tot.profit)), h('th.hide-phone'), h('th'), h('th'))) : null)));
  if (shown.length < sorted.length) root.append(h('button.btn', { type: 'button', style: { marginTop: '12px' }, onclick: () => { view.allClosed = true; redraw(); } }, `Show all ${sorted.length}`));
  root.append(h('p.muted', { style: { fontSize: '13px', marginTop: '14px' } },
    view.tab === 'closed' ? 'Final rate = (quote − actual materials) ÷ actual hours. Estimates play no part once a job is complete.' : 'Rate so far = (quote − materials so far) ÷ hours so far; it flatters early jobs. Projected rate adds the remaining estimated hours and materials, and drives the status colour.'));
}

// ---------- Job profit detail ----------
const detail = { jobId: null, week: null };

export function renderJobProfit(root, { id }) {
  root.classList.add('wide');
  const job = store.job(id);
  if (!job) { root.append(h('div.card.empty', h('h2', 'Job not found'), h('a.btn', { href: '#/profit' }, 'Back to profit'))); return; }
  if (detail.jobId !== id) { detail.jobId = id; detail.week = null; }
  const s = store.settings();
  const p = store.profitFor(job);
  const client = store.client(job.clientId);
  const rec = store.recordsFor(job);
  const extra = changeOrderTotals(job);
  const { weeks, plannedEndCents } = marginByWeek(job, rec, s);

  root.append(
    h('nav.crumbs', { 'aria-label': 'Breadcrumb' }, h('a', { href: '#/profit' }, 'Profit'), icon('chevronRight'), h('span', [clientShort(job), job.name].filter(Boolean).join(' · '))),
    h('div.page-head.profit-head',
      h('div.grow', h('p.eyebrow', [client?.name, statusLabel(job.status)].filter(Boolean).join(' · ')), h('h1', job.name),
        h('a', { href: `#/jobs/${id}`, style: { fontSize: '14px' } }, 'Open job')),
      h('div.head-figs',
        fig('Quote', money(job.quoteCents), job.quoteCents != null && extra.count ? h('div.note', `Includes ${money(extra.amountCents)} of change orders`) : null),
        fig('Hours', h(`span${p.overEstimate ? '.neg' : ''}`, `${hours(p.minutes)} / ${p.estMinutes ? hours(p.estMinutes) : '—'}`)),
        fig('Materials', money(p.materialsCents)),
        fig(job.status === 'closed' ? 'Profit' : 'Running profit', profitText(job.quoteCents == null ? null : p.runningProfitCents)),
        fig('Rate', h('span', p.projectedRate == null ? '—' : rate(p.projectedRate)), profitChip(p)))));

  if (job.quoteCents == null) root.append(h('div.notice', { style: { marginBottom: '16px' } }, icon('warn'), 'No quote on this job yet, so there is no profit to show. ', h('a', { href: `#/jobs/${id}` }, 'Add the quote')));

  const chartCard = h('div.card.pad.chart-card',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', 'Remaining margin'),
      h('span.muted', { style: { fontSize: '13.5px' } }, `Quote − labor at ${money(s.shopRateCents, { whole: true })} − materials, by week. Click a week to see what moved it.`)),
    weeks.length ? marginChart(weeks, plannedEndCents, job.quoteCents ?? 0) : h('p.muted', 'No time or materials recorded on this job yet.'));

  const rows = phaseHours(job).filter((r) => r.on || r.minutes);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.estMinutes, r.minutes)));
  const phaseCard = h('div.card.pad',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '10px' } }, h('h2.section-title', { style: { flex: 1 } }, 'Hours by phase'), h('span.legend', rows.some((r) => r.estMinutes) ? [h('i.est'), 'Est'] : null, h('i.act'), 'Actual')),
    rows.length ? rows.map((r) => h(`div.ph-row${r.overMinutes ? '.over' : ''}`,
      h('span.num.muted', r.n ?? '–'), h('div', h('div', r.name), estActualBars(r, max)),
      h('span.num', `${hours(r.minutes)}${r.estMinutes ? `/${hours(r.estMinutes)}` : ''} h`, r.overMinutes ? h('span.sub.neg', `+${hours(r.overMinutes)} h`) : null)))
      : h('p.muted', 'No phases on this job.'));

  root.append(h('div.profit-grid', chartCard, phaseCard));

  // Behind the dip: what happened in the chosen week (default: the costliest week).
  if (weeks.length) {
    const wk = weeks.find((w) => w.week === detail.week) || [...weeks].sort((a, b) => b.weekCostCents - a.weekCostCents)[0];
    const end = addDays(wk.week, 6);
    const inWk = (d) => d && d >= wk.week && d <= end;
    const shopRate = s.shopRateCents;
    const items = [
      ...rec.timeEntries.filter((t) => inWk(t.date)).map((t) => ({ date: t.date, type: 'Time', ic: 'time', phase: t.phase, what: t.note || '', qty: `${hours(entryMinutes(t))} h`, cents: store.billedTime(t) ? Math.round((entryMinutes(t) / 60) * shopRate) : 0 })),
      ...rec.stockMoves.filter((m) => inWk((m.at || '').slice(0, 10))).map((m) => ({ date: m.at.slice(0, 10), type: m.kind === 'return' ? 'Return' : 'Material', ic: 'box', phase: m.phase, what: m.itemName || store.item(m.itemId)?.name || '', qty: `${-m.qty} ${m.unit || ''}`, cents: Math.round(-(m.qty || 0) * (m.unitCostCents || 0)) })),
      ...rec.jobCosts.filter((c) => inWk((c.date || '').slice(0, 10))).map((c) => ({ date: c.date.slice(0, 10), type: 'Other cost', ic: 'plus', phase: c.phase, what: [c.vendor, c.description].filter(Boolean).join(' · '), qty: '', cents: c.amountCents || 0 })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const phaseName = (n) => (n == null ? '—' : `Ph ${n} ${(job.phases || []).find((x) => x.n === n)?.name || ''}`.trim());
    const wkLabel = new Date(`${wk.week}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    root.append(h('div.card.pad', { style: { marginTop: '20px' } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap', marginBottom: '10px' } },
        h('h2.section-title', { style: { flex: 1 } }, `${detail.week ? 'Week' : 'Costliest week'} · week of ${wkLabel}`),
        h('a', { href: `#/jobs/${id}` }, `All ${rec.timeEntries.length} time entries`)),
      h('div', { style: { overflowX: 'auto' } }, h('table.table',
        h('thead', h('tr', h('th', 'Date'), h('th', 'Type'), h('th', 'Phase'), h('th', 'Entry'), h('th.r', 'Qty'), h('th.r', 'Cost'))),
        h('tbody', items.map((it) => h('tr',
          h('td.num', { style: { whiteSpace: 'nowrap' } }, new Date(`${it.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })),
          h('td', h('span.chip.status-chip', icon(it.ic), it.type)),
          h('td', phaseName(it.phase)),
          h('td', h('span.clip2', it.what)),
          h('td.r.num', it.qty),
          h('td.r.num', money(it.cents))))),
        h('tfoot', h('tr', h('th', 'Week'), h('th', { colspan: 3 }, `${hours(wk.weekMinutes)} h of labor`), h('th.r.num', `${hours(wk.weekMinutes)} h`), h('th.r.num', money(wk.weekCostCents))))))));
  }

  function fig(label, value, extra) {
    return h('div.stat', h('p.eyebrow', label), h('div.val', value), extra || null);
  }

  // Line chart: actual remaining margin (solid, walnut) and planned at estimate (dashed). One axis, dollars.
  function marginChart(ws, plannedEnd, quote) {
    const W = 680; const H = 300; const L = 56; const R = 16; const T = 16; const B = 34;
    const vals = [quote, plannedEnd, ...ws.map((w) => w.remainingCents), ...ws.map((w) => w.planned)];
    let lo = Math.min(0, ...vals); let hi = Math.max(...vals);
    const stepC = niceStep((hi - lo) / 5);
    lo = Math.floor(lo / stepC) * stepC; hi = Math.ceil(hi / stepC) * stepC || stepC;
    const n = ws.length + 1; // a start point at the quote, then one per week
    const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
    const y = (c) => T + (1 - (c - lo) / (hi - lo)) * (H - T - B);
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, ...kids) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); kids.forEach((k) => e.append(k)); return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'margin-chart', role: 'img', 'aria-label': `Remaining margin by week, from ${money(quote)} to ${money(ws.at(-1).remainingCents)}` });
    for (let c = lo; c <= hi + 1; c += stepC) {
      svg.append(el('line', { x1: L, x2: W - R, y1: y(c), y2: y(c), class: c === 0 ? 'zero' : 'grid' }));
      svg.append(el('text', { x: L - 8, y: y(c) + 4, 'text-anchor': 'end', class: 'ax' }, `${c < 0 ? '−' : ''}$${Math.abs(c / 100000).toFixed(stepC < 100000 ? 1 : 0)}k`));
    }
    const pts = [quote, ...ws.map((w) => w.remainingCents)];
    const plan = [quote, ...ws.map((w) => w.planned)];
    const sel = ws.findIndex((w) => w.week === detail.week);
    if (sel >= 0) svg.append(el('rect', { x: x(sel + 1) - 14, y: T, width: 28, height: H - T - B, class: 'sel-band' }));
    svg.append(el('polyline', { points: plan.map((v, i) => `${x(i)},${y(v)}`).join(' '), class: 'planned' }));
    svg.append(el('polyline', { points: pts.map((v, i) => `${x(i)},${y(v)}`).join(' '), class: 'actual' }));
    const labelEvery = Math.ceil(ws.length / 7);
    ws.forEach((w, i) => {
      if (i % labelEvery === 0 || i === ws.length - 1) svg.append(el('text', { x: x(i + 1), y: H - 10, 'text-anchor': 'middle', class: 'ax' }, new Date(`${w.week}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })));
    });
    svg.append(el('text', { x: W - R, y: y(plannedEnd) - 8, 'text-anchor': 'end', class: 'ax' }, `Planned at estimate ${money(plannedEnd, { whole: true })}`));
    svg.append(el('circle', { cx: x(0), cy: y(quote), r: 4, class: 'pt' }));
    const tip = h('div.chart-tip', { hidden: true });
    ws.forEach((w, i) => {
      const dip = w.remainingCents < (i ? ws[i - 1].remainingCents : quote) && w.week === detail.week;
      const g = el('g', { class: 'hit', tabindex: '0', role: 'button', 'aria-label': `Week of ${w.week}: ${money(w.remainingCents)} left` });
      g.append(el('rect', { x: x(i + 1) - 14, y: T, width: 28, height: H - T - B, fill: 'transparent' }));
      g.append(el('circle', { cx: x(i + 1), cy: y(w.remainingCents), r: w.week === detail.week ? 6 : 4, class: `pt${dip || w.remainingCents < 0 ? ' bad' : ''}` }));
      const show = () => {
        tip.hidden = false;
        clear(tip).append(h('p.eyebrow', `Week of ${new Date(`${w.week}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`),
          h('div.num', { style: { fontSize: '20px' } }, money(w.remainingCents)),
          h('div', `${hours(w.weekMinutes)} h this week and ${money(w.weekCents)} of materials and costs. ${money(w.weekCostCents)} in all.`));
        const box = svg.getBoundingClientRect();
        tip.style.left = `${Math.min(box.width - 240, Math.max(0, (x(i + 1) / W) * box.width + 12))}px`;
        tip.style.top = `${(y(w.remainingCents) / H) * box.height - 20}px`;
      };
      g.addEventListener('pointerenter', show);
      g.addEventListener('focus', show);
      g.addEventListener('pointerleave', () => { tip.hidden = true; });
      g.addEventListener('blur', () => { tip.hidden = true; });
      g.addEventListener('click', () => { detail.week = w.week; clear(root); renderJobProfit(root, { id }); });
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter') { detail.week = w.week; clear(root); renderJobProfit(root, { id }); } });
      svg.append(g);
    });
    return h('div', { style: { position: 'relative', marginTop: '10px' } },
      h('div.legend', { style: { marginBottom: '6px' } }, h('i.line'), 'Actual', h('i.dash'), 'Planned at estimate'),
      svg, tip);
  }
}

function niceStep(raw) {
  if (raw <= 0) return 100000;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

