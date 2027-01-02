// Clients (screens/21-ClientsLaptop.png): list on the left, detail on the right.
import { clientFiles } from '../ui/scratch-files.js';
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, initials, monthYear, mapsUrl, plural } from '../lib/format.js';
import * as store from '../data/store.js';
import { OPEN_STATUSES, statusLabel } from '../data/template.js';
import { rateChip, profitText } from '../ui/bits.js';
import { navigate } from '../lib/router.js';
import { confirmSheet } from '../ui/sheet.js';
import { jobMenu, duplicateHref } from '../ui/job-menu.js';
import { classify } from '../lib/profit.js';
import { scheduleOrder } from '../lib/schedule.js';
import { clientsMissingInfo, clientsLeftOut, leaveOut } from './contacts-fill.js';

const listState = { q: '', showAll: false };

const displayName = (c) => (c.name || '').trim() || 'Unnamed client';

function clientSummary(c) {
  const js = store.jobsForClient(c.id);
  const ps = js.map((j) => ({ j, p: store.profitFor(j) }));
  const revenue = js.reduce((s, j) => s + (j.quoteCents || 0), 0);
  const open = js.filter((j) => OPEN_STATUSES.has(j.status)).length;
  const lastStart = js.map((j) => j.startDate || '').sort().at(-1) || c.since || c.createdAt || '';
  return { c, js, ps, revenue, open, lastStart };
}

export function renderClients(root, { id } = {}) {
  const phone = matchMedia('(max-width: 819px)').matches;
  const all = store.clients().map(clientSummary);
  const q = listState.q.trim().toLowerCase();
  let list = all.filter((s) => !q || [s.c.name, s.c.contactName, s.c.email, s.c.phone, s.c.address].some((v) => v?.toLowerCase().includes(q)));
  // In the order the Schedule lists their first job, like the Jobs list. Then clients with only open
  // estimates, then everyone else, most recent work first.
  const at = new Map(scheduleOrder(store.jobs(), (j) => store.client(j.clientId)?.id || 'none').map((jobId, i) => [jobId, i]));
  const place = new Map(all.map((s) => [s, Math.min(...s.js.map((j) => at.get(j.id) ?? Infinity), at.size + (s.open ? 0 : 1))]));
  list.sort((a, b) => place.get(a) - place.get(b) || b.lastStart.localeCompare(a.lastStart) || displayName(a.c).localeCompare(displayName(b.c)));
  const total = list.length;
  if (!listState.showAll && !q) list = list.slice(0, 60);

  // On laptop and tablet, open the top client rather than an empty pane.
  if (!id && !phone && list.length) { navigate(`/clients/${list[0].c.id}`, { replace: true }); return; }
  const selected = id ? all.find((s) => s.c.id === id) : null;

  const gaps = clientsMissingInfo();
  const listPane = h('section', { style: { width: phone ? '100%' : 'clamp(280px, 28vw, 340px)', flex: 'none', borderRight: phone ? '0' : '1px solid var(--line)', padding: phone ? '0' : '24px 14px', overflowY: 'auto' }, 'aria-label': 'Client list' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '0 6px 14px' } },
      h('h1.disp', { style: { font: 'var(--type-display-l)', flex: 1 } }, 'Clients'),
      h('a.btn.primary', { href: '#/clients/new' }, icon('plus', { size: 18 }), 'New')),
    h('label.search', { style: { margin: '0 6px 12px' } }, icon('search', { size: 18 }),
      h('input', { type: 'search', placeholder: `Filter ${all.length} clients`, 'aria-label': 'Filter clients', value: listState.q,
        oninput: (e) => { listState.q = e.target.value; const pos = e.target.selectionStart; rerender(); const i = root.querySelector('input[aria-label="Filter clients"]'); i.focus(); i.setSelectionRange(pos, pos); } })),
    gaps.length ? h('div.cf-link', h('a', { href: '#/clients/contact-info' }, icon('warn', { size: 18 }), h('span', `${gaps.length} missing contact info`), icon('chevronRight', { size: 18 })),
      h('button.icon-btn', { type: 'button', title: 'Stop asking about these clients', 'aria-label': 'Stop asking about these clients', onclick: () => leaveOut(gaps) }, icon('close', { size: 18 }))) : null,
    all.length === 0
      ? h('div.empty', h('h2', 'No clients yet'), h('p', 'Add one, or import your Airtable customers from Settings.'), h('a.btn.primary', { href: '#/settings' }, 'Go to import'))
      : h('div', list.map((s) => clientRow(s, s.c.id === id))),
    !listState.showAll && !q && total > 60 ? h('button.btn', { type: 'button', style: { margin: '12px 6px', width: 'calc(100% - 12px)' }, onclick: () => { listState.showAll = true; rerender(); } }, `Show all ${total}`) : null,
    !gaps.length && clientsLeftOut().length && !q ? h('a.cf-quiet', { href: '#/clients/contact-info' }, 'Clients without full contact info') : null);

  function rerender() { clear(root); renderClients(root, { id }); }

  if (phone) {
    if (selected) { root.append(h('a', { href: '#/clients', style: { display: 'inline-flex', alignItems: 'center', gap: '4px', marginBottom: '12px' } }, icon('chevronLeft'), 'Clients'), detail(selected)); }
    else root.append(listPane);
    return;
  }
  root.classList.add('split');
  root.append(listPane,
    h('section', { style: { flex: 1, minWidth: 0, padding: '28px clamp(20px, 3vw, 32px) 48px', overflowY: 'auto' } },
      selected ? detail(selected) : id ? h('div.card.empty', h('h2', 'Client not found')) : h('div.empty', h('h2', 'Choose a client'), h('p', 'Pick someone on the left to see their jobs, site card and lifetime numbers.'))));
}

