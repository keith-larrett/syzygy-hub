// Two-way Google Calendar sync (spec 8). Runs in the browser while the hub is open on any device.
//
// How it fits together:
// - Google hands out calendar access through a sign-in Keith does once (Settings > Google Calendar).
//   The hub's Cloud Functions (functions/index.js) keep the long-lived refresh token on the server and
//   give this page a fresh one-hour access token whenever it asks, so there are no hourly pop-ups.
// - Blocks made in the hub are written to Keith's calendar with an event id derived from the block id,
//   so two devices pushing at once can never make a duplicate.
// - Events on Keith's calendar become blocks (editable, if Settings says so). Events on calendars he
//   only shows (Gwen's) become read-only blocks, drawn lighter and dashed.
// - Each sync: push hub changes, then pull a window of events (5 weeks back, 4 months ahead) and
//   reconcile: new, changed (by etag) and deleted events. Hub edits newer than the last sync win.
// Nothing here creates undo entries: Google's changes arrive as data, like another device's.
import * as store from './store.js';
import { localDate, addDays } from '../lib/time.js';
import { eventIdFor, blockIdFromEventId, blockToEvent, eventToBlock, guessCategory, isHubEvent, isRateLimit } from '../lib/plan.js';

const API = 'https://www.googleapis.com/calendar/v3';
const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const BACK_DAYS = 35;
const AHEAD_DAYS = 120;
const EVERY_MS = 5 * 60 * 1000;

const status = { kind: 'off', message: '', lastSync: null, connected: null, email: null };
const listeners = new Set();
let token = null; // { value, exp }
let running = null;
let again = false;
let timer = null;

export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setStatus(patch) { Object.assign(status, patch); listeners.forEach((f) => f({ ...status })); }
export function getStatus() { return { ...status }; }

const cfg = () => store.settings().google || {};
export const isConfigured = () => !!cfg().calendarId;

// ---------- Cloud Functions ----------
class FnError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
/** Call one of the hub's Cloud Functions. `where`: the part of Settings that says how to set it up. */
export async function callFn(name, data = {}, { where = 'Google Calendar' } = {}) {
  const pid = store.projectId();
  if (!pid) throw new FnError('This needs the hub signed in to Firebase (not demo mode).', 'demo');
  const idt = await store.idToken();
  let res;
  try {
    res = await fetch(`https://us-central1-${pid}.cloudfunctions.net/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idt}` },
      body: JSON.stringify({ data }),
    });
  } catch {
    throw new FnError(navigator.onLine ? 'Could not reach the hub\'s Google helper. Has it been deployed? (Settings > ' + where + ')' : 'You\'re offline', navigator.onLine ? 'not-deployed' : 'offline');
  }
  if (res.status === 404) throw new FnError('The hub\'s Google helper isn\'t deployed yet. See Settings > ' + where + '.', 'not-deployed');
  const body = await res.json().catch(() => ({}));
  if (body.error) throw new FnError(body.error.message || 'Google helper error', String(body.error.status || '').toLowerCase());
  return body.result;
}

/** Is the server side set up, and is a Google account connected? */
let checking = null;
export function checkServer() {
  if (!checking) checking = checkServerOnce().finally(() => { checking = null; });
  return checking;
}
async function checkServerOnce() {
  try {
    const r = await callFn('googleStatus');
    setStatus({ connected: !!r.connected, email: r.email || null, clientId: r.clientId || null, kind: r.connected ? (status.kind === 'off' ? 'idle' : status.kind) : 'disconnected', message: '' });
    return r;
  } catch (e) {
    setStatus({ kind: e.code === 'not-deployed' ? 'needs-setup' : 'error', message: e.message, connected: false });
    return null;
  }
}

async function accessToken(force = false) {
  if (!force && token && token.exp > Date.now() + 60000) return token.value;
  const r = await callFn('googleToken');
  token = { value: r.accessToken, exp: Date.now() + (r.expiresIn || 3600) * 1000 };
  return token.value;
}

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in. Check your connection.'));
    document.head.append(s);
  });
}

/** One-time connect: Google asks Keith to allow calendar access, the server keeps the refresh token. */
export async function connect() {
  const st = await callFn('googleStatus');
  if (!st.clientId) throw new Error('The Google helper has no OAuth client ID. Redeploy it with GOOGLE_CLIENT_ID set.');
  const r = await callFn('googleConnect', { code: await askGoogle(st.clientId, SCOPES) });
  token = { value: r.accessToken, exp: Date.now() + (r.expiresIn || 3600) * 1000 };
  setStatus({ connected: true, email: r.email || null, kind: 'idle', message: '' });
  return r;
}

