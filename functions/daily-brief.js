// The Daily Brief: reads the hub's Firestore, builds the report (lib/brief.js, the same rules as the hub's
// screens) and sends it from Keith's Gmail to himself. ChatGPT reads it there at 4:30.
//
// functions/lib is a copy of files in app/js/lib, made by `npm run release`. Never edit it there.
//
// private/brief holds: refreshToken (may only send mail), email, connectedAt, lastSent + lastKind,
// lastMorning and beforeThat (when the last two morning reports went, for "completed since"),
// lastError + lastErrorAt.
//
// Nothing here loads Firebase: index.js passes in what's needed, and tests/daily-brief.test.js fakes it.

// The shared rules work in local time. Keith's day is Eastern, wherever this runs.
const ZONE = 'America/New_York';
const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const lines76 = (s) => s.replace(/.{76}/g, '$&\r\n');
/** Non-English characters in a heading (the dashes in the subject) go as encoded words of at most 75 characters. */
function header(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words = []; let cur = '';
  for (const ch of text) { if (Buffer.byteLength(cur + ch) > 45) { words.push(cur); cur = ''; } cur += ch; }
  return [...words, cur].map((w) => `=?UTF-8?B?${b64(w)}?=`).join('\r\n ');
}
/** An email with the report as plain text and as HTML. */
function mime({ to, subject, text, html }) {
  const edge = 'syzygy-hub-daily-brief';
  const body = (type, s) => `--${edge}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines76(b64(s))}\r\n`;
  return `From: Syzygy Hub <${to}>\r\nTo: ${to}\r\nSubject: ${header(subject)}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${edge}"\r\n\r\n${body('text/plain', text)}${body('text/html', html)}--${edge}--\r\n`;
}

function dailyBrief({ db, doc, token, owner, fail, now = () => new Date(), http = (...a) => fetch(...a) }) {
  const state = async () => { const s = await doc().get(); return (s.exists && s.data()) || {}; };
  const save = (data) => doc().set(data, { merge: true });

  /** Every list the report uses. One that can't be read is null, and the report says so. */
  async function read(names) {
    const raw = {};
    await Promise.all(names.map(async (k) => {
      try { raw[k] = (await db().collection(k).get()).docs.map((d) => ({ ...d.data(), id: d.id })); } catch (err) { console.error('brief: could not read', k, err?.message); raw[k] = null; }
    }));
    if (names.every((k) => !raw[k])) throw fail('unavailable', 'The hub\'s data could not be read just now. Try again in a minute.');
    return raw;
  }

  async function deliver(refreshToken, message) {
    const t = await token({ refresh_token: refreshToken, grant_type: 'refresh_token' });
    const res = await http(SEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: Buffer.from(message).toString('base64url') }),
    });
    if (res.ok) return;
    const said = (await res.json().catch(() => null))?.error;
    if (/has not been used|is disabled/i.test(said?.message || '')) throw fail('failed-precondition', 'The Gmail API is not turned on yet. See docs/DAILY-BRIEF-SETUP.md, step 1.');
    if (res.status === 401 || /insufficient/i.test(said?.message || '')) throw fail('failed-precondition', 'Google needs you to connect again (Settings > Daily Brief email).');
    throw fail('internal', `Gmail didn't take the email: ${said?.message || res.status}`);
  }

  /** Build the report and send it. kind: 'scheduled' (the morning one) or 'manual'. */
  async function send(kind) {
    process.env.TZ = ZONE;
    const s = await state();
    try {
      if (!s.refreshToken) throw fail('failed-precondition', 'The Daily Brief email isn\'t connected yet. Settings > Daily Brief email > Connect.');
      const { buildBrief, briefText, briefHtml, BRIEF_COLLECTIONS } = await import('./lib/brief.js');
      const { localDate } = await import('./lib/time.js');
      const at = now();
      const goneToday = !!s.lastMorning && localDate(new Date(s.lastMorning)) === localDate(at);
      // Cloud Scheduler can knock twice. The morning's report goes once.
      if (kind === 'scheduled' && goneToday) return { sentAt: s.lastMorning, skipped: true };
      // Completed since the previous morning's report. One sent by hand later the same day covers what
      // this morning's did and everything since, because it replaces it.
      const since = goneToday ? s.beforeThat : s.lastMorning;
      const b = buildBrief(await read(BRIEF_COLLECTIONS), { now: at, since: since ? new Date(since) : null, kind });
      const to = owner();
      await deliver(s.refreshToken, mime({ to, subject: b.subject, text: briefText(b), html: briefHtml(b) }));
      const sentAt = at.toISOString();
      await save({ lastSent: sentAt, lastKind: kind, lastError: null, lastErrorAt: null, ...(kind === 'scheduled' ? { lastMorning: sentAt, beforeThat: s.lastMorning || null } : {}) });
      return { sentAt, to, subject: b.subject, missing: b.missing };
    } catch (err) {
      await save({ lastError: err?.message || 'Unknown problem', lastErrorAt: now().toISOString() }).catch(() => {});
      throw err;
    }
  }

  return {
    send,
    /** The 4:00 run. Throwing makes Cloud Scheduler try again, which is no use when Keith has to do something first. */
    async morning() {
      try { await send('scheduled'); } catch (err) {
        console.error('Daily Brief not sent:', err?.message);
        if (err?.code !== 'failed-precondition') throw err;
      }
    },
    async status() {
      const s = await state();
      return { connected: !!s.refreshToken, email: owner(), lastSent: s.lastSent || null, lastKind: s.lastKind || null, lastMorning: s.lastMorning || null, lastError: s.lastError || null, lastErrorAt: s.lastErrorAt || null };
    },
    async connect(code) {
      const t = await token({ code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
      if (!String(t.scope || '').split(' ').includes(SEND_SCOPE)) throw fail('failed-precondition', 'Google didn\'t give permission to send email. Connect again and leave "Send email on your behalf" ticked.');
      let email = '';
      if (t.id_token) { try { email = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString()).email || ''; } catch { /* not given */ } }
      if (email && email.toLowerCase() !== owner().toLowerCase()) throw fail('failed-precondition', `That was ${email}. Connect with ${owner()}, the account you sign in to the hub with.`);
      const refreshToken = t.refresh_token || (await state()).refreshToken;
      if (!refreshToken) throw fail('failed-precondition', 'Google did not give a lasting permission. Remove the hub at myaccount.google.com/permissions and connect again.');
      await save({ refreshToken, connectedAt: now().toISOString(), lastError: null, lastErrorAt: null });
      return this.status();
    },
    /** Forget the permission. Returns it, so it can be taken back at Google too. */
    async disconnect() {
      const { refreshToken } = await state();
      await save({ refreshToken: null, lastError: null, lastErrorAt: null });
      return refreshToken || null;
    },
  };
}

module.exports = { dailyBrief, mime };
