// ScratchPad: FixtureSpacingCalculator, CutListTracker and LumberTracker, each on its own tab with its
// saved files. Opening one shows the app itself (ui/scratch-*.js) under a shared heading: its name, the
// client and job it's for, and one Save button, as on the job page.
//
// What's typed is kept in a session (S) until Save, and on this device too, so that closing the app or
// a flat battery loses nothing: it's there when the file is opened again.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import { navigate, currentPath } from '../lib/router.js';
import { APPS, appOf, blankData, readData, defaultName, freeName, writtenFor, summary } from '../lib/scratch.js';
import { fileRow, fileMenu, filePath, placeFields, placeOf, importButton, newestFirst } from '../ui/scratch-files.js';
import { guardUnsaved } from '../ui/unsaved.js';
import { confirmSheet } from '../ui/sheet.js';
import { menuFrom } from '../ui/menu.js';
import { toast } from '../ui/toast.js';
import { lumberApp } from '../ui/scratch-lumber.js';
import { cutlistApp } from '../ui/scratch-cutlist.js';
import { spacingApp } from '../ui/scratch-spacing.js';

const SCREENS = { lumber: lumberApp, cutlist: cutlistApp, spacing: spacingApp };
const LAST = 'hub-scratchpad';
let find = '';

function tabs(cur) {
  const el = h('div.tabs.report-tabs', { role: 'tablist', 'aria-label': 'ScratchPad' }, APPS.map((a) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(a.id === cur), onclick: () => navigate(`/scratchpad/${a.id}`) }, a.label)));
  // On a phone the three names don't fit side by side: bring the open one into view.
  queueMicrotask(() => { const on = el.querySelector('[aria-selected="true"]'); if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 16; });
  return el;
}

// ---------- A tab: its saved files ----------
export function renderScratchpad(root, { app }) {
  const a = appOf(app) || appOf(localStorage.getItem(LAST)) || APPS[0];
  localStorage.setItem(LAST, a.id);
  const files = store.scratchFiles().filter((f) => f.app === a.id).sort(newestFirst);
  const host = h('div.scratch-groups');

  function draw() {
    const q = find.trim().toLowerCase();
    const shown = files.filter((f) => {
      const { job, client } = placeOf(f);
      return !q || [f.name, job?.name, client?.name, writtenFor(a.id, readData(a.id, f.data))].some((v) => v?.toLowerCase().includes(q));
    });
    // By job, the one worked on last first. Files without one go at the end.
    const groups = new Map();
    for (const f of shown) { const { job } = placeOf(f); const k = job?.id || ''; if (!groups.has(k)) groups.set(k, { job, files: [] }); groups.get(k).files.push(f); }
    const list = [...groups.values()].sort((x, y) => !x.job - !y.job);
    clear(host).append(...list.map((g) => h('section.card.pad',
      g.job ? h('div.scratch-job', h('p.eyebrow', store.client(g.job.clientId)?.name || 'No client'), h('a.section-title', { href: `#/jobs/${g.job.id}` }, g.job.name))
        : h('h2.section-title', 'Not on a job yet'),
      g.files.map((f) => fileRow(f, { place: !g.job })))));
    if (files.length && !shown.length) host.append(h('p.muted', `No ${a.one} matches "${find.trim()}".`));
  }

  root.append(tabs(a.id),
    h('div.page-head', h('div.grow', h('h1', a.label)),
      importButton(),
      h('a.btn.primary', { href: `#/scratchpad/${a.id}/new` }, icon('plus', { size: 18 }), `New ${a.one}`)),
    files.length > 5 || find ? h('label.search.scratch-find', icon('search', { size: 18 }), h('input', { type: 'search', value: find, placeholder: 'Find by name, client or job', 'aria-label': 'Find by name, client or job', oninput: (e) => { find = e.target.value; draw(); } })) : '',
    files.length ? host : h('div.card.empty', h('h2', 'Nothing saved yet'), h('p', `Start a new ${a.one}, or import the .json files you saved from the old app.`)));
  draw();
}

