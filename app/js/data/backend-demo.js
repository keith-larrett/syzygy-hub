// Demo backend: keeps data in this browser's localStorage. Used before Firebase is configured,
// or with ?demo in the address, so the app can be tried and tested without an account.
import { demoSeed } from './seed-demo.js';

const KEY = 'syzygy-hub-demo-v10';

export function createDemoBackend() {
  let data = load();
  const subs = new Map(); // coll -> Set(cb)
  const files = new Map(); // path -> object URL

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    const seeded = demoSeed();
    localStorage.setItem(KEY, JSON.stringify(seeded));
    return seeded;
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
  function emit(coll) {
    const docs = Object.entries(data[coll] || {}).map(([id, d]) => ({ id, ...structuredClone(d) }));
    for (const cb of subs.get(coll) || []) cb(docs, { fromCache: false, pending: false });
  }

  return {
    kind: 'demo',
    onUser(cb) { queueMicrotask(() => cb({ uid: 'demo', email: 'demo', name: 'Demo' })); return () => {}; },
    async signIn() {},
    async signOut() {},
    subscribe(coll, cb) {
      if (!subs.has(coll)) subs.set(coll, new Set());
      subs.get(coll).add(cb);
      queueMicrotask(() => emit(coll));
      return () => subs.get(coll).delete(cb);
    },
    async commit(ops) {
      const touched = new Set();
      for (const op of ops) {
        data[op.coll] ||= {};
        if (op.type === 'delete') delete data[op.coll][op.id];
        else if (op.type === 'merge') data[op.coll][op.id] = deepMerge(data[op.coll][op.id] || {}, structuredClone(op.data));
        else data[op.coll][op.id] = structuredClone(op.data);
        touched.add(op.coll);
      }
      save();
      touched.forEach(emit);
    },
    // Files live only for this browser session in demo mode.
    files: {
      async put(path, blob) { files.set(path, URL.createObjectURL(blob)); },
      async url(path) { if (!files.has(path)) throw Object.assign(new Error('File not found'), { code: 'storage/object-not-found' }); return files.get(path); },
      async remove(path) { files.delete(path); },
    },
    reset() { localStorage.removeItem(KEY); data = load(); Object.keys(data).forEach(emit); },
  };
}

// Same semantics as Firestore set(..., {merge: true}): objects merge, arrays and scalars replace.
function deepMerge(target, src) {
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
      target[k] = deepMerge(target[k], v);
    } else target[k] = v;
  }
  return target;
}
