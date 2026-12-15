// Job detail (screens/11-JobDetailTablet.png, 10-JobDetailPhone.png).
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours, mapsUrl, shortDate } from '../lib/format.js';
import * as store from '../data/store.js';
import { JOB_STATUSES } from '../data/template.js';
import { rateChip, profitText, statusWordChip } from '../ui/bits.js';
import { navigate } from '../lib/router.js';
import { confirmSheet, openSheet } from '../ui/sheet.js';
import { openPullSheet, openJobCostSheet, stepper } from '../ui/stock-sheets.js';
import * as stock from '../data/stock.js';
import { qtyText, unitInfo } from '../lib/inventory.js';
import { jobMatcher } from '../lib/history.js';
import { editSteps } from './job-form.js';
import { phaseActuals } from '../lib/profit.js';
import { entryMinutes, isRunning, hm } from '../lib/time.js';
import { openClockSheet, openEntrySheet } from '../ui/time-sheets.js';
import { entryMenu, catOf } from './time.js';
import * as clock from '../data/clock.js';
import * as planner from '../data/planner.js';
import { jobTasksPanel } from './tasks.js';
import { openTaskSheet, openFinishingSheet } from '../ui/plan-editors.js';
import { toast } from '../ui/toast.js';

const tabState = { tab: 'overview' };

export function renderJobDetail(root, { id }) {
  const job = store.job(id);
  if (!job) {
    root.append(h('div.card.empty', h('h2', 'Job not found'), h('p', 'It may have been deleted.'), h('a.btn', { href: '#/jobs' }, 'Back to jobs')));
    return;
  }
  if (tabState.jobId !== id) { tabState.jobId = id; tabState.tab = 'overview'; }
  const client = store.client(job.clientId);
  const s = store.settings();
  const p = store.profitFor(job);
  const address = job.address || client?.address || '';

  const statusSelect = h('select.input', {
    'aria-label': 'Job status',
    style: { width: 'auto', minHeight: '36px', background: 'var(--brass-soft)', borderColor: 'transparent', fontSize: '14px' },
    onchange: (e) => store.update('jobs', id, { status: e.target.value }, `${job.name}: status changed`),
  }, JOB_STATUSES.map((st) => h('option', { value: st.id, selected: st.id === job.status }, st.label)));

  const menu = h('div.menu.card', { hidden: true },
    h('a', { href: `#/jobs/${id}/edit` }, icon('edit', { size: 20 }), 'Edit job'),
    h('button', { type: 'button', onclick: async () => {
      menu.hidden = true;
      if (await confirmSheet({ title: 'Delete this job?', message: `${job.name} will be removed. You can undo for a few seconds afterwards.` })) {
        store.remove('jobs', id, `Deleted ${job.name}`);
        navigate('/jobs');
      }
    } }, icon('trash', { size: 20 }), 'Delete job'));
  const menuWrap = h('div', { style: { position: 'relative' } },
    h('button.icon-btn', { type: 'button', 'aria-label': 'More actions', 'aria-haspopup': 'menu', onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; } }, icon('more')),
    menu);
  document.addEventListener('click', () => { menu.hidden = true; }, { once: true });

  const eyebrow = [client?.name, job.number ? `Job ${job.number}` : null, job.type].filter(Boolean).join(' · ');

  root.append(
    h('nav.crumbs', { 'aria-label': 'Breadcrumb' },
      h('a', { href: '#/jobs' }, 'Jobs'), icon('chevronRight'),
      client ? h('a', { href: `#/clients/${client.id}` }, client.name) : h('span', 'No client')),
    h('div.page-head',
      h('div.grow',
        h('p.eyebrow', eyebrow),
        h('h1', job.name),
        h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px' } },
          address ? h('a', { href: mapsUrl(address), target: '_blank', rel: 'noopener', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } },
            icon('pin', { size: 18 }), address.split('\n')[0]) : null,
          statusSelect)),
      h('a.btn', { href: `#/jobs/${id}/edit` }, icon('edit', { size: 18 }), 'Edit'),
      menuWrap),
    statsCard(job, p, s),
    tabsBar(),
    h('div', { id: 'job-tab' }));

  function tabsBar() {
    const tabs = [['overview', 'Overview'], ['tasks', 'Tasks'], ['phases', 'Phases'], ['time', 'Time'], ['materials', 'Materials'], ['notes', 'Notes']];
    return h('div.tabs', { role: 'tablist' }, tabs.map(([tid, label]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(tabState.tab === tid), onclick: () => { tabState.tab = tid; clear(root); renderJobDetail(root, { id }); } }, label)));
  }

  const host = root.querySelector('#job-tab');
  ({ overview: overviewTab, tasks: tasksTab, phases: phasesTab, time: timeTab, materials: materialsTab, notes: notesTab })[tabState.tab](host, job, client, p);
}