// ---------- Unsaved work, kept on this device ----------
const draftsKey = () => `scratch-drafts-${store.backendKind()}`;
function drafts() { try { return JSON.parse(localStorage.getItem(draftsKey())) || {}; } catch { return {}; } }
function keepDraft(key, s) {
  const all = drafts();
  if (!s && !(key in all)) return;
  if (s) all[key] = { name: s.name, at: s.at, data: s.data, over: s.over }; else delete all[key];
  try { localStorage.setItem(draftsKey(), JSON.stringify(all)); } catch { /* full or blocked: Save still works */ }
}

// ---------- One file ----------
let S = null;
const snapshot = (s) => JSON.stringify([s.name.trim(), s.at.clientId || null, s.at.jobId || null, s.data]);
const isDirty = () => !!S && snapshot(S) !== S.base;
/** The name follows the wood species (or the layout's parts) until it's given one of its own. */
const followsName = (s) => !s.name.trim() || s.name === defaultName(s.app, s.data);

function newSession(app, key, doc, start, ui = {}) {
  const data = doc ? readData(app, doc.data) : blankData(app);
  const at = doc ? { jobId: store.job(doc.jobId) ? doc.jobId : null, clientId: placeOf(doc).client?.id || null }
    : { jobId: start.jobId || null, clientId: store.job(start.jobId)?.clientId || start.clientId || null };
  const s = { app, key, data, at, name: doc ? doc.name : defaultName(app, data), over: doc?.updatedAt || null, ui };
  s.auto = followsName(s);
  s.base = snapshot(s);
  return s;
}