function clientRow(s, active) {
  const sub = s.js.length
    ? `${plural(s.js.length, 'job')}${s.open ? ` · ${s.open} open` : ' · closed'}`
    : 'Lead';
  return h('a', {
    href: `#/clients/${s.c.id}`, 'aria-current': active ? 'true' : null,
    style: { display: 'flex', gap: '12px', alignItems: 'center', padding: '10px', minHeight: '64px', borderRadius: '12px', textDecoration: 'none', color: 'inherit', background: active ? 'var(--brass-soft)' : 'transparent' },
  },
    h('span', { 'aria-hidden': 'true', style: { width: '40px', height: '40px', borderRadius: '50%', background: 'var(--surface-2)', display: 'grid', placeItems: 'center', font: '500 13px var(--font-ui)', color: 'var(--secondary)', flex: 'none' } }, initials(displayName(s.c))),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('span', { style: { display: 'block', fontWeight: 600, color: 'var(--heading)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, displayName(s.c)),
      h('span.muted', { style: { fontSize: '13px' } }, sub)),
    h('span.num', { style: { fontSize: '13px' } }, s.revenue ? money(s.revenue) : '—'));
}

function detail(s) {
  const { c, ps } = s;
  const settings = store.settings();
  const lifetimeProfit = ps.reduce((sum, { j, p }) => sum + (j.quoteCents != null && (p.minutes || p.materialsCents) ? p.runningProfitCents : 0), 0);
  const hrs = ps.reduce((sum, { p }) => sum + p.minutes, 0) / 60;
  const net = ps.reduce((sum, { j, p }) => sum + (j.quoteCents != null && p.minutes ? (j.quoteCents - p.materialsCents) : 0), 0);
  const avgRate = hrs > 0 ? net / hrs : null;
  const since = c.since || ps.map(({ j }) => j.startDate).filter(Boolean).sort()[0] || c.createdAt;
  const sc = c.siteCard || {};
  const address = c.address || '';

  const del = async () => {
    if (s.js.length) {
      await confirmSheet({ title: 'This client has jobs', message: `Move or delete ${c.name}'s ${plural(s.js.length, 'job')} first.`, confirmLabel: 'OK', danger: false });
      return;
    }
    if (await confirmSheet({ title: 'Delete this client?', message: `${displayName(c)} will be removed. You can undo for a few seconds afterwards.` })) {
      store.remove('clients', c.id, `Deleted ${displayName(c)}`);
      navigate('/clients');
    }
  };

  const card = (label, ...children) => h('div.card.pad', h('p.eyebrow', { style: { marginBottom: '10px' } }, label), ...children);

  return h('div',
    h('div.page-head',
      h('div.grow', h('p.eyebrow', since ? `Client since ${monthYear(since)}` : 'Client'), h('h1', displayName(c)),
        c.contactName && c.contactName !== c.name ? h('div.muted', `Contact: ${c.contactName}`) : null),
      c.phone ? h('a.btn', { href: `tel:${c.phone}` }, icon('phone', { size: 18 }), 'Call') : null,
      c.email ? h('a.btn', { href: `mailto:${c.email}` }, icon('mail', { size: 18 }), 'Email') : null,
      address ? h('a.btn', { href: mapsUrl(address), target: '_blank', rel: 'noopener' }, icon('pin', { size: 18 }), 'Maps') : null,
      h('a.btn', { href: `#/clients/${c.id}/edit` }, icon('edit', { size: 18 }), 'Edit'),
      h('a.btn.primary', { href: `#/jobs/new?client=${c.id}` }, icon('plus', { size: 18 }), 'New job')),
    h('div.grid', { style: { marginBottom: '28px', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' } },
      card('Contact',
        c.phone ? h('div.num', { style: { marginBottom: '6px' } }, h('a', { href: `tel:${c.phone}`, style: { color: 'inherit', textDecoration: 'none' } }, c.phone)) : null,
        c.email ? h('div', { style: { marginBottom: '6px', overflowWrap: 'anywhere' } }, c.email) : null,
        address ? h('a', { href: mapsUrl(address), target: '_blank', rel: 'noopener', style: { whiteSpace: 'pre-line' } }, address) : null,
        !c.phone && !c.email && !address ? h('span.muted', 'No contact details yet') : null),
      card('Site card',
        sc.gate ? h('div', h('strong', 'Gate '), sc.gate) : null,
        sc.parking ? h('div', h('strong', 'Parking '), sc.parking) : null,
        sc.notes ? h('div', h('strong', 'Notes '), sc.notes) : null,
        !sc.gate && !sc.parking && !sc.notes ? h('span.muted', 'Gate code, parking and notes for the job site. Add them from Edit.') : null),
      h('div.card.pad', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' } },
        h('div.stat', h('p.eyebrow', 'Lifetime revenue'), h('div.val', money(s.revenue))),
        h('div.stat', h('p.eyebrow', 'Lifetime profit'), h('div.val', profitText(lifetimeProfit)), h('div.note', `Running, at ${money(settings.shopRateCents, { whole: true })}/h`)),
        h('div.stat', h('p.eyebrow', 'Jobs'), h('div.val', String(s.js.length))),
        h('div.stat', h('p.eyebrow', 'Avg rate'), h('div.val', avgRate == null ? '—' : rate(avgRate)),
          avgRate != null ? h('div.note', classify(avgRate, settings.shopRateCents, settings.amberBand) === 'good' ? 'At or above shop rate' : 'Below shop rate') : null))),
    h('div', { style: { display: 'flex', alignItems: 'center', marginBottom: '12px' } }, h('h2.section-title', { style: { flex: 1 } }, 'Jobs')),
    ps.length
      ? h('div.jobs-scroll', h('table.table',
          h('thead', h('tr', h('th', { scope: 'col' }, 'Job'), h('th', { scope: 'col' }, 'Status'), h('th.r', { scope: 'col' }, 'Quote'), h('th.r.hide-phone', { scope: 'col' }, 'Running profit'), h('th.r', { scope: 'col' }, 'Rate'), h('th.dup.hide-phone', { scope: 'col' }, h('span.sr-only', 'Duplicate')))),
          h('tbody', ps.sort((a, b) => (b.j.startDate || '').localeCompare(a.j.startDate || '')).map(({ j, p }) => h('tr.link', { onclick: () => navigate(`/jobs/${j.id}`), oncontextmenu: jobMenu(j) },
            h('td', h('a.title', { href: `#/jobs/${j.id}` }, j.name), j.startDate ? h('span.sub', j.startDate.slice(0, 4)) : null),
            h('td', statusLabel(j.status)),
            h('td.r.num', money(j.quoteCents)),
            h('td.r.hide-phone', profitText(p.minutes || p.materialsCents ? p.runningProfitCents : null)),
            h('td.r', rateChip(p)),
            h('td.dup.hide-phone', h('a.icon-btn', { href: duplicateHref(j), title: 'Duplicate this job', 'aria-label': `Duplicate ${j.name}`, onclick: (e) => e.stopPropagation() }, icon('duplicate', { size: 18 }))))))))
      : h('div.card.empty', h('h2', 'No jobs yet'), h('a.btn.primary', { href: `#/jobs/new?client=${c.id}` }, icon('plus', { size: 18 }), 'Start a job')),
    clientFiles(c),
    c.notes ? h('div.card.pad', { style: { marginTop: '20px', whiteSpace: 'pre-line' } }, h('p.eyebrow', { style: { marginBottom: '8px' } }, 'Notes'), c.notes) : null,
    h('div', { style: { marginTop: '28px' } }, h('button.btn.ghost.danger', { type: 'button', onclick: del }, icon('trash', { size: 18 }), 'Delete client')));
}

// ---------- New / edit client ----------
export function renderClientForm(root, { id, returnTo, from } = {}) {
  const existing = id ? store.client(id) : null;
  if (id && !existing) { root.append(h('div.card.empty', h('h2', 'Client not found'))); return; }
  const d = existing ? structuredClone(existing) : { name: '', contactName: '', phone: '', email: '', address: '', siteCard: {}, notes: '' };
  d.siteCard ||= {};
  let err = null;

  const inp = (key, label, attrs = {}) => h('label.field', label,
    h('input.input', { value: d[key] || '', oninput: (e) => { d[key] = e.target.value; }, ...attrs }));
  const siteInp = (key, label, attrs = {}) => h('label.field', label,
    h('input.input', { value: d.siteCard[key] || '', oninput: (e) => { d.siteCard[key] = e.target.value; }, ...attrs }));

  function save() {
    d.name = (d.name || '').trim();
    if (!d.name) { err = 'A client needs a name'; clear(root); build(); root.querySelector('#c-name').focus(); return; }
    const { id: _i, ...data } = d;
    if (existing) { store.replace('clients', id, data, `Edited ${d.name}`); navigate(`/clients/${id}`); }
    else {
      const newId = store.create('clients', data, `Added ${d.name}`);
      navigate(returnTo === 'job' ? `/jobs/new?client=${newId}${from ? `&from=${from}` : ''}` : `/clients/${newId}`);
    }
  }

  function build() {
    root.append(
      h('nav.crumbs', h('a', { href: '#/clients' }, 'Clients'), icon('chevronRight'), h('span', existing ? existing.name : 'New client')),
      h('div.page-head', h('div.grow', h('h1', existing ? 'Edit client' : 'New client')),
        h('a.btn', { href: existing ? `#/clients/${id}` : '#/clients' }, 'Cancel'),
        h('button.btn.primary.lg', { type: 'button', onclick: save }, icon('check', { size: 18 }), 'Save client')),
      h('form.card.pad', { style: { display: 'grid', gap: '16px', maxWidth: '860px' }, onsubmit: (e) => { e.preventDefault(); save(); } },
        h('div.grid.cols-2',
          h('label.field', 'Name', h('input.input', { id: 'c-name', value: d.name, required: true, 'aria-invalid': err ? 'true' : null, oninput: (e) => { d.name = e.target.value; } }), err ? h('span.err', err) : h('span.hint', 'Person or company')),
          inp('contactName', 'Contact person', { placeholder: 'If different from the name' })),
        h('div.grid.cols-2',
          inp('phone', 'Phone', { type: 'tel', inputmode: 'tel' }),
          inp('email', 'Email', { type: 'email', inputmode: 'email' })),
        h('label.field', 'Address', h('textarea.input', { rows: 2, oninput: (e) => { d.address = e.target.value; } }, d.address || '')),
        h('p.eyebrow', { style: { margin: '8px 0 0' } }, 'Site card'),
        h('div.grid.cols-3', siteInp('gate', 'Gate code'), siteInp('parking', 'Parking'), siteInp('notes', 'Site notes', { placeholder: 'Pets, access, power' })),
        h('label.field', 'Notes', h('textarea.input', { rows: 3, oninput: (e) => { d.notes = e.target.value; } }, d.notes || '')),
        h('button', { type: 'submit', hidden: true })));
  }
  build();
}