/** Google's own window asking Keith to allow `scope`. Resolves to a one-time code for the server. */
export async function askGoogle(clientId, scope) {
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initCodeClient({
      client_id: clientId,
      scope,
      include_granted_scopes: false, // each connection holds only what it's for
      ux_mode: 'popup',
      login_hint: store.user()?.email || undefined,
      select_account: false,
      callback: (r) => (r.error ? reject(new Error(r.error_description || r.error)) : resolve(r.code)),
      error_callback: (e) => reject(new Error(e?.message || e?.type || 'Google sign-in was closed')),
    });
    client.requestCode();
  });
}

export async function disconnect() {
  await callFn('googleDisconnect');
  token = null;
  setStatus({ connected: false, kind: 'disconnected', message: '' });
}

// ---------- Calendar API ----------
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
async function api(path, { method = 'GET', query, body } = {}, retried = false, tries = 0) {
  const t = await accessToken();
  const qs = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== ''))}` : '';
  const res = await fetch(`${API}${path}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) { await accessToken(true); return api(path, { method, query, body }, true, tries); }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const busy = isRateLimit(res.status, data);
    if (busy && tries < 3) { await wait(1000 * 2 ** tries + Math.random() * 500); return api(path, { method, query, body }, retried, tries + 1); }
    const err = new Error(busy ? 'Google Calendar is busy. The hub will try again in a few minutes.' : data?.error?.message || `Google Calendar ${res.status}`);
    err.status = res.status;
    err.busy = busy;
    throw err;
  }
  return data;
}
const enc = encodeURIComponent;

export async function listCalendars() {
  const r = await api('/users/me/calendarList', { query: { maxResults: 250 } });
  return (r.items || []).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, primary: !!c.primary, role: c.accessRole, color: c.backgroundColor }));
}

async function listEvents(calendarId, timeMin, timeMax) {
  const out = [];
  let pageToken;
  for (let i = 0; i < 20; i++) {
    const r = await api(`/calendars/${enc(calendarId)}/events`, { query: { timeMin, timeMax, singleEvents: 'true', maxResults: 2500, pageToken } });
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
    if (!pageToken) return out;
  }
  throw new Error('Too many events to sync');
}