function statsCard(job, p, s) {
  const stat = (label, value, note) => h('div.stat', h('p.eyebrow', label), h('div.val', value), note ? h('div.note', note) : null);
  return h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '20px' } },
    stat('Quote', money(job.quoteCents)),
    stat('Hours', `${hours(p.minutes)} / ${p.estMinutes ? hours(p.estMinutes) : '—'}`, p.percentOfEstimate != null ? `${Math.round(p.percentOfEstimate * 100)}% of estimate` : null),
    stat(`Labor at ${money(s.shopRateCents, { whole: true })}`, money(p.laborCents)),
    stat('Materials', money(p.materialsCents)),
    stat(job.status === 'closed' ? 'Profit' : 'Running profit', profitText(job.quoteCents == null ? null : p.runningProfitCents)),
    h('div.stat', h('p.eyebrow', job.status === 'closed' ? 'Final rate' : 'Projected rate'), h('div.val', p.projectedRate == null ? '—' : rate(p.projectedRate)),
      h('div', { style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } }, statusWordChip(p.status),
        p.rateSoFar != null ? h('span.muted', { style: { fontSize: '12.5px' } }, `So far ${rate(p.rateSoFar)}`) : null)));
}

/** Estimate vs actual hours for each phase, with lead and design (overhead) on phase 0. */
export function phaseHours(job) {
  return phaseActuals(job, [...store.entriesForJob(job.id), ...store.leadEntriesFor(job.id)]);
}

/** Two thin bars: estimate (muted) over actual (brass, red when over). */
export function estActualBars(row, max) {
  const w = (m) => `${Math.min(100, (m / (max || 1)) * 100)}%`;
  const over = row.estMinutes && row.minutes > row.estMinutes;
  return h('div.ea-bars', { 'aria-hidden': 'true' },
    h('i.est', { style: { width: w(row.estMinutes) } }),
    h(`i.act${over ? '.over' : ''}`, { style: { width: w(row.minutes) } }));
}

