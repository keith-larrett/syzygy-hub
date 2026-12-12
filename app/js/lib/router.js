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
  if (replace) history.replaceState(null, '', hash);
  else if (location.hash !== hash) { location.hash = hash; return; }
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

export function startRouter() {
  window.addEventListener('hashchange', resolve);
  resolve();
}
