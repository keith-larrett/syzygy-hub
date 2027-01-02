// App frame: sidebar (laptop), icon rail (tablet), bottom tabs (phone), top bar, sync line.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { openDeliverySheet } from './deliveries.js';
import { matches, carrierText } from '../lib/deliveries.js';
import * as store from '../data/store.js';
import { navigate } from '../lib/router.js';
import { initials, shortDate } from '../lib/format.js';
import { statusLabel } from '../data/template.js';
import { jobNames } from '../lib/job-lists.js';
import { openPullSheet, openJobCostSheet } from './stock-sheets.js';
import { openClockSheet, openRunningSheet, openEntrySheet } from './time-sheets.js';
import * as clock from '../data/clock.js';
import { stopwatch, localDate } from '../lib/time.js';
import * as gcal from '../data/gcal.js';
import { openTaskSheet, openBlockSheet } from './plan-editors.js';
import { dayStartMin } from '../data/planner.js';
import { toggleClaude } from './claude-panel.js';

/** The job on screen, if any, so quick add fills it in. */
function currentJobId() {
  const m = location.hash.match(/^#\/jobs\/([^/?]+)/);
  return m && m[1] !== 'new' && store.job(m[1]) ? m[1] : null;
}

export const SECTIONS = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks' },
  { id: 'lists', label: 'Idea lists', icon: 'lists' },
  { id: 'jobs', label: 'Jobs', icon: 'jobs' },
  { id: 'activities', label: 'Activities', icon: 'activities' },
  { id: 'clients', label: 'Clients', icon: 'clients' },
  { id: 'inventory', label: 'Inventory', icon: 'inventory' },
  { id: 'scratchpad', label: 'ScratchPad', icon: 'scratchpad' },
  { id: 'schedule', label: 'Schedule', icon: 'schedule' },
  { id: 'profit', label: 'Profit', icon: 'profit' },
  { sep: true },
  { id: 'time', label: 'Time', icon: 'time' },
  { id: 'equipment', label: 'Equipment', icon: 'equipment' },
  { id: 'reports', label: 'Reports', icon: 'reports' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
  { id: 'estimates', label: 'Estimates', icon: 'estimates', later: true },
];
const PHONE_TABS = ['today', 'calendar', 'tasks', 'jobs', 'more'];

let els = {};

export function mountShell(root) {
  const navItems = SECTIONS.map((s) => s.sep
    ? h('div.sep', { role: 'separator' })
    : h('a.item', { href: `#/${s.id}`, 'data-section': s.id, title: s.label },
        icon(s.icon), h('span.label', s.label), s.later ? h('span.later', 'Later') : null));

  const syncClick = () => {
    if (store.syncState().kind === 'error') location.reload();
    else if (['error', 'needs-setup'].includes(gcal.getStatus().kind)) { if (gcal.getStatus().connected === false) navigate('/settings'); else gcal.syncNow(); }
  };
  els.sync = h('button.sync', { type: 'button', onclick: syncClick });
  els.syncPhone = h('button.sync.only-phone', { type: 'button', 'aria-label': 'Sync status', onclick: syncClick });
  els.nav = h('nav.nav', { 'aria-label': 'Main' },
    h('a.brand', { href: '#/today', 'aria-label': 'Syzygy Woodworks Hub, Today' },
      h('img', { src: 'img/logo-mark.svg', alt: '', width: 42, height: 42 }),
      h('img.wordmark', { src: 'img/logo-wordmark.svg', alt: '', width: 128, height: 37 })),
    navItems,
    h('div.foot', els.sync));

  els.tabbar = h('nav.tabbar', { 'aria-label': 'Main' }, PHONE_TABS.map((id) => {
    const s = SECTIONS.find((x) => x.id === id) || { id: 'more', label: 'More', icon: 'more' };
    return h('a', { href: `#/${s.id}`, 'data-section': s.id }, icon(s.icon), h('span', s.label));
  }));

  els.phoneTitle = h('div.phone-title.disp', { style: { font: 'var(--type-display-m)' } });
  els.content = h('main.content', { id: 'main', tabindex: '-1' });
  els.banner = h('div.demo-banner', { hidden: true });

  els.clock = h('div.clock-slot');
  els.clockPhone = h('div.clock-float.only-phone');
  const topbar = h('header.topbar',
    els.phoneTitle,
    searchBox(),
    h('div.spacer'),
    els.syncPhone,
    els.clock,
    addButton(),
    h('button.btn.hide-phone', { type: 'button', onclick: askClaude }, icon('spark', { size: 18 }), 'Ask Claude'),
    h('button.icon-btn.only-phone', { type: 'button', 'aria-label': 'Ask Claude', onclick: askClaude }, icon('spark')));

  root.append(h('div.app', els.nav, h('div.main', els.banner, topbar, els.content), els.clockPhone, els.tabbar));
  store.onChange(updateSync);
  gcal.onStatus(updateSync);
  store.onChange(updateClock);
  updateSync();
  updateClock();
  setInterval(tick, 1000);
  return els.content;
}

export function setDemoBanner(on, onReset) {
  els.banner.hidden = !on;
  clear(els.banner);
  if (on) {
    els.banner.append(
      h('strong', 'Demo mode.'),
      h('span.long', 'Sample data kept in this browser only. Firebase is not connected yet.'),
      h('button.btn', { type: 'button', style: { minHeight: '32px' }, onclick: onReset }, 'Reset sample data'));
  }
}

export function setActive(sectionId, title) {
  // The calendar wants the width: the sidebar folds to the icon rail there (screen 09).
  els.nav.parentElement?.classList.toggle('rail', sectionId === 'calendar' || sectionId === 'schedule');
  if (sectionId !== 'today') document.body.classList.remove('today-clock');
  const phoneSection = PHONE_TABS.includes(sectionId) ? sectionId : 'more';
  for (const a of els.nav.querySelectorAll('a.item')) {
    if (a.dataset.section === sectionId) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  for (const a of els.tabbar.querySelectorAll('a')) {
    if (a.dataset.section === phoneSection) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  els.phoneTitle.textContent = title || '';
  document.title = title ? `${title} · Syzygy Hub` : 'Syzygy Hub';
}

function updateSync() {
  let s = store.syncState();
  const g = gcal.getStatus();
  // Spec 8: the fourth state, "Google Calendar sync error · Retry", when the hub itself is fine.
  if (s.kind === 'synced' && gcal.isConfigured() && g.kind === 'error') s = { kind: 'error', label: 'Google Calendar sync error · Retry', detail: g.message };
  const ic = { synced: 'cloudOk', syncing: 'sync', offline: 'cloudOff', error: 'warn' }[s.kind];
  for (const el of [els.sync, els.syncPhone]) {
    el.className = `sync ${s.kind}${el === els.syncPhone ? ' only-phone' : ''}`;
    clear(el).append(icon(ic, { label: s.label }));
    if (el === els.sync) el.append(h('span.sync-label', s.label));
    el.title = s.detail || s.label;
  }
}

// ---------- Running clock (spec 6: clock pill) ----------
let clockKey = '';
function updateClock() {
  const r = store.running();
  const key = r ? `${r.id}|${r.start}|${r.jobId}|${r.phase}|${r.overhead}|${r.partId}` : '';
  if (key === clockKey && els.clock.childElementCount) { tick(); return; }
  clockKey = key;
  clear(els.clock); clear(els.clockPhone);
  if (!r) {
    els.clock.append(h('button.btn.clock-in', { type: 'button', onclick: () => openClockSheet(), title: 'Start the clock' }, icon('play', { size: 18 }), h('span.hide-phone', 'Clock in')));
    els.clockPhone.hidden = true;
    return;
  }
  const pill = (phone) => h('div.clock-pill',
    h('button.clock-main', { type: 'button', onclick: openRunningSheet, 'aria-label': 'Running clock, open' },
      h('span.dot', { 'aria-hidden': 'true' }),
      h('span.clock-what', clock.targetLabel(r)),
      r.phase != null && !phone ? h('span.clock-phase', clock.phaseLabel(r)) : null,
      h('span.clock-time.num', { 'data-start': r.start }, stopwatch(Date.now() - Date.parse(r.start)))),
    h('button.clock-btn', { type: 'button', 'aria-label': 'Switch job', title: 'Switch', onclick: () => openClockSheet() }, icon('switch', { size: 18 })),
    h('button.clock-btn.stop', { type: 'button', 'aria-label': 'Stop clock', title: 'Stop', onclick: () => clock.stop() }, icon('stop', { size: 16 })));
  els.clock.append(pill(false));
  els.clockPhone.append(pill(true));
  els.clockPhone.hidden = false;
}
function tick() {
  for (const el of document.querySelectorAll('[data-start]')) el.textContent = stopwatch(Date.now() - Date.parse(el.dataset.start));
}

// ---------- Global search (/) ----------
function searchBox() {
  const input = h('input', { type: 'search', placeholder: 'Search clients, jobs and stock', 'aria-label': 'Search clients, jobs and stock', autocomplete: 'off' });
  const results = h('div.search-results.card', { hidden: true, role: 'listbox' });
  let items = [];
  let active = -1;

  function run() {
    const q = input.value.trim().toLowerCase();
    clear(results);
    if (!q) { results.hidden = true; return; }
    const cl = store.clients().filter((c) => [c.name, c.contactName, c.email, c.phone, c.address].some((v) => v?.toLowerCase().includes(q)))
      .slice(0, 6).map((c) => ({ href: `#/clients/${c.id}`, title: c.name, sub: c.address?.split('\n')[0] || '', kind: 'Client' }));
    const jb = store.jobs().filter((j) => {
      const c = store.client(j.clientId);
      return [...jobNames(j), c?.name].some((v) => v?.toLowerCase().includes(q));
    }).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')).slice(0, 8)
      .map((j) => ({ href: `#/jobs/${j.id}`, title: j.name, sub: `${store.client(j.clientId)?.name || ''} · ${statusLabel(j.status)}`, kind: 'Job' }));
    const st = store.items().filter((i) => !i.archived && [i.name, i.code, i.supplierCode, i.supplier].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 6).map((i) => ({ href: `#/inventory/${i.id}`, title: i.name, sub: `${i.onHand ?? 0} ${i.unit || ''} · ${[i.supplier, i.code].filter(Boolean).join(' · ')}`, kind: 'Stock' }));
    const dl = store.deliveries().filter((d) => matches(d, q)).sort((a, b) => !!a.done - !!b.done || store.deliveryDay(b).localeCompare(store.deliveryDay(a)))
      .slice(0, 5).map((d) => ({ href: `#/deliveries?q=${encodeURIComponent(d.what)}`, title: d.what, sub: `${carrierText(d) || 'No carrier'} · ${d.done ? 'delivered' : 'expected'} ${shortDate(store.deliveryDay(d))}`, kind: 'Delivery' }));
    items = [...cl, ...jb, ...st, ...dl];
    active = items.length ? 0 : -1;
    if (!items.length) results.append(h('div', { style: { padding: '12px', color: 'var(--muted)' } }, 'Nothing found'));
    items.forEach((it, i) => results.append(h(`a${i === 0 ? '.active' : ''}`, { href: it.href, role: 'option', onclick: () => close() },
      h('span', h('strong', it.title), it.sub ? h('span.muted', { style: { display: 'block', fontSize: '13px' } }, it.sub) : null),
      h('span.kind', it.kind))));
    results.hidden = false;
  }
  function close() { results.hidden = true; input.value = ''; input.blur(); }
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    const links = [...results.querySelectorAll('a')];
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!links.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
      links.forEach((a, i) => a.classList.toggle('active', i === active));
    } else if (e.key === 'Enter' && links[active]) { e.preventDefault(); location.hash = links[active].getAttribute('href'); close(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 150));
  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.target.closest('input, textarea, select, [contenteditable]')) { e.preventDefault(); input.focus(); }
  });
  return h('div.search-wrap', h('label.search', icon('search', { size: 18 }), input, h('span.key', { 'aria-hidden': 'true' }, '/')), results);
}

