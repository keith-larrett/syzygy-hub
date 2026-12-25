// The shop rate report, a tab of Reports (screens/27-ShopRateLaptop.png, storyboard G).
// "Should I change my rate?" answered from complete jobs and the hours behind them. Maths in lib/profit.js.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, parseMoney, moneyInput } from '../lib/format.js';
import * as store from '../data/store.js';
import { workTypeLabel, OLD_WORK_TYPES } from '../lib/job-lists.js';
import { shopRateReport, phaseActuals, rateForTarget, classify } from '../lib/profit.js';
import { localDate, addDays, entryMinutes } from '../lib/time.js';
import { statusWordChip } from '../ui/bits.js';

const view = { period: 'year', type: '' };
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);

export function renderShopRate(root) {
  const s = store.settings();
  const today = localDate();
  const range = {
    year: [`${today.slice(0, 4)}-01-01`, today],
    '12m': [addDays(today, -365), today],
    all: [null, null],
  }[view.period];

  // Every closed job with its actuals; jobs without an end date use their last time entry.
  const entries = store.timeEntries();
  const typeOf = (j) => workTypeLabel(j.jobType, s.workTypes);
  const has = new Set(store.jobs().filter((j) => j.status === 'closed').map(typeOf));
  const types = [...[...s.workTypes, ...OLD_WORK_TYPES].map((t) => workTypeLabel(t.id, s.workTypes)), 'Not set'].filter((t) => has.has(t));
  const rows = store.jobs().filter((j) => j.status === 'closed' && (!view.type || typeOf(j) === view.type)).map((job) => {
    const own = store.entriesForJob(job.id);
    return { job, actuals: store.actualsFor(job), phases: phaseActuals(job, own), lastDate: own.reduce((m, t) => (t.date > m ? t.date : m), job.startDate || '') };
  });
  const notShop = s.overheadCategories.filter((c) => c.notShop).map((c) => c.id);
  const r = shopRateReport({ jobs: rows, entries, from: range[0], to: range[1], settings: s, notShop, billed: store.billedTime });
  const all = view.type ? shopRateReport({ jobs: [], entries, from: range[0], to: range[1], settings: s, notShop, billed: store.billedTime }) : r;
  const billed = all.billed; const overhead = all.overhead;
  const perHour = r.average != null && billed.share != null ? r.average * billed.share : null;

  const redraw = () => { clear(root); renderShopRate(root); };
  const span = view.period === 'all' ? 'All years' : view.period === 'year' ? `Jan to ${new Date(`${today}T12:00:00`).toLocaleDateString('en-US', { month: 'short' })} ${today.slice(0, 4)}` : 'Last 12 months';
  root.append(h('div.page-head',
    h('div.grow', h('p.eyebrow', `${r.jobs.length} complete jobs · ${span}`), h('h1', 'Shop rate')),
    h('div.seg', { role: 'tablist' }, [['year', 'This year'], ['12m', 'Last 12 months'], ['all', 'All']].map(([id, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.period === id), onclick: () => { view.period = id; redraw(); } }, l))),
    h('select.input', { 'aria-label': 'Job type', style: { width: 'auto' }, onchange: (e) => { view.type = e.target.value; redraw(); } },
      h('option', { value: '' }, 'All job types'), types.map((t) => h('option', { value: t, selected: t === view.type }, t)))));

  // ---- Verdict ----
  root.append(h('div.card.verdict',
    h('div.verdict-fig.stat',
      h('p.eyebrow', 'Average effective rate'),
      h('div.val.big.num', r.average == null ? '—' : rate(r.average)),
      statusWordChip(r.status),
      perHour != null ? h('div.note', `≈ ${rate(perHour)} per hour worked, overhead included`) : null),
    h('div', h('h2.section-title', 'Should I change my rate?'), verdict(r, billed, overhead, perHour, s).map((p) => h('p', p)))));

  // ---- By job type ----
  const maxRate = Math.max(s.shopRateCents * 1.4, ...r.byType.map((t) => t.rate || 0));
  root.append(h('div.card.pad.report-card',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px', marginBottom: '12px' } }, h('h2.section-title', 'By job type'), h('span.muted', { style: { fontSize: '13px' } }, `Line marks ${money(s.shopRateCents, { whole: true })}`)),
    r.byType.length ? r.byType.map((t) => h('div.type-row',
      h('span', t.type, h('span.muted', ` · ${t.count}`)),
      h('div.rate-bar', h(`i.st-fill-${t.status}`, { style: { width: `${Math.max(0, (t.rate / maxRate) * 100)}%` } }), h('b', { style: { left: `${(s.shopRateCents / maxRate) * 100}%` }, title: `Shop rate ${money(s.shopRateCents)}` })),
      h('span.num.r', rate(t.rate)),
      statusWordChip(t.status)))
      : h('p.muted', 'No complete jobs with a quote and hours in this period yet.'),
    r.missingQuote ? h('p.notice', { style: { marginTop: '12px' } }, icon('warn'), `${r.missingQuote} complete ${r.missingQuote === 1 ? 'job has' : 'jobs have'} hours but no quote, so ${r.missingQuote === 1 ? "it isn't" : "they aren't"} counted. `, h('a', { href: '#/profit' }, 'Add quotes on the Profit screen (Complete jobs).')) : null));

  // ---- Overrun / billed / overhead ----
  const catName = (id) => s.overheadCategories.find((c) => c.id === id)?.name || id;
  const catCls = (id) => s.overheadCategories.find((c) => c.id === id)?.cat || 'admin';
  const [lo, hi] = s.overheadTarget || [0.3, 0.4];
  const leftOut = entries.filter((t) => !t.jobId && notShop.includes(t.overhead) && (!range[0] || t.date >= range[0]) && (!range[1] || t.date <= range[1])).reduce((a, t) => a + entryMinutes(t), 0);
  root.append(h('div.card.pad.report-3',
    h('div',
      h('h2.section-title', 'Typical overrun by phase'),
      r.overrun.length ? r.overrun.slice(0, 8).map((o) => h('div.ov-row',
        h('span', o.name),
        h('div.bar', { style: { width: '100%' } }, h(`i${o.ratio > 0.2 ? '.bad' : ''}`, { style: { width: `${Math.min(100, Math.abs(o.ratio) * 100)}%` } })),
        h(`span.num.r${o.ratio > 0 ? '.neg' : ''}`, `${o.ratio > 0 ? '+' : ''}${Math.round(o.ratio * 100)}%`)))
        : h('p.muted', 'Fills in from complete jobs that had estimated hours on their phases.')),
    h('div',
      h('h2.section-title', 'Billed vs all hours'),
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px', margin: '10px 0' } },
        h('span.num', { style: { fontSize: '34px', color: 'var(--heading)' } }, pct(billed.share)),
        h('span.muted', `billed to jobs · ${hours(billed.jobMinutes)} of ${hours(billed.allMinutes)} h`)),
      h('div.bar', { style: { width: '100%', height: '10px' } }, h('i', { style: { width: `${(billed.share || 0) * 100}%` } })),
      leftOut ? h('p.muted', { style: { fontSize: '12.5px' } }, `Leaves out ${notShop.map(catName).join(', ')} (${hours(leftOut)} h), not shop work. Change it under Activities.`) : null),
    h('div',
      h('h2.section-title', `Overhead share · ${pct(overhead.share)}`),
      h('div.stack', overhead.byCategory.map((c) => h(`i.cat-${catCls(c.id)}`, { style: { width: `${(c.minutes / (overhead.minutes || 1)) * 100}%` }, title: `${catName(c.id)} ${pct(c.share)}` }))),
      overhead.byCategory.map((c) => h('div.oh-row', h(`span.cat-dot.cat-${catCls(c.id)}`), h('span', catName(c.id)), h('span.num.muted', `${hours(c.minutes)} h`), h('span.num.r', pct(c.share)))),
      h('p.muted', { style: { fontSize: '12.5px' } }, `Your plan: ${Math.round(lo * 100)} to ${Math.round(hi * 100)}% of hours.`))));

  // ---- Target calculator ----
  const target = h('input.input.num', { inputmode: 'decimal', value: moneyInput(view.target ?? 5000), style: { maxWidth: '130px' } });
  const out = h('div.val.num');
  const calc = () => {
    const c = parseMoney(target.value);
    view.target = Number.isFinite(c) ? c : view.target;
    const need = rateForTarget(view.target, billed.share);
    out.textContent = need == null ? '—' : rate(need);
  };
  target.addEventListener('input', calc);
  calc();
  root.append(h('div.card.pad.report-card',
    h('h2.section-title', 'What rate do I need?'),
    h('p.muted', `Only job hours earn. At your billed share (${pct(billed.share)}), to make this much for every hour you work:`),
    h('div', { style: { display: 'flex', gap: '24px', alignItems: 'end', flexWrap: 'wrap' } },
      h('label.field', 'Per hour worked', target),
      h('div.stat', h('p.eyebrow', 'Job-hour rate needed'), out),
      h('p.muted', { style: { margin: 0, maxWidth: '420px', fontSize: '13px' } }, 'Rate needed = target ÷ billed share. Materials are passed through at cost, so they are left out.'))));

  // ---- The jobs behind it ----
  if (r.jobs.length) {
    root.append(h('details.card.pad.report-card', h('summary', h('strong', `The ${r.jobs.length} jobs behind these numbers`)),
      h('div', { style: { overflowX: 'auto', marginTop: '12px' } }, h('table.table',
        h('thead', h('tr', h('th', 'Job'), h('th', 'Type'), h('th.r', 'Quote'), h('th.r', 'Materials'), h('th.r', 'Hours'), h('th.r', 'Rate'), h('th', 'Status'))),
        h('tbody', r.jobs.map((x) => h('tr.link', { onclick: () => { location.hash = `#/profit/${x.job.id}`; } },
          h('td', h('span.title', x.job.name), h('span.sub', store.client(x.job.clientId)?.name || '')),
          h('td', typeOf(x.job)),
          h('td.r.num', money(x.job.quoteCents)), h('td.r.num', money(x.actuals.materialsCents)),
          h('td.r.num', hours(x.minutes)), h('td.r.num', rate(x.rate)),
          h('td', statusWordChip(classify(x.rate, s.shopRateCents, s.amberBand))))))))));
  }
}

