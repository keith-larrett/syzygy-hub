import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { libFiles } from '../scripts/functions-lib.mjs';

const { dailyBrief, mime } = createRequire(import.meta.url)('../functions/daily-brief.js');
const root = fileURLToPath(new URL('..', import.meta.url));

function server({ state = { refreshToken: 'r' }, at = '2026-12-30T09:00:00Z', broken = [], docs = {}, reply = { ok: true }, scope = 'openid https://www.googleapis.com/auth/gmail.send' } = {}) {
  const s = { state: { ...state }, sent: [], at, reply };
  const brief = dailyBrief({
    db: () => ({ collection: (k) => ({ get: async () => { if (broken.includes(k)) throw new Error('down'); return { docs: (docs[k] || []).map(({ id, ...d }) => ({ id, data: () => d })) }; } }) }),
    doc: () => ({ get: async () => ({ exists: true, data: () => ({ ...s.state }) }), set: async (d) => { Object.assign(s.state, d); } }),
    token: async () => ({ access_token: 'a', refresh_token: 'new', scope }),
    owner: () => 'me@example.com', now: () => new Date(s.at),
    fail: (code, message) => Object.assign(new Error(message), { code }),
    http: async (url, o) => { if (s.reply.ok) s.sent.push(Buffer.from(JSON.parse(o.body).raw, 'base64url').toString()); return s.reply; },
  });
  return { s, brief };
}
const textOf = (raw) => Buffer.from(raw.split('text/plain')[1].split('\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString();

test('functions/lib is the same as app/js/lib (npm run release copies it)', () => {
  const files = libFiles(root);
  assert.deepEqual(readdirSync(`${root}functions/lib`).filter((f) => f.endsWith('.js')).sort(), [...files.keys()].sort());
  for (const [f, text] of files) assert.equal(readFileSync(`${root}functions/lib/${f}`, 'utf8'), text, f);
});

test('the email: subject, both forms, and only to the owner', () => {
  const m = mime({ to: 'me@example.com', subject: 'Syzygy Hub — Daily Brief — 2026-12-30', text: 'Größe', html: '<p>x</p>' });
  const subject = m.match(/Subject: ([\s\S]*?)\r\nMIME/)[1].split('\r\n ').map((w) => Buffer.from(w.match(/^=\?UTF-8\?B\?(.*)\?=$/)[1], 'base64').toString()).join('');
  assert.equal(subject, 'Syzygy Hub — Daily Brief — 2026-12-30');
  assert.match(m, /^From: Syzygy Hub <me@example\.com>\r\nTo: me@example\.com\r\n/);
  assert.equal(textOf(m), 'Größe');
  assert.ok(m.split('\r\n').every((l) => l.length <= 100));
});

test('the morning one goes once, even when the scheduler knocks twice', async () => {
  const { s, brief } = server();
  await brief.morning(); await brief.morning();
  assert.equal(s.sent.length, 1);
  assert.match(textOf(s.sent[0]), /Report type: Scheduled morning report/);
  s.at = '2026-12-31T09:00:00Z';
  await brief.morning();
  assert.equal(s.sent.length, 2);
  assert.equal(s.state.beforeThat, '2026-12-30T09:00:00.000Z');
});

test('completed tasks: since the last morning one; by hand, what this morning covered and since', async () => {
  const done = (id, doneAt) => ({ id, title: id, done: true, doneAt });
  const { s, brief } = server({ state: { refreshToken: 'r', lastMorning: '2026-12-29T09:00:00.000Z' }, docs: { tasks: [done('Yesterday', '2026-12-29T18:00:00Z'), done('Before', '2026-12-29T08:00:00Z'), done('Noon', '2026-12-30T17:00:00Z')] } });
  const got = (i) => ['Yesterday', 'Before', 'Noon'].filter((n) => textOf(s.sent[i]).includes(`- ${n}`));
  await brief.morning();
  assert.deepEqual(got(0), ['Yesterday']);
  s.at = '2026-12-30T18:00:00Z';
  const r = await brief.send('manual');
  assert.equal(r.to, 'me@example.com');
  assert.deepEqual(got(1), ['Yesterday', 'Noon']);
  assert.equal(s.state.lastMorning, '2026-12-30T09:00:00.000Z'); // by hand doesn't move it
  s.at = '2026-12-31T09:00:00Z';
  await brief.morning();
  assert.deepEqual(got(2), ['Noon']);
});

test('one list down: it still goes, and says so. All of them down: it does not', async () => {
  const { s, brief } = server({ broken: ['deliveries'] });
  assert.deepEqual((await brief.send('manual')).missing, ['deliveries']);
  assert.match(textOf(s.sent[0]), /DATA UNAVAILABLE/);
  const all = server({ broken: ['clients', 'jobs', 'tasks', 'blocks', 'deliveries', 'purchaseOrders', 'items', 'settings'] });
  await assert.rejects(all.brief.morning(), /could not be read/); // so the scheduler tries again
  assert.equal(all.s.sent.length, 0);
});

test('a failure is kept for Settings, and only retried when trying again can help', async () => {
  const off = server({ state: {} });
  await off.brief.morning();
  assert.match(off.s.state.lastError, /isn't connected/);
  const down = server({ reply: { ok: false, status: 503, json: async () => ({ error: { message: 'Backend Error' } }) } });
  await assert.rejects(down.brief.morning(), /Backend Error/);
  down.s.reply = { ok: true };
  await down.brief.morning();
  assert.equal(down.s.sent.length, 1);
  assert.equal((await down.brief.status()).lastError, null);
  const api = server({ reply: { ok: false, status: 403, json: async () => ({ error: { message: 'Gmail API has not been used in project 1 before or it is disabled.' } }) } });
  await assert.rejects(api.brief.send('manual'), /not turned on/);
});

test('connecting needs the permission to send', async () => {
  const no = server({ state: {}, scope: 'openid' });
  await assert.rejects(no.brief.connect('code'), /permission to send/);
  const yes = server({ state: {} });
  assert.equal((await yes.brief.connect('code')).connected, true);
  assert.equal(yes.s.state.refreshToken, 'new');
});
