// Service worker: the hub opens and works with no signal.
// `npm run release` rewrites VERSION and PRECACHE. A new VERSION makes a new cache and deletes old ones.
const VERSION = '0.35.1';
const CACHE = `syzygy-hub-${VERSION}`;
const PRECACHE = [
  "./",
  "./css/app.css",
  "./css/fonts.css",
  "./css/tokens.css",
  "./fonts/dm-mono-400.woff2",
  "./fonts/dm-mono-500.woff2",
  "./fonts/dm-sans-var.woff2",
  "./fonts/playfair-400.woff2",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./img/logo-mark.svg",
  "./img/logo-stacked.svg",
  "./img/logo-wordmark.svg",
  "./index.html",
  "./js/config.js",
  "./js/data/backend-demo.js",
  "./js/data/backend-firestore.js",
  "./js/data/brief.js",
  "./js/data/claude.js",
  "./js/data/clock.js",
  "./js/data/deliveries.js",
  "./js/data/equip.js",
  "./js/data/files.js",
  "./js/data/gcal.js",
  "./js/data/merge.js",
  "./js/data/planner.js",
  "./js/data/scheduler.js",
  "./js/data/seed-demo.js",
  "./js/data/stock.js",
  "./js/data/store.js",
  "./js/data/template.js",
  "./js/lib/activities.js",
  "./js/lib/brief.js",
  "./js/lib/claude-plan-tools.js",
  "./js/lib/claude-tools.js",
  "./js/lib/clear-calendar.js",
  "./js/lib/contacts.js",
  "./js/lib/copy-job.js",
  "./js/lib/deliveries.js",
  "./js/lib/equipment.js",
  "./js/lib/format.js",
  "./js/lib/h.js",
  "./js/lib/history.js",
  "./js/lib/icons.js",
  "./js/lib/ids.js",
  "./js/lib/inventory.js",
  "./js/lib/job-lists.js",
  "./js/lib/merge-jobs.js",
  "./js/lib/phases.js",
  "./js/lib/plan.js",
  "./js/lib/profit.js",
  "./js/lib/repeat.js",
  "./js/lib/reports.js",
  "./js/lib/router.js",
  "./js/lib/schedule.js",
  "./js/lib/scratch.js",
  "./js/lib/stock-usage.js",
  "./js/lib/time.js",
  "./js/lib/todo.js",
  "./js/lib/tsheets.js",
  "./js/lib/zip.js",
  "./js/main.js",
  "./js/screens/activities.js",
  "./js/screens/calendar.js",
  "./js/screens/clear-calendar.js",
  "./js/screens/clients.js",
  "./js/screens/contacts-fill.js",
  "./js/screens/deliveries.js",
  "./js/screens/equipment-import.js",
  "./js/screens/equipment.js",
  "./js/screens/gantt-import.js",
  "./js/screens/insurance.js",
  "./js/screens/inventory.js",
  "./js/screens/job-detail.js",
  "./js/screens/job-form.js",
  "./js/screens/jobs.js",
  "./js/screens/lists.js",
  "./js/screens/placeholder.js",
  "./js/screens/profit.js",
  "./js/screens/purchasing.js",
  "./js/screens/report-shop-rate.js",
  "./js/screens/reports.js",
  "./js/screens/schedule.js",
  "./js/screens/scratchpad.js",
  "./js/screens/settings-plan.js",
  "./js/screens/settings.js",
  "./js/screens/tasks.js",
  "./js/screens/template-form.js",
  "./js/screens/time.js",
  "./js/screens/today.js",
  "./js/screens/todoist-import.js",
  "./js/screens/tsheets-import.js",
  "./js/ui/bits.js",
  "./js/ui/block-watch.js",
  "./js/ui/brief.js",
  "./js/ui/claude-panel.js",
  "./js/ui/deliveries.js",
  "./js/ui/drag.js",
  "./js/ui/job-fields.js",
  "./js/ui/job-folds.js",
  "./js/ui/job-menu.js",
  "./js/ui/menu.js",
  "./js/ui/merge-sheet.js",
  "./js/ui/pie.js",
  "./js/ui/plan-editors.js",
  "./js/ui/plan-tree.js",
  "./js/ui/scratch-cutlist.js",
  "./js/ui/scratch-files.js",
  "./js/ui/scratch-lumber.js",
  "./js/ui/scratch-parts.js",
  "./js/ui/scratch-spacing.js",
  "./js/ui/sheet.js",
  "./js/ui/shell.js",
  "./js/ui/stock-entry-sheet.js",
  "./js/ui/stock-sheets.js",
  "./js/ui/template-sheets.js",
  "./js/ui/time-sheets.js",
  "./js/ui/toast.js",
  "./js/ui/todo-list.js",
  "./js/ui/unsaved.js",
  "./js/version.js",
  "./manifest.webmanifest",
  "./vendor/firebase/firebase-app.js",
  "./vendor/firebase/firebase-auth.js",
  "./vendor/firebase/firebase-firestore.js",
  "./vendor/firebase/firebase-storage.js"
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('syzygy-hub-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only handle our own files. Firebase talks to Google directly and keeps its own offline cache.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Network first for the page, so a new release shows up; fall back to the cached shell offline.
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        const c = await caches.open(CACHE);
        c.put('./', res.clone());
        return res;
      } catch {
        return (await caches.match('./', { ignoreSearch: true })) || (await caches.match('./index.html', { ignoreSearch: true })) || Response.error();
      }
    })());
    return;
  }

  // Everything else: serve from cache at once, refresh it in the background.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});
