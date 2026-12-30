// Syzygy Hub Cloud Functions: Google Calendar access for the hub (Phase 4).
//
// Google only gives a browser one-hour access tokens. So the hub signs in to Google once (Settings >
// Google Calendar > Connect), this server swaps that one-time code for a long-lived refresh token,
// keeps it in Firestore (private/google, never sent to the browser), and hands the app a fresh
// one-hour token whenever it asks. Only the owner's Google account can call these.
//
// Also: the Daily Brief email (daily-brief.js), sent at 4:00 every morning and on request, and
// claudeAsk, the server half of the Ask Claude panel (keeps the Anthropic API key here).
//
// Deploy (from the repo folder):  firebase deploy --only functions
// The first deploy asks for OWNER_EMAIL and GOOGLE_CLIENT_ID; the secrets are set once with
//   firebase functions:secrets:set GOOGLE_CLIENT_SECRET
//   firebase functions:secrets:set ANTHROPIC_API_KEY
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');

// firebase-admin is loaded on first use, not at load time: the deploy tool loads this file to see
// what to deploy and gives up after 10 seconds, and loading Firestore can take longer than that on
// Windows.
let admin;
function fs() {
  if (!admin) {
    const { initializeApp } = require('firebase-admin/app');
    const firestore = require('firebase-admin/firestore');
    initializeApp();
    admin = { db: firestore.getFirestore(), FieldValue: firestore.FieldValue };
  }
  return admin;
}

const OWNER_EMAIL = defineString('OWNER_EMAIL', { description: 'The Google address you sign in to the hub with' });
const GOOGLE_CLIENT_ID = defineString('GOOGLE_CLIENT_ID', { description: 'OAuth client ID: Google Cloud console > Google Auth Platform > Clients > Web client (auto created by Google Service)' });
const GOOGLE_CLIENT_SECRET = defineSecret('GOOGLE_CLIENT_SECRET');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ref = () => fs().db.doc('private/google');
const briefRef = () => fs().db.doc('private/brief');
const opts = { secrets: [GOOGLE_CLIENT_SECRET], cors: true, region: 'us-central1', maxInstances: 2 };

function owner(req) {
  const t = req.auth?.token;
  if (!t || !t.email_verified || String(t.email).toLowerCase() !== OWNER_EMAIL.value().toLowerCase()) {
    throw new HttpsError('permission-denied', 'Only the hub owner can use Google Calendar.');
  }
}

async function tokenRequest(params, { doc = ref, where = 'Google Calendar' } = {}) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID.value(), client_secret: GOOGLE_CLIENT_SECRET.value(), ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (body.error === 'invalid_grant' && params.grant_type === 'refresh_token') {
      await doc().update({ refreshToken: fs().FieldValue.delete() }).catch(() => {});
      throw new HttpsError('failed-precondition', `Google needs you to connect again (Settings > ${where}).`);
    }
    if (body.error === 'invalid_grant') throw new HttpsError('failed-precondition', 'That Google sign-in ran out. Press Connect again.');
    throw new HttpsError('internal', `Google said: ${body.error_description || body.error || res.status}`);
  }
  return body;
}

const revoke = (token) => fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});

/** Is Google connected? Also tells the app which OAuth client to sign in with. */
exports.googleStatus = onCall(opts, async (req) => {
  owner(req);
  const snap = await ref().get();
  return { connected: snap.exists && !!snap.get('refreshToken'), email: snap.exists ? snap.get('email') || null : null, clientId: GOOGLE_CLIENT_ID.value() };
});

/** Swap the one-time code from Google sign-in for tokens; keep the refresh token here. */
exports.googleConnect = onCall(opts, async (req) => {
  owner(req);
  const code = req.data?.code;
  if (!code) throw new HttpsError('invalid-argument', 'No code from Google.');
  const t = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
  const prev = await ref().get();
  const refreshToken = t.refresh_token || (prev.exists ? prev.get('refreshToken') : null);
  if (!refreshToken) throw new HttpsError('failed-precondition', 'Google did not give a refresh token. Remove the hub at myaccount.google.com/permissions and connect again.');
  let email = null;
  if (t.id_token) { try { email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString()).email || null; } catch { /* ignore */ } }
  await ref().set({ refreshToken, scope: t.scope || '', email: email || req.auth.token.email, connectedAt: fs().FieldValue.serverTimestamp() });
  return { accessToken: t.access_token, expiresIn: t.expires_in, email: email || req.auth.token.email };
});