// ---------- Sync ----------
const isDirty = (b) => !b.readOnly && (b.deleted || (b.updatedAt || '') > (b.gSyncedAt || ''));
const docIdFor = (cal, evId) => blockIdFromEventId(evId) || `g_${hash(cal)}_${evId}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 300);
function hash(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x.toString(36); }
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function pushOne(b, cal) {
  const body = blockToEvent(b, { timeZone: tz(), tasks: store.tasksInBlock(b.id) });
  if (b.deleted) {
    if (b.gId) {
      try { await api(`/calendars/${enc(b.gCal || cal)}/events/${enc(b.gId)}`, { method: 'DELETE' }); } catch (e) { if (![404, 410].includes(e.status)) throw e; }
    }
    await store.syncWrite([{ type: 'delete', coll: 'blocks', id: b.id }]);
    return;
  }
  let ev;
  try {
    if (b.gId) ev = await api(`/calendars/${enc(b.gCal || cal)}/events/${enc(b.gId)}`, { method: 'PATCH', body });
    else {
      try { ev = await api(`/calendars/${enc(cal)}/events`, { method: 'POST', body: { ...body, id: eventIdFor(b.id) } }); } catch (e) {
        if (e.status !== 409) throw e;
        ev = await api(`/calendars/${enc(cal)}/events/${eventIdFor(b.id)}`, { method: 'PATCH', body: { ...body, status: 'confirmed' } });
      }
    }
  } catch (e) {
    if (e.status === 403 && !e.busy && !isHubEvent(b)) { // an invitation from someone else: Google won't let us change it
      await store.syncWrite([{ type: 'merge', coll: 'blocks', id: b.id, data: { readOnly: true, gSyncedAt: b.updatedAt || new Date().toISOString() } }]);
      return;
    }
    if (e.status === 404 && b.gId) { // deleted in Google meanwhile: Google wins for deletes
      await store.syncWrite([{ type: 'delete', coll: 'blocks', id: b.id }]);
      return;
    }
    throw e;
  }
  await store.syncWrite([{ type: 'merge', coll: 'blocks', id: b.id, data: { gId: ev.id, gCal: b.gCal || cal, gEtag: ev.etag, gSyncedAt: b.updatedAt || new Date().toISOString() } }]);
}

async function pullCalendar(cal, { own, importAsBlocks }) {
  const from = addDays(localDate(), -BACK_DAYS);
  const to = addDays(localDate(), AHEAD_DAYS);
  const timeMin = new Date(`${from}T00:00:00`).toISOString();
  const timeMax = new Date(`${to}T00:00:00`).toISOString();
  const events = (await listEvents(cal, timeMin, timeMax)).filter((e) => e.status !== 'cancelled');
  const seen = new Set();
  const ops = [];
  const now = new Date().toISOString();
  const byGid = new Map(store.allBlocks().filter((b) => b.gCal === cal && b.gId).map((b) => [b.gId, b]));
  for (const ev of events) {
    if (ev.status === 'cancelled' || ['workingLocation', 'birthday'].includes(ev.eventType)) continue;
    seen.add(ev.id);
    const id = docIdFor(cal, ev.id);
    const existing = byGid.get(ev.id) || store.rawBlock(id);
    if (existing && isDirty(existing)) continue; // hub edits since the last sync win; pushed next round
    if (existing && existing.gEtag === ev.etag) {
      // One-off repair: events synced before categories were guessed all came in as the default
      // ("Admin and email"). Give them the guessed category, unless Keith set one himself.
      const p = ev.extendedProperties?.private || {};
      if (existing.catGuess === undefined && !p.cat && !existing.readOnly) {
        const cat = guessCategory(ev.summary);
        ops.push({ type: 'merge', coll: 'blocks', id: existing.id, data: { catGuess: true, ...(cat && existing.cat === (own ? 'admin' : 'pers') ? { cat } : {}) } });
      }
      continue;
    }
    const fromHub = !!blockIdFromEventId(ev.id) || !!ev.extendedProperties?.private?.hubId;
    const readOnly = !own || (!fromHub && !importAsBlocks);
    const fields = eventToBlock(ev, { defaultCat: own ? 'admin' : 'pers' });
    const data = { ...fields, gId: ev.id, gSeries: ev.recurringEventId || null, gCal: cal, gEtag: ev.etag, gSyncedAt: now, updatedAt: now, readOnly, source: fromHub ? 'hub' : 'google', deleted: false };
    if (existing) ops.push({ type: 'merge', coll: 'blocks', id: existing.id, data });
    else ops.push({ type: 'set', coll: 'blocks', id, data: { ...data, createdAt: now, carriedTo: null, seriesId: null } });
  }
  // Gone from Google (deleted there): remove, unless the hub changed it since.
  for (const b of store.allBlocks()) {
    if (b.gCal !== cal || !b.gId || seen.has(b.gId) || isDirty(b)) continue;
    if (!b.date || b.date < from || b.date >= to) continue;
    ops.push({ type: 'delete', coll: 'blocks', id: b.id });
  }
  await store.syncWrite(ops);
  return ops.length;
}

async function syncOnce() {
  const g = cfg();
  const cal = g.calendarId;
  setStatus({ kind: 'syncing', message: '' });
  // 1. Push what changed in the hub.
  // Up to v0.9.8 any refusal locked a block, also "too many requests". The hub's own are never read-only: unlock and send them.
  const locked = store.allBlocks().filter((b) => b.readOnly && !b.deleted && b.source !== 'google' && isHubEvent(b) && (!b.gCal || b.gCal === cal));
  const unlock = { readOnly: false, gSyncedAt: null };
  if (locked.length) await store.syncWrite(locked.map((b) => ({ type: 'merge', coll: 'blocks', id: b.id, data: unlock })));
  const dirty = [...store.allBlocks().filter((b) => !locked.some((x) => x.id === b.id) && isDirty(b) && (!b.gCal || b.gCal === cal) && (b.source !== 'google' || b.gId)), ...locked.map((b) => ({ ...b, ...unlock }))];
  let refused = null;
  for (const b of dirty) {
    // One the hub made that Google refuses stays editable and waits, and doesn't hold up the others.
    try { await pushOne(b, cal); } catch (e) { if (e.status !== 403 || e.busy) throw e; refused = { b, e }; }
  }
  // 2. Pull Keith's calendar, then the ones he only shows.
  await pullCalendar(cal, { own: true, importAsBlocks: g.importAsBlocks !== false });
  for (const other of g.showCalendars || []) if (other && other !== cal) await pullCalendar(other, { own: false });
  // 2b. Once: switch reminders off on events synced before the hub sent "no reminders".
  if (g.remindersOff !== 2) await silenceAll(cal);
  // 3. Calendars he stopped showing: drop their read-only blocks.
  const keep = new Set([cal, ...(g.showCalendars || [])]);
  const stale = store.allBlocks().filter((b) => b.gCal && !keep.has(b.gCal) && b.readOnly);
  if (stale.length) await store.syncWrite(stale.map((b) => ({ type: 'delete', coll: 'blocks', id: b.id })));
  setStatus({ kind: refused ? 'error' : 'idle', lastSync: new Date(), message: refused ? `Google didn't accept "${refused.b.title}": ${refused.e.message}` : '', connected: true });
}