export function renderScratchFile(root, { app, id = null, jobId = null, clientId = null }) {
  const a = appOf(app);
  const doc = id ? store.scratchFile(id) : null;
  const key = id || `new:${app}`;
  const gone = () => root.append(tabs(app), h('div.card.empty', h('h2', 'File not found'), h('p', 'It may have been deleted.'), h('a.btn', { href: '#/scratchpad' }, 'Back to ScratchPad')));
  if (!a || (doc && doc.app !== app)) { gone(); return; }
  seen(doc);
  if (id && !doc && S?.key === id && S.created === 'seen') {
    // The save that made this file was undone: what was typed is still here, unsaved.
    S.key = `new:${app}`; S.created = null; S.over = null; S.base = null;
    keepDraft(S.key, S);
    setTimeout(() => navigate(`/scratchpad/${app}/new`, { replace: true }), 0);
    return;
  }
  if (id && !doc && !(S?.key === id && S.created)) { if (S?.key === id) S = null; gone(); return; }

  const start = { jobId, clientId };
  if (S?.key !== key) {
    S = newSession(app, key, doc, start);
    const d = drafts()[key];
    if (d) {
      Object.assign(S, { name: d.name, at: d.at, data: readData(app, d.data), over: d.over ?? S.over });
      S.auto = followsName(S);
      S.restored = isDirty();
      if (!S.restored) keepDraft(key, null);
    }
  } else if (!isDirty() && !S.savedOver && !(S.created && !doc)) S = Object.assign(newSession(app, key, doc, start, S.ui), { created: S.created });

  const redraw = () => { clear(root); renderScratchFile(root, { app, id, jobId, clientId }); };
  const title = h('h1', S.name);
  const name = h('input.input', { value: S.name, 'data-k': 'name', oninput: () => { S.name = name.value; S.auto = !name.value.trim(); title.textContent = S.name || defaultName(app, S.data); changed(); },
    onblur: () => { if (!S.name.trim()) { S.auto = true; changed(); } } });
  const saveBtn = h('button.btn.primary.lg.job-save', { type: 'button', onclick: () => save() }, icon('check', { size: 18 }), 'Save');
  const about = h('p.muted.scratch-about');
  const host = h('div.scratch-body');

  /** After anything is edited. */
  function changed() {
    if (S.auto && document.activeElement !== name) { S.name = defaultName(app, S.data); name.value = S.name; title.textContent = S.name; }
    const dirty = isDirty();
    saveBtn.disabled = !dirty;
    about.textContent = summary(app, S.data);
    keepDraft(S.key, dirty ? S : null);
  }

  async function save() {
    document.activeElement?.blur?.();
    if (!isDirty()) return true;
    const bad = host.parentElement?.querySelector('[data-needed][aria-invalid="true"]');
    if (bad) { toast(bad.dataset.needed); bad.focus(); return false; }
    const now = id ? store.scratchFile(id) : null;
    seen(now);
    if (now && !S.savedOver && S.over && now.updatedAt !== S.over && !(await confirmSheet({
      title: 'This file was changed somewhere else', message: 'It was saved on another screen or device after you opened it here. Saving now replaces that version with yours.', confirmLabel: 'Save mine', danger: false,
    }))) return false;
    S.name = S.name.trim() || defaultName(app, S.data);
    const job = store.job(S.at.jobId);
    const place = { jobId: job ? job.id : null, clientId: (job ? job.clientId : S.at.clientId) || null };
    if (!now && S.auto) S.name = freeName(S.name, store.scratchFiles().filter((f) => f.app === app && (f.jobId || null) === place.jobId && (f.clientId || null) === place.clientId).map((f) => f.name));
    const out = { app, name: S.name, ...place, data: structuredClone(S.data) };
    keepDraft(S.key, null);
    S.restored = false;
    if (now) {
      S.savedOver = now.updatedAt;
      store.update('scratchFiles', id, out, `Saved ${S.name}`);
    } else {
      S.key = store.create('scratchFiles', out, `Saved ${S.name}`);
      S.created = 'waiting';
    }
    S.base = snapshot(S);
    saveBtn.disabled = true;
    // Its own address, unless it's being saved on the way to another screen.
    if (!now && !S.leaving) navigate(filePath({ app, id: S.key }), { replace: true });
    else if (now) { name.value = S.name; title.textContent = S.name; }
    return true;
  }

  guardUnsaved({ what: () => S.name || a.one, dirty: () => S?.key === key && isDirty(),
    save: async () => { S.leaving = true; const ok = await save(); if (S) S.leaving = false; if (ok) S = null; return ok; },
    discard: () => { keepDraft(key, null); S = null; } });

  const more = h('button.icon-btn', { type: 'button', 'aria-label': 'More actions', 'aria-haspopup': 'menu', onclick: async (e) => {
    const btn = e.currentTarget;
    // Duplicate and Download work on the saved file, so what's on screen has to be in it.
    const act = (it) => (it.label === 'Delete' ? it : { ...it, onClick: async () => { if (isDirty() && !(await save())) return; const f = { ...store.scratchFile(S.key), app, id: S.key, name: S.name, jobId: S.at.jobId, clientId: S.at.clientId, data: S.data }; fileMenu(f, { open: false }).find((x) => x?.label === it.label).onClick(); } });
    menuFrom(btn, fileMenu(store.scratchFile(id) || { app, id, name: S.name }, { open: false, onDelete: () => { keepDraft(key, null); S = null; navigate(`/scratchpad/${app}`); } }).filter(Boolean).map(act));
  } }, icon('more'));

  const ctx = { get data() { return S.data; }, set data(d) { S.data = d; }, ui: S.ui, changed };
  const view = SCREENS[app](ctx);
  const from = S.at.jobId ? '' : writtenFor(app, S.data);
  root.append(tabs(app),
    h('div.page-head.job-head.scratch-head', h('div.grow', h('p.eyebrow', a.label), title, about), saveBtn, id ? more : ''),
    S.restored ? h('div.card.scratch-note', { role: 'status' }, icon('warn', { size: 20 }), h('span', 'These are changes you hadn\'t saved last time.'),
      h('button.btn', { type: 'button', onclick: () => { keepDraft(key, null); S = null; redraw(); } }, 'Discard them')) : '',
    h('section.card.pad.scratch-info',
      h('div.scratch-place', h('label.field', 'Name', name), placeFields(S.at, changed)),
      from ? h('p.muted.small', { style: { margin: 0 } }, `The imported file says ${from}.`) : null,
      view.info || null),
    host);
  host.append(view.el);
  root.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && currentPath().startsWith(`/scratchpad/${app}/`)) { e.preventDefault(); save(); } };
  changed();
}

/** Once the store has what was saved, that's the version being worked on. */
function seen(doc) {
  if (!doc || S?.key !== doc.id) return;
  if (S.created === 'waiting') { S.created = 'seen'; S.over = doc.updatedAt; }
  if (S.savedOver && doc.updatedAt !== S.savedOver) { S.over = doc.updatedAt; S.savedOver = null; }
}