function overviewTab(host, job, client, p) {
  const phases = job.phases || [];
  const actual = new Map(phaseHours(job).map((r) => [r.n, r.minutes]));
  const onCount = phases.filter((x) => x.on !== false).length;
  const phaseList = h('div.card.pad',
    h('div', { style: { display: 'flex', alignItems: 'baseline', marginBottom: '12px' } },
      h('h2.section-title', { style: { flex: 1 } }, 'Phases'),
      h('span.num.muted', { style: { fontSize: '13px' } }, `${onCount} of ${phases.length} on · est ${hours(p.estMinutes)} h`)),
    phases.length ? h('div', phases.map((ph) => h('div', { style: { display: 'grid', gridTemplateColumns: '28px 1fr auto', gap: '12px', alignItems: 'center', padding: '9px 0', borderTop: '1px solid var(--line)' } },
      h('span.num.muted', ph.n),
      h('span', { style: { textDecoration: ph.on === false ? 'line-through' : 'none', color: ph.on === false ? 'var(--muted)' : 'inherit' } }, ph.name),
      h(`span.num${ph.estMinutes && (actual.get(ph.n) || 0) > ph.estMinutes ? '.neg' : '.muted'}`, { style: { fontSize: '13px' } },
        ph.on === false && !actual.get(ph.n) ? 'Switched off'
          : ph.billable === false ? `${actual.get(ph.n) ? `${hours(actual.get(ph.n))} h · ` : ''}overhead`
            : `${hours(actual.get(ph.n) || 0)} / ${ph.estMinutes ? hours(ph.estMinutes) : 0} h`))))
      : h('p.muted', 'No phases. Imported jobs keep their totals only; add phases from Edit if you want them.'),
    h('p.muted', { style: { fontSize: '13px', margin: '12px 0 0' } }, 'Actual / estimated hours. Lead and design is overhead, so it never counts against the quote.'));

  const side = h('div', { style: { display: 'grid', gap: '16px', alignContent: 'start' } });
  if (client) {
    side.append(h('div.card.pad',
      h('p.eyebrow', { style: { marginBottom: '8px' } }, 'Client'),
      h('a', { href: `#/clients/${client.id}`, style: { fontWeight: 600, fontSize: '16px' } }, client.name),
      client.phone ? h('div', { style: { marginTop: '6px' } }, h('a', { href: `tel:${client.phone}` }, client.phone)) : null,
      client.email ? h('div', h('a', { href: `mailto:${client.email}` }, client.email)) : null));
    const sc = client.siteCard || {};
    if (sc.gate || sc.parking || sc.notes) {
      side.append(h('div.card.pad', { style: { display: 'flex', gap: '12px' } }, icon('lock'),
        h('div', h('strong', 'Site card'),
          sc.gate ? h('div', `Gate ${sc.gate}`) : null, sc.parking ? h('div', sc.parking) : null, sc.notes ? h('div', sc.notes) : null)));
    }
  }
  if (job.legacy?.source === 'airtable') side.append(legacyCard(job));
  side.append(h('div.card.pad',
    h('p.eyebrow', { style: { marginBottom: '8px' } }, 'Dates'),
    h('div', `Started ${job.startDate ? shortDate(job.startDate) : '—'}`),
    job.endDate ? h('div', `Finished ${shortDate(job.endDate)}`) : null));

  host.append(h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: '20px' }, class: 'detail-grid' }, phaseList, side));
}

function legacyCard(job) {
  const L = job.legacy;
  const row = (k, v) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '14px', padding: '3px 0' } }, h('span', k), h('span.num', v));
  return h('div.card.pad',
    h('p.eyebrow', { style: { marginBottom: '8px' } }, 'From Airtable'),
    row('Revenue', money(job.quoteCents)),
    row('Job cost (materials)', money(L.materialsCents)),
    row('Hired labor', money(L.hiredLaborCents)),
    row('Owner hours', hours(L.ownerMinutes)),
    L.hiredMinutes ? row('Hired hours', hours(L.hiredMinutes)) : null,
    row('Owner net rate (Airtable)', L.ownerNetRateCents ? rate(L.ownerNetRateCents) : '—'),
    L.status ? row('Airtable status', L.status) : null,
    h('p.muted', { style: { fontSize: '12.5px', margin: '8px 0 0' } }, 'Imported totals. Hub profit values your hours at the shop rate, so it can differ from Airtable\'s net rate.'));
}

