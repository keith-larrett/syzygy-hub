// App frame: sidebar (laptop), icon rail (tablet), bottom tabs (phone), top bar, sync line.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import { navigate } from '../lib/router.js';
import { initials } from '../lib/format.js';
import { statusLabel } from '../data/template.js';
import { openSheet } from './sheet.js';
import { openPullSheet, openJobCostSheet } from './stock-sheets.js';

/** The job on screen, if any, so quick add fills it in. */
function currentJobId() {
  const m = location.hash.match(/^#\/jobs\/([^/?]+)/);
  return m && m[1] !== 'new' && store.job(m[1]) ? m[1] : null;
}

export const SECTIONS = [
  { id: 'today', label: 'Today', icon: 'today', phase: 5 },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', phase: 4 },
  { id: 'tasks', label: 'Tasks', icon: 'tasks', phase: 4 },
  { id: 'jobs', label: 'Jobs', icon: 'jobs' },
  { id: 'clients', label: 'Clients', icon: 'clients' },
  { id: 'inventory', label: 'Inventory', icon: 'inventory' },
  { id: 'schedule', label: 'Schedule', icon: 'schedule', phase: 5 },
  { id: 'profit', label: 'Profit', icon: 'profit', phase: 3 },
  { sep: true },
  { id: 'time', label: 'Time', icon: 'time', phase: 3 },
  { id: 'equipment', label: 'Equipment', icon: 'equipment', phase: 5 },
  { id: 'reports', label: 'Reports', icon: 'reports', phase: 3 },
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

  els.sync = h('button.sync', { type: 'button', onclick: () => { if (store.syncState().kind === 'error') location.reload(); } });
  els.syncPhone = h('button.sync.only-phone', { type: 'button', 'aria-label': 'Sync status' });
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

  const topbar = h('header.topbar',
    els.phoneTitle,
    searchBox(),
    h('div.spacer'),
    els.syncPhone,
    addButton(),
    h('button.btn.hide-phone', { type: 'button', onclick: askClaude }, icon('spark', { size: 18 }), 'Ask Claude'),
    h('button.icon-btn.only-phone', { type: 'button', 'aria-label': 'Ask Claude', onclick: askClaude }, icon('spark')));

  root.append(h('div.app', els.nav, h('div.main', els.banner, topbar, els.content), els.tabbar));
  store.onChange(updateSync);
  updateSync();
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
  const s = store.syncState();
  const ic = { synced: 'cloudOk', syncing: 'sync', offline: 'cloudOff', error: 'warn' }[s.kind];
  for (const el of [els.sync, els.syncPhone]) {
    el.className = `sync ${s.kind}${el === els.syncPhone ? ' only-phone' : ''}`;
    clear(el).append(icon(ic, { label: s.label }));
    if (el === els.sync) el.append(h('span.sync-label', s.label));
    el.title = s.detail || s.label;
  }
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
      return [j.name, j.legacyName, j.type, c?.name].some((v) => v?.toLowerCase().includes(q));
    }).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')).slice(0, 8)
      .map((j) => ({ href: `#/jobs/${j.id}`, title: j.name, sub: `${store.client(j.clientId)?.name || ''} · ${statusLabel(j.status)}`, kind: 'Job' }));
    const st = store.items().filter((i) => !i.archived && [i.name, i.code, i.supplierCode, i.supplier].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 6).map((i) => ({ href: `#/inventory/${i.id}`, title: i.name, sub: `${i.onHand ?? 0} ${i.unit || ''} · ${[i.supplier, i.code].filter(Boolean).join(' · ')}`, kind: 'Stock' }));
    items = [...cl, ...jb, ...st];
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
    h('button', { type: 'button', disabled: true }, icon('tasks', { size: 20 }), 'Task', h('span.note', 'Phase 4')),
    h('button', { type: 'button', disabled: true }, icon('time', { size: 20 }), 'Time entry', h('span.note', 'Phase 3')),
    h('button', { type: 'button', onclick: () => { menu.hidden = true; openPullSheet({ jobId: currentJobId() }); } }, icon('box', { size: 20 }), 'Stock pull'),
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

function askClaude() {
  openSheet({
    title: 'Ask Claude',
    body: h('div',
      h('p', { style: { marginTop: 0 } }, 'Claude will read receipts, build job templates, draft estimates from past jobs and answer questions about your numbers. It will always propose changes for you to approve.'),
      h('p.muted', { style: { marginBottom: 0 } }, 'This panel arrives once there are hours and materials to talk about, after the time clock (Phase 3).')),
  });
}

export { initials };