/** Plain-language answer, built from the numbers (no AI involved). */
function verdict(r, billed, overhead, perHour, s) {
  const shop = money(s.shopRateCents, { whole: true });
  const out = [];
  if (r.average == null) {
    out.push(`Not enough complete jobs with a quote and hours to say yet. Add quotes to finished jobs and mark them Complete, and this fills in.`);
  } else if (r.status === 'good') {
    out.push(`${shop} is holding: complete jobs earned ${rate(r.average)} for each job hour after materials.`);
  } else if (r.status === 'warn') {
    out.push(`Close. Complete jobs earned ${rate(r.average)} per job hour, just under ${shop}. Quotes are a little short on hours rather than the rate being wrong.`);
  } else {
    out.push(`Jobs are earning ${rate(r.average)} per job hour, below ${shop}. Either quotes carry too few hours or the rate is too low.`);
  }
  const weak = r.byType.filter((t) => t.status === 'bad' && t.count >= 2);
  const strong = r.byType.filter((t) => t.status === 'good');
  if (weak.length) out.push(`${weak.map((t) => t.type).join(' and ')} ${weak.length === 1 ? 'is' : 'are'} the weak spot (${weak.map((t) => rate(t.rate)).join(', ')}).${strong.length ? ` ${strong.map((t) => t.type).join(', ')} clear the rate.` : ''}`);
  const top = r.overrun[0];
  if (top && top.ratio > 0.15) out.push(`${top.name} runs ${Math.round(top.ratio * 100)}% over its estimate on average; pricing those hours into the quote fixes more than changing the rate.`);
  const [lo, hi] = s.overheadTarget || [0.3, 0.4];
  if (overhead.share != null) {
    const o = Math.round(overhead.share * 100);
    if (overhead.share > hi) out.push(`Overhead is ${o}% of hours, above your ${Math.round(lo * 100)}–${Math.round(hi * 100)}% plan, so each job hour has to carry more.${perHour != null ? ` Counting every hour you work, you earn about ${rate(perHour)}.` : ''}`);
    else if (overhead.share < lo) out.push(`Overhead is ${o}% of hours, under your plan, so the rate has room to spare.`);
    else out.push(`Overhead is ${o}% of hours, inside your ${Math.round(lo * 100)}–${Math.round(hi * 100)}% plan, so the rate still covers it.${perHour != null ? ` Counting every hour you work, you earn about ${rate(perHour)}.` : ''}`);
  }
  return out;
}