function phasesTab(host, job) {
  const phases = structuredClone(job.phases || []);
  const save = (label) => store.update('jobs', job.id, { phases }, label);
  const body = h('tbody');
  phases.forEach((ph, i) => {
    const off = ph.on === false;
    body.append(h('tr', { style: { opacity: off ? 0.6 : 1 } },
      h('td.num.muted', ph.n),
      h('td', h('label.switch', h('input', { type: 'checkbox', checked: !off, 'aria-label': `${ph.name} on`,
        onchange: (e) => { phases[i].on = e.target.checked; save(`${ph.name} switched ${e.target.checked ? 'on' : 'off'}`); } }), h('span'))),
      h('td', h('div', { style: { fontWeight: 500 } }, ph.name), h('div.muted', { style: { fontSize: '13px' } }, (ph.steps || []).join(' · ') || 'No steps')),
      h('td', h('button.btn', { type: 'button', onclick: () => editSteps(phases[i], () => save(`${ph.name} steps edited`)) }, 'Edit steps')),
      h('td.r', ph.billable === false ? h('span.muted', 'not billed') : h('input.input.num', {
        style: { width: '90px', minHeight: '40px' }, inputmode: 'decimal', disabled: off, 'aria-label': `${ph.name} estimated hours`,
        value: ph.estMinutes ? hours(ph.estMinutes) : '',
        onchange: (e) => { const v = parseFloat(e.target.value); phases[i].estMinutes = Number.isFinite(v) && v >= 0 ? Math.round(v * 60) : 0; save(`${ph.name} estimate changed`); },
      }))));
  });
  host.append(phases.length
    ? h('div.card', { style: { overflowX: 'auto' } }, h('table.phase-table', { style: { width: '100%', borderCollapse: 'collapse' } },
        h('thead', h('tr', ['#', 'On', 'Phase and steps', '', 'Est. hours'].map((t, i) => h('th.eyebrow', { scope: 'col', style: { textAlign: i === 4 ? 'right' : 'left', padding: '12px 8px', fontWeight: 400 } }, t)))),
        body))
    : h('div.card.empty', h('h2', 'No phases'), h('p', 'This job has no phases yet.'),
        h('button.btn.primary', { type: 'button', onclick: async () => {
          const { phasesFromTemplate } = await import('../data/template.js');
          store.update('jobs', job.id, { phases: phasesFromTemplate(store.settings().phaseTemplate) }, 'Added template phases');
        } }, 'Add the starter phases')));
}

