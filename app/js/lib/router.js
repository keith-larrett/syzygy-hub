// Hash router: works from any subfolder with no server rewrites (Bluehost static hosting).
// Routes look like #/jobs, #/jobs/abc123, #/clients/xyz.
const routes = [];
let notFound = null;
let current = null;

export function route(pattern, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ re, keys, handler, pattern });
}

export function fallback(handler) { notFound = handler; }

export function navigate(path, { replace = false } = {}) {
  const hash = '#' + path;
  if (replace) { guard = null; history.replaceState(null, '', hash); } else if (location.hash !== hash) { location.hash = hash; return; }
  resolve();
}

export function currentPath() {
  return (location.hash.replace(/^#/, '').split('?')[0]) || '/today';
}

/** Query string after the hash route, e.g. #/jobs/new?client=abc -> { client: 'abc' } */
export function currentQuery() {
  const q = location.hash.split('?')[1] || '';
  return Object.fromEntries(new URLSearchParams(q));
}

export function currentRoute() { return current; }

export function resolve() {
  shownHash = location.hash;
  const path = currentPath();
  for (const r of routes) {
    const m = path.match(r.re);
    if (m) {
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      current = { path, pattern: r.pattern, params };
      r.handler(params, currentQuery());
      return;
    }
  }
  current = { path, pattern: null, params: {} };
  notFound?.(path);
}

// A screen with unsaved changes can ask before it's left: { blocks(), ask(go) }. The screen sets the
// guard each time it draws; moving on clears it.
let guard = null;
let shownHash = '';
export function setLeaveGuard(g) { guard = g; }

function onHashChange() {
  if (location.hash === shownHash) return;
  if (guard?.blocks()) {
    // The address has already changed: put it back, and ask.
    const want = location.hash;
    history.replaceState(null, '', shownHash);
    guard.ask(() => { guard = null; location.hash = want; });
    return;
  }
  guard = null;
  resolve();
}

export function startRouter() {
  window.addEventListener('hashchange', onHashChange);
  // Closing or reloading the tab: the browser shows its own question.
  window.addEventListener('beforeunload', (e) => { if (guard?.blocks()) { e.preventDefault(); e.returnValue = ''; } });
  resolve();
}
