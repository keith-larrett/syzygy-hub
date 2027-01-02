// Entry point: pick a backend, sign in, mount the shell and route.
import { h, clear } from './lib/h.js';
import { icon } from './lib/icons.js';
import { firebaseConfig } from './config.js';
import * as store from './data/store.js';
import { route, fallback, startRouter, resolve, navigate } from './lib/router.js';
import { mountShell, setActive, setDemoBanner, SECTIONS } from './ui/shell.js';
import { initToasts, toast } from './ui/toast.js';
import { renderJobs } from './screens/jobs.js';
import { renderActivities } from './screens/activities.js';
import { renderJobDetail } from './screens/job-detail.js';
import { renderJobForm } from './screens/job-form.js';
import { renderTemplateForm } from './screens/template-form.js';
import { renderClients, renderClientForm } from './screens/clients.js';
import { renderContactsFill } from './screens/contacts-fill.js';
import { renderSettings } from './screens/settings.js';
import { renderInventory, renderItemForm } from './screens/inventory.js';
import { renderPurchasing } from './screens/purchasing.js';
import { renderPlaceholder, renderMore } from './screens/placeholder.js';
import { renderTime } from './screens/time.js';
import { renderProfit, renderJobProfit } from './screens/profit.js';
import { renderReports } from './screens/reports.js';
import { renderCalendar } from './screens/calendar.js';
import { renderLists } from './screens/lists.js';
import { renderTasks } from './screens/tasks.js';
import { renderToday } from './screens/today.js';
import { renderDeliveries } from './screens/deliveries.js';
import { renderSchedule } from './screens/schedule.js';
import { renderEquipment } from './screens/equipment.js';
import { renderScratchpad, renderScratchFile } from './screens/scratchpad.js';
import { renderInsurance } from './screens/insurance.js';
import * as gcal from './data/gcal.js';
import { startBlockWatch } from './ui/block-watch.js';

const appRoot = document.getElementById('app');
let content = null;
let currentView = null; // { section, title, render(root), live }
let dirty = false;

async function boot() {
  const demo = !firebaseConfig.apiKey || new URLSearchParams(location.search).has('demo');
  let backend;
  if (demo) {
    const { createDemoBackend } = await import('./data/backend-demo.js');
    backend = createDemoBackend();
  } else {
    try {
      const { createFirestoreBackend } = await import('./data/backend-firestore.js');
      backend = createFirestoreBackend(firebaseConfig);
    } catch (err) {
      console.error(err);
      showMessage('The hub could not start', 'Firebase failed to load. Check your connection and reload.');
      return;
    }
  }
  store.setBackend(backend);
  initToasts();

  let started = false;
  backend.onUser((u) => {
    if (!u) { store.stopSync(); started = false; content = null; showSignIn(); return; }
    if (started) return;
    started = true;
    store.startSync(u);
    mountApp(demo);
  });
}

function mountApp(demo) {
  clear(appRoot);
  content = mountShell(appRoot);
  setDemoBanner(demo, () => { store.resetDemo(); toast('Sample data reset'); });
  defineRoutes();
  openOnToday();
  store.onChange(onDataChange);
  startRouter();
  gcal.startAutoSync();
  gcal.onStatus(() => { if (['calendar', 'settings', 'today'].includes(currentView?.section)) onDataChange(); });
  startBlockWatch();
}

/**
 * The installed app always opens on Today. Copies installed before start_url was Today still open on
 * Jobs, so that address counts as a plain start too. A reload stays where it was.
 */
function openOnToday() {
  const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  if (!reloaded && matchMedia('(display-mode: standalone)').matches && location.hash === '#/jobs') history.replaceState(null, '', '#/today');
}

