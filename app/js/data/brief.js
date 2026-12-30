// The Daily Brief email: connect, send now, status. The report itself is made and sent on the server
// (functions/daily-brief.js), so the button sends exactly what the 4:00 one does.
import * as store from './store.js';
import { callFn, askGoogle } from './gcal.js';

const SCOPES = 'openid email https://www.googleapis.com/auth/gmail.send';
const call = (name, data) => callFn(name, data, { where: 'Daily Brief email' });

const state = { status: null, error: null, notDeployed: false, busy: false };
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function set(patch) { Object.assign(state, patch); listeners.forEach((f) => f()); }
export const getState = () => state;

export async function check() {
  try { set({ status: await call('briefStatus'), error: null, notDeployed: false }); } catch (e) { set({ error: e.message, notDeployed: e.code === 'not-deployed' }); }
}
async function busy(work) {
  if (state.busy) return null;
  set({ busy: true });
  try { return await work(); } finally { set({ busy: false }); }
}

export const connect = () => busy(async () => {
  // Straight to Google's window when we can: browsers block one that opens long after the click.
  const st = state.status || await call('briefStatus');
  const now = await call('briefConnect', { code: await askGoogle(st.clientId, SCOPES) });
  set({ status: { ...now, clientId: st.clientId }, error: null });
});
export const disconnect = () => busy(async () => { await call('briefDisconnect'); await check(); });

/** Changes made a moment ago must reach the server first: the report is made from what's there. */
async function saved() {
  for (let i = 0; i < 40 && store.syncState().kind === 'syncing'; i++) await new Promise((r) => { setTimeout(r, 250); });
  const { kind } = store.syncState();
  if (kind === 'offline') throw new Error('You\'re offline. The Daily Brief needs a connection.');
  if (kind !== 'synced') throw new Error('Your last changes haven\'t been saved to the server yet, so the brief would miss them. Try again in a minute.');
}
export const sendNow = () => busy(async () => {
  if (store.backendKind() !== 'firestore') throw new Error('The Daily Brief is sent by the real hub, not demo mode.');
  await saved();
  try { return await call('briefSend'); } finally { check(); }
});