/**
 * Turn off reminders on every event in Keith's hub calendar in the sync window. A repeating event is
 * changed once, on its series, so every repeat goes quiet. Events Google won't let us change
 * (invitations from others) are skipped.
 */
async function silenceAll(cal) {
  const quiet = { reminders: { useDefault: false, overrides: [] } };
  const done = new Set();
  const ops = [];
  for (const b of store.allBlocks()) {
    if (b.gCal !== cal || !b.gId) continue;
    const series = b.gSeries || (b.source === 'google' && (b.gId || '').includes('_') ? b.gId.split('_')[0] : null);
    const id = series || b.gId;
    if (done.has(id)) continue;
    done.add(id);
    try {
      const ev = await api(`/calendars/${enc(cal)}/events/${enc(id)}`, { method: 'PATCH', body: quiet });
      if (!series && ev?.etag) ops.push({ type: 'merge', coll: 'blocks', id: b.id, data: { gEtag: ev.etag } });
    } catch (e) {
      if (e.busy || ![403, 404, 410].includes(e.status)) throw e;
    }
  }
  ops.push({ type: 'merge', coll: 'settings', id: 'main', data: { google: { ...cfg(), remindersOff: 2 } } });
  await store.syncWrite(ops);
}

/**
 * Move an event from a calendar Keith only shows (e.g. an old Todoist calendar) into his hub calendar,
 * in Google itself. A repeating event moves with all its repeats. Afterwards it syncs in as ordinary,
 * editable hub blocks. Returns { series } (true when it was a repeating event).
 */
export async function moveToMyCalendar(b) {
  const cal = cfg().calendarId;
  if (!cal || !b.gCal || !b.gId || b.gCal === cal) throw new Error('This event is already in your calendar.');
  const series = b.gSeries || (b.gId.includes('_') ? b.gId.split('_')[0] : null);
  const id = series || b.gId;
  try {
    await api(`/calendars/${enc(b.gCal)}/events/${enc(id)}/move`, { method: 'POST', query: { destination: cal } });
  } catch (e) {
    if (!e.busy && (e.status === 403 || e.status === 400)) throw new Error('Google won\'t let the hub move this one (it isn\'t your event). You can copy it instead.');
    throw e;
  }
  // The moved instances drop out of the shown calendar on this sync and come in as editable blocks.
  const drop = store.allBlocks().filter((x) => x.gCal === b.gCal && (x.gId === b.gId || (series && (x.gSeries === series || (x.gId || '').startsWith(`${series}_`)))));
  if (drop.length) await store.syncWrite(drop.map((x) => ({ type: 'delete', coll: 'blocks', id: x.id })));
  await syncNow();
  return { series: !!series };
}

/** Sync now (or as soon as the running sync finishes). Safe to call often. */
export function syncNow() {
  if (store.backendKind() !== 'firestore' || !isConfigured() || !navigator.onLine) return Promise.resolve();
  if (status.connected === false) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    try { await syncOnce(); } catch (e) {
      console.error('Google Calendar sync', e);
      const setup = e.code === 'not-deployed';
      const reconnect = e.code === 'failed-precondition' || e.status === 401;
      setStatus({ kind: setup ? 'needs-setup' : 'error', message: reconnect ? 'Google needs you to connect again (Settings > Google Calendar).' : e.message, connected: reconnect ? false : status.connected });
    } finally {
      running = null;
      if (again) { again = false; setTimeout(syncNow, 500); }
    }
  })();
  return running;
}

let soon = null;
function syncSoon() { clearTimeout(soon); soon = setTimeout(syncNow, 2500); }

/** Start background syncing: on load, every 5 minutes, on focus, when back online, and soon after hub edits. */
export function startAutoSync() {
  if (timer || store.backendKind() !== 'firestore') return;
  let lastDirty = '';
  store.onChange(() => {
    if (!isConfigured() || !store.isLoaded()) return;
    const key = store.allBlocks().filter(isDirty).map((b) => `${b.id}${b.updatedAt}`).join('|');
    if (key && key !== lastDirty) { lastDirty = key; syncSoon(); }
  });
  const kick = () => { if (isConfigured()) syncNow(); };
  timer = setInterval(kick, EVERY_MS);
  window.addEventListener('focus', () => { if (!status.lastSync || Date.now() - status.lastSync > 60000) kick(); });
  window.addEventListener('online', kick);
  const first = () => { if (store.isLoaded()) { off(); if (isConfigured()) checkServer().then((r) => { if (r?.connected) kick(); }); } };
  const off = store.onChange(first);
  first();
}