function defineRoutes() {
  const view = (section, title, render, { live = true } = {}) => { currentView = { section, title, render, live }; draw(); };
  route('/jobs', () => view('jobs', 'Jobs', renderJobs));
  route('/jobs/new', (_, q) => view('jobs', 'New job', (r) => renderJobForm(r, { clientId: q.client, from: q.from }), { live: false }));
  route('/jobs/:id/edit', ({ id }) => navigate(`/jobs/${id}`, { replace: true })); // links from before the job page was editable
  route('/jobs/:id', ({ id }) => view('jobs', store.job(id)?.name || 'Job', (r) => renderJobDetail(r, { id })));
  route('/activities', () => view('activities', 'Activities', renderActivities));
  route('/clients', () => view('clients', 'Clients', (r) => renderClients(r, {})));
  route('/clients/new', (_, q) => view('clients', 'New client', (r) => renderClientForm(r, { returnTo: q.returnTo, from: q.from }), { live: false }));
  route('/clients/contact-info', () => view('clients', 'Missing contact info', renderContactsFill));
  route('/clients/:id/edit', ({ id }) => view('clients', 'Edit client', (r) => renderClientForm(r, { id }), { live: false }));
  route('/clients/:id', ({ id }) => view('clients', store.client(id)?.name || 'Client', (r) => renderClients(r, { id })));
  route('/inventory', () => view('inventory', 'Inventory', (r) => renderInventory(r, {})));
  route('/inventory/new', () => view('inventory', 'New item', (r) => renderItemForm(r, {}), { live: false }));
  route('/inventory/:id/edit', ({ id }) => view('inventory', 'Edit item', (r) => renderItemForm(r, { id }), { live: false }));
  route('/inventory/:id', ({ id }) => view('inventory', store.item(id)?.name || 'Item', (r) => renderInventory(r, { id })));
  route('/purchasing', () => view('inventory', 'Purchasing', (r) => renderPurchasing(r, {})));
  route('/purchasing/:id', ({ id }) => view('inventory', 'Purchasing', (r) => renderPurchasing(r, { id })));
  route('/time', () => view('time', 'Time', renderTime));
  route('/profit', () => view('profit', 'Profit', renderProfit));
  route('/profit/:id', ({ id }) => view('profit', store.job(id)?.name || 'Profit', (r) => renderJobProfit(r, { id })));
  route('/reports', () => view('reports', 'Reports', (r) => renderReports(r, { tab: 'project' })));
  route('/reports/work', () => view('reports', 'Reports', (r) => renderReports(r, { tab: 'work' })));
  route('/reports/shop-rate', () => view('reports', 'Reports', (r) => renderReports(r, { tab: 'rate' })));
  route('/templates/:id', ({ id }) => view('settings', 'Job template', (r) => renderTemplateForm(r, { id }), { live: false }));
  route('/settings', () => view('settings', 'Settings', renderSettings));
  route('/calendar', () => view('calendar', 'Calendar', renderCalendar));
  route('/tasks', () => view('tasks', 'Tasks', renderTasks));
  route('/lists', () => view('lists', 'Idea lists', (r) => renderLists(r, {})));
  route('/lists/:id', ({ id }) => view('lists', 'Idea lists', (r) => renderLists(r, { id })));
  route('/today', () => view('today', 'Today', renderToday));
  route('/deliveries', (_, q) => view('today', 'Deliveries', (r) => renderDeliveries(r, q)));
  route('/schedule', () => view('schedule', 'Schedule', renderSchedule));
  route('/equipment', () => view('equipment', 'Equipment', (r) => renderEquipment(r, {})));
  route('/equipment/insurance', () => view('equipment', 'Insurance list', renderInsurance));
  route('/equipment/:id', ({ id }) => view('equipment', store.equipmentItem(id)?.name || 'Equipment', (r) => renderEquipment(r, { id })));
  route('/scratchpad', () => view('scratchpad', 'ScratchPad', (r) => renderScratchpad(r, {})));
  route('/scratchpad/:app', ({ app }) => view('scratchpad', 'ScratchPad', (r) => renderScratchpad(r, { app })));
  route('/scratchpad/:app/new', ({ app }, q) => view('scratchpad', 'ScratchPad', (r) => renderScratchFile(r, { app, jobId: q.job, clientId: q.client })));
  route('/scratchpad/:app/:id', ({ app, id }) => view('scratchpad', store.scratchFile(id)?.name || 'ScratchPad', (r) => renderScratchFile(r, { app, id })));
  route('/more', () => view('more', 'More', renderMore));
  for (const s of SECTIONS) {
    if (s.sep || ['jobs', 'activities', 'clients', 'settings', 'inventory', 'time', 'profit', 'reports', 'calendar', 'tasks', 'lists', 'today', 'schedule', 'equipment', 'scratchpad'].includes(s.id)) continue;
    route(`/${s.id}`, () => view(s.id, s.label, (r) => renderPlaceholder(r, s.id)));
  }
  fallback(() => navigate('/today', { replace: true }));
}