// ---------- Quick add (Q) ----------
function addButton() {
  const menu = h('div.menu.card', { hidden: true },
    h('button', { type: 'button', onclick: () => go('/jobs/new') }, icon('jobs', { size: 20 }), 'New job'),
    h('button', { type: 'button', onclick: () => go('/clients/new') }, icon('clients', { size: 20 }), 'New client'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; openTaskSheet({ draft: { jobId: currentJobId() } }); } }, icon('tasks', { size: 20 }), 'Task'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; const now = new Date(); const m = Math.max(dayStartMin(), Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15); const jobId = currentJobId(); openBlockSheet({ date: localDate(), a: m, b: m + 60, cat: 'job', jobId }); } }, icon('calendar', { size: 20 }), 'Block'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; if (store.running()) openRunningSheet(); else openClockSheet({ jobId: currentJobId() }); } }, icon('play', { size: 20 }), 'Clock in or switch'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; openEntrySheet({ jobId: currentJobId() }); } }, icon('time', { size: 20 }), 'Time entry'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; openPullSheet({ jobId: currentJobId() }); } }, icon('box', { size: 20 }), 'Stock pull'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; openDeliverySheet({ draft: { jobId: currentJobId() } }); } }, icon('truck', { size: 20 }), 'Delivery'),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; const j = currentJobId(); if (j) openJobCostSheet({ jobId: j }); else navigate('/jobs'); } }, icon('plus', { size: 20 }), 'Job cost', h('span.note', 'on a job')),
    h('button', { type: 'button', onclick: () => go('/purchasing') }, icon('download', { size: 20 }), 'Purchase'));
  function go(path) { menu.hidden = true; navigate(path); }
  const btn = h('button.btn.primary', { type: 'button', 'aria-haspopup': 'menu', onclick: () => { menu.hidden = !menu.hidden; } },
    icon('plus', { size: 18 }), h('span.hide-phone', 'Add'), h('span.kbd.hide-phone', 'Q'));
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) menu.hidden = true; });
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'q' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea, select, [contenteditable]')) {
      menu.hidden = !menu.hidden;
      if (!menu.hidden) menu.querySelector('button').focus();
    }
    if (e.key === 'Escape') menu.hidden = true;
  });
  const wrap = h('div', { style: { position: 'relative' } }, btn, menu);
  return wrap;
}

function askClaude() { toggleClaude(); }

export { initials };