/** A fresh one-hour access token for the Calendar API. */
exports.googleToken = onCall(opts, async (req) => {
  owner(req);
  const snap = await ref().get();
  const refreshToken = snap.exists ? snap.get('refreshToken') : null;
  if (!refreshToken) throw new HttpsError('failed-precondition', 'Google Calendar is not connected. Settings > Google Calendar > Connect.');
  const t = await tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' });
  return { accessToken: t.access_token, expiresIn: t.expires_in };
});

/** Disconnect: revoke at Google and forget the token. */
exports.googleDisconnect = onCall(opts, async (req) => {
  owner(req);
  const snap = await ref().get();
  const refreshToken = snap.exists ? snap.get('refreshToken') : null;
  // Google revokes everything the hub may do at once, the Daily Brief's permission to send too. So while
  // that is connected, forgetting the calendar's token has to do.
  const mail = await briefRef().get();
  if (refreshToken && !(mail.exists && mail.get('refreshToken'))) await revoke(refreshToken);
  await ref().delete();
  return { ok: true };
});

// ---------- Ask Claude ----------
// The browser runs the conversation and Claude's read-only tools against the hub's own data; this
// function only forwards each turn to the Anthropic API with the key, which never leaves the server.
// Model, effort and limits are fixed here so the browser can't change what it costs.
// See docs/ASK-CLAUDE-SETUP.md.
exports.claudeAsk = require('./claude').claudeAsk(onCall, HttpsError, owner, fs);

// ---------- Daily Brief ----------
// The morning email (docs/DAILY-BRIEF-SETUP.md). It has its own Google permission, which can only send
// mail, kept in private/brief. The calendar's connection is separate: one can be off while the other is on.
const brief = require('./daily-brief').dailyBrief({
  db: () => fs().db,
  doc: briefRef,
  token: (params) => tokenRequest(params, { doc: briefRef, where: 'Daily Brief email' }),
  owner: () => OWNER_EMAIL.value(),
  fail: (code, message) => new HttpsError(code, message),
});
const briefOpts = { ...opts, timeoutSeconds: 120, memory: '512MiB' };

// 4:00 Eastern every day of the week. Cloud Scheduler follows daylight saving time with the time zone.
// A failed try is repeated a few times, so a hiccup at Google still leaves it there before 4:30.
exports.briefMorning = onSchedule({
  schedule: '0 4 * * *', timeZone: 'America/New_York', region: 'us-central1', secrets: [GOOGLE_CLIENT_SECRET],
  timeoutSeconds: 120, memory: '512MiB', maxInstances: 1, retryCount: 4, minBackoffSeconds: 60, maxBackoffSeconds: 300,
}, () => brief.morning());

/** "Send Daily Brief Now". */
exports.briefSend = onCall(briefOpts, async (req) => { owner(req); return brief.send('manual'); });

/** Is the email set up, and when did it last go? */
exports.briefStatus = onCall(opts, async (req) => { owner(req); return { ...(await brief.status()), clientId: GOOGLE_CLIENT_ID.value() }; });

/** Swap the one-time code from Google sign-in for a token that can only send mail. */
exports.briefConnect = onCall(opts, async (req) => {
  owner(req);
  if (!req.data?.code) throw new HttpsError('invalid-argument', 'No code from Google.');
  return brief.connect(req.data.code);
});

/** Turn the email off. The permission goes too, unless the calendar needs it (see googleDisconnect). */
exports.briefDisconnect = onCall(opts, async (req) => {
  owner(req);
  const token = await brief.disconnect();
  const cal = await ref().get();
  if (token && !(cal.exists && cal.get('refreshToken'))) await revoke(token);
  return { ok: true };
});