function draw({ keepScroll = false } = {}) {
  if (!content || !currentView) return;
  const y = window.scrollY;
  const inner = [...content.querySelectorAll('section')].map((s) => s.scrollTop);
  setActive(currentView.section, currentView.title);
  clear(content);
  content.className = 'content';
  if (store.isDenied()) { content.append(notAllowed()); return; }
  if (!store.isLoaded()) { content.append(loading()); return; }
  try {
    currentView.render(content);
  } catch (err) {
    // A screen that fails to draw must never leave a blank page: say so and offer a way out.
    console.error(err);
    clear(content);
    content.append(h('div.card.empty',
      h('h2', 'This screen hit a problem'),
      h('p', `Your data is safe. ${err?.message ? `(${err.message})` : ''}`),
      h('div', { style: { display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' } },
        h('button.btn.primary', { type: 'button', onclick: () => { for (const k of Object.keys(localStorage)) if (/^hub-/.test(k)) localStorage.removeItem(k); location.reload(); } }, 'Reset view settings and reload'),
        h('a.btn', { href: '#/today' }, 'Go to Today'))));
  }
  if (keepScroll) {
    window.scrollTo(0, y);
    content.querySelectorAll('section').forEach((s, i) => { if (inner[i]) s.scrollTop = inner[i]; });
  } else window.scrollTo(0, 0);
  dirty = false;
}

// Live screens redraw when data changes, but never while you're typing in them.
function onDataChange() {
  if (!currentView) return;
  if (!currentView.live && store.isLoaded() && content?.childElementCount && !content.querySelector('.skeleton')) return;
  const a = document.activeElement;
  if (a && content?.contains(a) && a.matches('input, textarea, select')) { dirty = true; return; }
  if (document.querySelector('dialog[open]')) { dirty = true; return; }
  if (document.body.classList.contains('dragging') || document.querySelector('.ctx-menu')) { dirty = true; return; }
  draw({ keepScroll: true });
}
window.addEventListener('hub:dragend', () => setTimeout(() => { if (dirty && !document.body.classList.contains('dragging')) draw({ keepScroll: true }); }, 0));
document.addEventListener('focusout', () => setTimeout(() => {
  const a = document.activeElement;
  if (dirty && !(a && content?.contains(a) && a.matches('input, textarea, select')) && !document.querySelector('dialog[open]')) draw({ keepScroll: true });
}, 0));
document.addEventListener('close', () => { if (dirty) setTimeout(() => draw({ keepScroll: true }), 0); }, true);

function notAllowed() {
  const u = store.user();
  return h('div.card.empty',
    h('h2', 'This account is not allowed in'),
    h('p', `You are signed in as ${u?.email || 'an unknown account'}. The hub only opens for the owner's Google account.`),
    h('button.btn.primary', { type: 'button', onclick: () => store.signOut() }, 'Sign out and switch account'));
}

function loading() {
  return h('div', { style: { display: 'grid', gap: '14px', maxWidth: '720px' }, 'aria-busy': 'true', 'aria-label': 'Loading' },
    h('div.skeleton', { style: { width: '40%', height: '40px' } }),
    ...Array.from({ length: 6 }, () => h('div.skeleton', { style: { height: '48px' } })));
}

function showSignIn() {
  clear(appRoot);
  const err = h('p.err', { role: 'alert', style: { color: 'var(--bad)' } });
  appRoot.append(h('div.center-screen', h('div.card.signin',
    h('img', { src: 'img/logo-stacked.svg', alt: 'Syzygy Woodworks' }),
    h('h1', 'Syzygy Hub'),
    h('p', 'Sign in with your Google account to open the shop.'),
    h('button.btn.primary.lg', { type: 'button', style: { width: '100%' }, onclick: async () => {
      err.textContent = '';
      try { await store.signIn(); } catch (e) { err.textContent = e.code === 'auth/unauthorized-domain' ? 'This web address is not on the Firebase authorised domains list yet.' : (e.message || 'Sign-in failed'); }
    } }, 'Sign in with Google'),
    err)));
}

function showMessage(title, text) {
  clear(appRoot);
  appRoot.append(h('div.center-screen', h('div.card.signin', icon('warn', { size: 40 }), h('h1', title), h('p', text),
    h('button.btn.primary', { type: 'button', onclick: () => location.reload() }, 'Reload'))));
}

// Firestore says no: this Google account isn't the owner.
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.code === 'permission-denied') toast('This Google account is not allowed to use the hub.');
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          toast('A new version is ready.', { duration: 15000, action: h('button.btn', { type: 'button', onclick: () => {
            // Activate the waiting worker, then reload once it controls the page.
            navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
            nw.postMessage('skipWaiting');
          } }, 'Reload') });
        }
      });
    });
  }).catch((err) => console.warn('Service worker not registered', err));
}

boot();
export { resolve };