const timeState = { all: false };
function timeTab(host, job, client, p) {
  const rows = phaseHours(job).filter((r) => r.on || r.minutes);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.estMinutes, r.minutes)));
  const entries = [...store.entriesForJob(job.id), ...store.leadEntriesFor(job.id)]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.start || '').localeCompare(a.start || ''));
  const lead = store.leadEntriesFor(job.id).reduce((a, t) => a + entryMinutes(t), 0);
  const guessed = store.entriesForJob(job.id).filter((t) => t.phaseGuessed).length;
  const shown = timeState.all ? entries : entries.slice(0, 40);
  const r = store.running();
  const onThis = r && r.jobId === job.id;

  const byPhase = h('div.card.pad',
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '10px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, 'Hours by phase'),
      h('span.legend', h('i.est'), 'Est', h('i.act'), 'Actual')),
    rows.length ? h('div', rows.map((row) => h(`div.ph-row${row.estMinutes && row.minutes > row.estMinutes ? '.over' : ''}`,
      h('span.num.muted', row.n ?? '–'),
      h('div', h('div', row.name, row.billable ? null : h('span.muted', ' · overhead')), estActualBars(row, max)),
      h('span.num', `${hours(row.minutes)}/${row.estMinutes ? hours(row.estMinutes) : '–'} h`,
        row.overMinutes ? h('span.sub.neg', `+${hours(row.overMinutes)} h`) : null))))
      : h('p.muted', 'This job has no phases. Hours still count toward profit.'),
    guessed ? h('p.muted', { style: { fontSize: '13px', margin: '12px 0 0' } }, `${guessed} TSheets entries have a phase guessed from the note. Open one to fix it; money isn't affected.`) : null);

  const table = entries.length ? h('div', { style: { overflowX: 'auto' } }, h('table.table',
    h('thead', h('tr', h('th', 'Date'), h('th', 'Phase'), h('th', 'Note'), h('th.r', 'Hours'), h('th.r', `At ${money(store.settings().shopRateCents, { whole: true })}`), h('th', h('span.sr-only', 'Actions')))),
    h('tbody', shown.map((t) => h('tr.link', { onclick: () => openEntrySheet({ id: t.id }), oncontextmenu: (e) => { e.preventDefault(); entryMenu(t, { x: e.clientX, y: e.clientY }); } },
      h('td.num', { style: { whiteSpace: 'nowrap' } }, shortDate(t.date)),
      h('td', t.jobId ? (t.phase != null ? clock.phaseLabel(t) : h('span.muted', 'No phase')) : h('span', h(`span.cat-dot.cat-${catOf(t)}`), ' Lead and design'),
        t.phaseGuessed ? h('span.sub', 'guessed') : null),
      h('td', h('span.clip2', t.note || '')),
      h('td.r.num', isRunning(t) ? h('span.chip.st-warn', 'Running') : hm(entryMinutes(t))),
      h('td.r.num', t.jobId ? money(Math.round((entryMinutes(t) / 60) * store.settings().shopRateCents)) : h('span.muted', 'overhead')),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': 'Entry actions', onclick: (e) => { e.stopPropagation(); entryMenu(t, { from: e.currentTarget }); } }, icon('more'))))))))
    : h('p.muted', { style: { margin: 0 } }, 'No time on this job yet.');

  host.append(h('div', { style: { display: 'grid', gap: '20px' } },
    h('div.card.pad', { style: { display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' } },
      h('div.stat', h('p.eyebrow', 'Job hours'), h('div.val', `${hours(p.minutes)} h`), p.estMinutes ? h('div.note', `of ${hours(p.estMinutes)} h estimated`) : null),
      h('div.stat', h('p.eyebrow', 'Labor value'), h('div.val', money(p.laborCents))),
      lead ? h('div.stat', h('p.eyebrow', 'Lead and design'), h('div.val', `${hours(lead)} h`), h('div.note', 'Overhead, not billed')) : null,
      h('div', { style: { flex: 1 } }),
      onThis ? h('span.chip.st-warn', icon('time'), 'Clock running on this job')
        : job.status !== 'closed' ? h('button.btn.primary.lg.clock-go', { type: 'button', onclick: () => openClockSheet({ jobId: job.id }) }, icon('play', { size: 20 }), r ? 'Switch clock here' : 'Start clock') : null,
      h('button.btn', { type: 'button', onclick: () => openEntrySheet({ jobId: job.id }) }, icon('plus', { size: 18 }), 'Add time'),
      h('a.btn', { href: `#/profit/${job.id}` }, icon('profit', { size: 18 }), 'Profit detail')),
    byPhase,
    h('div.card.pad', { style: { display: 'grid', gap: '12px' } },
      h('div', { style: { display: 'flex', alignItems: 'baseline' } }, h('h2.section-title', { style: { flex: 1 } }, 'Entries'), h('span.muted.num', `${entries.length}`)),
      table,
      entries.length > shown.length ? h('button.btn', { type: 'button', onclick: () => { timeState.all = true; clear(host); timeTab(host, job, client, p); } }, `Show all ${entries.length}`) : null)));
}
// Materials (addendum B): "From stock" pulls at the average cost when pulled, plus "Other costs"
// that never pass through inventory. Both count in running profit.
function materialsTab(host, job, client, p) {
  const moves = store.movesForJob(job.id);
  const costs = [...store.costsForJob(job.id)].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const stockCents = moves.reduce((s, m) => s + Math.round(-(m.qty || 0) * (m.unitCostCents || 0)), 0);
  const otherCents = costs.reduce((s, c) => s + (c.amountCents || 0), 0);
  const legacy = (job.legacy?.materialsCents || 0) + (job.legacy?.hiredLaborCents || 0);
  const phaseName = (n) => (job.phases || []).find((x) => x.n === n)?.name;
  const returned = new Map();
  for (const m of moves) if (m.kind === 'return' && m.returnOf) returned.set(m.returnOf, (returned.get(m.returnOf) || 0) + m.qty);

  const stockRows = moves.map((m) => {
    const it = store.item(m.itemId);
    const left = m.kind === 'pull' ? -m.qty - (returned.get(m.id) || 0) : 0;
    return h('tr',
      h('td.num', shortDate(m.at)),
      h('td', it ? h('a', { href: `#/inventory/${it.id}` }, it.name) : (m.itemName || 'Deleted item'), m.kind === 'return' ? h('span.sub', 'Returned to stock') : null),
      h('td.r.num', `${qtyText(-m.qty)} ${m.unit || it?.unit || ''}`),
      h('td.r.num', money(Math.round(m.unitCostCents || 0))),
      h('td.r.num', money(Math.round(-(m.qty || 0) * (m.unitCostCents || 0)))),
      h('td.r', left > 0 ? h('button.btn', { type: 'button', onclick: () => returnSheet(m, left) }, 'Return') : null));
  });
  const costRows = costs.map((c) => h('tr.link', { onclick: () => openJobCostSheet({ jobId: job.id, costId: c.id }) },
    h('td.num', shortDate(c.date)),
    h('td', h('span.title', c.vendor || '—'), h('span.sub', [c.description, c.phase != null ? `Ph ${c.phase} ${phaseName(c.phase) || ''}`.trim() : null].filter(Boolean).join(' · '))),
    h('td.r.num', money(c.amountCents)),
    h('td.r', h('button.btn', { type: 'button', onclick: (e) => { e.stopPropagation(); openJobCostSheet({ jobId: job.id, costId: c.id }); } }, 'Edit'))));

  const section = (title, total, actions, table, empty) => h('div.card.pad', { style: { display: 'grid', gap: '12px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, title), h('span.num', { style: { fontWeight: 600 } }, money(total)), actions),
    table || h('p.muted', { style: { margin: 0 } }, empty));

  host.append(h('div', { style: { display: 'grid', gap: '20px' } },
    h('div.card.pad', { style: { display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' } },
      h('div.stat', h('p.eyebrow', 'Materials so far'), h('div.val', money(p.materialsCents))),
      h('div.stat', h('p.eyebrow', 'Estimate'), h('div.val', money(job.materialsEstimateCents || 0)),
        job.materialsEstimateCents ? h('div.note', `${Math.round((p.materialsCents / job.materialsEstimateCents) * 100)}% used`) : null),
      legacy ? h('div.stat', h('p.eyebrow', 'From Airtable'), h('div.val', money(legacy)), h('div.note', 'Imported totals')) : null,
      h('div', { style: { flex: 1 } }),
      h('button.btn.primary', { type: 'button', onclick: () => openPullSheet({ jobId: job.id }) }, icon('box', { size: 18 }), 'Pull from stock'),
      h('button.btn', { type: 'button', onclick: () => openJobCostSheet({ jobId: job.id }) }, icon('plus', { size: 18 }), 'Other cost')),
    section('From stock', stockCents, null,
      stockRows.length ? h('div', { style: { overflowX: 'auto' } }, h('table.table', h('thead', h('tr', h('th', 'Date'), h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'Unit cost'), h('th.r', 'Cost'), h('th', h('span.sr-only', 'Actions')))), h('tbody', stockRows))) : null,
      'Nothing pulled yet. Use Pull from stock after a CNC run or when you take finish off the shelf.'),
    section('Other costs', otherCents, null,
      costRows.length ? h('div', { style: { overflowX: 'auto' } }, h('table.table', h('thead', h('tr', h('th', 'Date'), h('th', 'Vendor and what for'), h('th.r', 'Amount'), h('th', h('span.sr-only', 'Actions')))), h('tbody', costRows))) : null,
      'Outsourced finishing (e.g. Roberts Refinishing), one-off purchases, delivery fees and subcontractors go here.'),
    airtableUseSection(job)));
}

// Airtable Job Orders that name this job: what was used, for repairs and estimating similar work.
// A record only: Airtable's totals are already in the job's legacy figures, so it never counts in profit.
function airtableUseSection(job) {
  const match = jobMatcher(store.jobs(), store.clients());
  const rows = store.stockMoves()
    .filter((m) => m.kind === 'history-use' && match(m.jobLabel || '', m.at) === job.id)
    .sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  if (!rows.length) return null;
  let todayCents = 0;
  const trs = rows.map((m) => {
    const it = store.item(m.itemId);
    const q = -(m.qty || 0);
    const now = it?.avgCostCents != null ? Math.round(q * it.avgCostCents) : null;
    if (now != null) todayCents += now;
    return h('tr',
      h('td.num', shortDate(m.at)),
      h('td', it ? h('a', { href: `#/inventory/${it.id}` }, it.name) : (m.itemName || 'Deleted item'), m.note ? h('span.sub', m.note) : null),
      h('td.r.num', `${qtyText(q)} ${m.unit || it?.unit || ''}`),
      h('td.r.num.muted', now != null ? money(now) : '—'));
  });
  const labels = [...new Set(rows.map((m) => m.jobLabel))];
  return h('div.card.pad', { style: { display: 'grid', gap: '12px' } },
    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' } },
      h('h2.section-title', { style: { flex: 1 } }, 'From Airtable inventory'),
      h('span.num.muted', `≈ ${money(todayCents)} at today's prices`)),
    h('p.muted', { style: { margin: 0, fontSize: '13.5px' } },
      `Airtable Job Orders for “${labels.join('”, “')}”. A record of what was used, for repairs and estimating; not counted in profit above.`),
    h('div', { style: { overflowX: 'auto' } }, h('table.table',
      h('thead', h('tr', h('th', 'Date'), h('th', 'Item'), h('th.r', 'Qty'), h('th.r', 'At today\'s avg'))),
      h('tbody', trs))));
}

function returnSheet(move, max) {
  const it = store.item(move.itemId);
  let q = it && !unitInfo(it.unit).whole ? max : 1;
  const { close } = openSheet({
    title: 'Return to stock',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p', { style: { margin: 0 } }, `Put ${it?.name || 'this item'} back on the shelf at ${money(Math.round(move.unitCostCents))} each, the cost it left at. The job is credited.`),
      stepper({ value: q, unit: move.unit || it?.unit, min: 0, onChange: (v) => { q = Math.min(v, max); } })),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { if (q > 0) stock.returnToStock(move, q); close(); } }, 'Return'),
    ],
  });
}

function tasksTab(host, job) {
  const hasTemplate = (job.phases || []).some((p) => p.on !== false && p.steps?.length);
  host.append(h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' } },
    h('button.btn.primary', { type: 'button', onclick: () => openTaskSheet({ draft: { jobId: job.id } }) }, icon('plus', { size: 18 }), 'Add task'),
    hasTemplate ? h('button.btn', { type: 'button', title: 'One task for each step of the phases switched on. Steps that already have a task are skipped.', onclick: () => {
      const n = planner.addStarterTasks(job.id);
      if (!n) toast('Every phase step already has a task');
    } }, icon('tasks', { size: 18 }), 'Add starter tasks from phases') : null,
    h('button.btn', { type: 'button', onclick: () => openFinishingSheet(job.id) }, icon('calendar', { size: 18 }), 'Add finishing schedule'),
    h('a.btn.ghost', { href: '#/tasks' }, 'All tasks')),
  jobTasksPanel(job));
}

function notesTab(host, job) {
  const ta = h('textarea.input', { rows: 12, 'aria-label': 'Job notes' }, job.notes || '');
  let t;
  ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => store.update('jobs', job.id, { notes: ta.value }), 600); });
  ta.addEventListener('blur', () => { clearTimeout(t); if (ta.value !== (job.notes || '')) store.update('jobs', job.id, { notes: ta.value }); });
  host.append(h('div.card.pad', h('label.field', 'Notes', ta, h('span.hint', 'Saves as you type, on this device first.'))));
}
