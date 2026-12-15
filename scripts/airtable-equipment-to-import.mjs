// Turn an Airtable "Workshop Contents" CSV export into a hub equipment bundle (a .zip of
// photos, receipts and a manifest) for Settings > Import.
//   node scripts/airtable-equipment-to-import.mjs contents.csv types.json makers.json out.hub.zip
// contents.csv: Airtable grid view > Download CSV (attachment cells read "name (url)", the links
//   expire after a few hours, so run this soon after exporting).
// types.json: { "Type": ["Item name", ...] } because a grouped view's CSV leaves the group field out.
// makers.json: { "Maker name": ["website", "phone"] } from the Manufacturer table.
// Needs ImageMagick (convert) and zip on the PATH. Photos are shrunk to 2000 px and get a 240 px
// thumbnail; receipt PDFs are kept as they are. The bundle holds private data: never commit it.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const [csvPath, typesPath, makersPath, outPath] = process.argv.slice(2);
if (!outPath) { console.error('usage: airtable-equipment-to-import.mjs contents.csv types.json makers.json out.hub.zip'); process.exit(1); }

// ---- CSV (RFC 4180: quoted cells may hold commas, quotes and newlines) ----
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries(head.map((k, i) => [k.trim(), (r[i] ?? '').trim()])));
}
/** "a.jpg (https://…),b.jpg (https://…)" -> [{ name, url }] */
const attachments = (s) => [...(s || '').matchAll(/(?:^|,)\s*(.*?) \((https:\/\/[^)\s]+)\)/g)].map((m) => ({ name: m[1].trim(), url: m[2] }));

const rows = parseCsv(readFileSync(csvPath, 'utf8'));
const typeOf = new Map(Object.entries(JSON.parse(readFileSync(typesPath, 'utf8'))).flatMap(([t, names]) => names.map((n) => [n.trim(), t])));
const makers = new Map(Object.entries(JSON.parse(readFileSync(makersPath, 'utf8'))).map(([k, v]) => [k.trim(), v]));

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const usDate = (s) => { const m = (s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
const cents = (s) => { const t = (s || '').replace(/[$,\s]/g, ''); return t === '' || Number.isNaN(Number(t)) ? null : Math.round(Number(t) * 100); };
const ext = (name, fallback) => (name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || fallback).toLowerCase();

const work = join(tmpdir(), `wc-${Date.now()}`);
mkdirSync(join(work, 'files'), { recursive: true });
const used = new Set();

// curl rather than fetch, so it works behind a proxy (HTTPS_PROXY) as well as without one.
async function download(url, dest) {
  for (let attempt = 1; ; attempt++) {
    try { execFileSync('curl', ['-sSfL', '--retry', '2', '-o', dest, url], { stdio: ['ignore', 'ignore', 'pipe'] }); return; } catch (err) {
      if (attempt >= 3) throw new Error(`${url.slice(0, 60)}…: ${err.stderr?.toString().trim() || err.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}
const im = (...args) => execFileSync('convert', args, { stdio: ['ignore', 'pipe', 'pipe'] });
const size = (p) => execFileSync('identify', ['-format', '%w %h', `${p}[0]`]).toString().trim().split(' ').map(Number);

const items = rows.map((r) => {
  const name = r.Name.trim();
  let key = slug(name) || 'item';
  while (used.has(key)) key += '-2';
  used.add(key);
  const maker = (r.Manufacturer || '').split(',')[0].trim();
  const [makerUrl = '', makerPhone = ''] = makers.get(maker) || [];
  return {
    key, name, kind: typeOf.get(name) || '', maker, makerUrl, makerPhone, model: r.Model || '',
    boughtAt: usDate(r['Purchase Date']), priceCents: cents(r['Purchase Price']),
    _photos: attachments(r.Photos), _receipts: attachments(r.Receipt), photos: [], receipts: [],
  };
});

const jobs = [];
for (const it of items) {
  it._photos.forEach((a, i) => jobs.push({ it, a, kind: 'photo', i }));
  it._receipts.forEach((a, i) => jobs.push({ it, a, kind: 'receipt', i }));
}
let done = 0;
async function run(job) {
  const { it, a, kind, i } = job;
  const isImg = /\.(jpe?g|png|heic|gif|webp|tiff?)$/i.test(a.name);
  const raw = join(work, `raw-${it.key}-${kind}-${i}.${ext(a.name, 'bin')}`);
  await download(a.url, raw);
  if (kind === 'photo' || isImg) {
    const file = `files/${it.key}/${kind}-${i + 1}.jpg`;
    mkdirSync(join(work, 'files', it.key), { recursive: true });
    const out = join(work, file);
    im(`${raw}[0]`, '-auto-orient', '-resize', kind === 'photo' ? '2000x2000>' : '2400x2400>', '-quality', '85', '-strip', out);
    const [w, h] = size(out);
    const entry = { file, name: a.name, type: 'image/jpeg', w, h };
    if (kind === 'photo') {
      entry.thumb = `data:image/jpeg;base64,${im(out, '-resize', '240x240>', '-quality', '65', 'jpeg:-').toString('base64')}`;
      it.photos[i] = entry;
    } else it.receipts[i] = { ...entry, size: readFileSync(out).length };
  } else {
    const e = ext(a.name, 'pdf');
    const file = `files/${it.key}/${kind}-${i + 1}.${e}`;
    mkdirSync(join(work, 'files', it.key), { recursive: true });
    execFileSync('cp', [raw, join(work, file)]);
    it.receipts[i] = { file, name: a.name, type: e === 'pdf' ? 'application/pdf' : 'application/octet-stream', size: readFileSync(raw).length };
  }
  rmSync(raw);
  done++;
  if (done % 25 === 0 || done === jobs.length) console.error(`${done}/${jobs.length} files`);
}
const queue = [...jobs];
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(queue.shift()); }));

for (const it of items) { delete it._photos; delete it._receipts; it.photos = it.photos.filter(Boolean); it.receipts = it.receipts.filter(Boolean); }
const manifest = { format: 'syzygy-hub-equipment', version: 1, source: 'airtable-workshop-contents', exportedAt: new Date().toISOString().slice(0, 10), items };
writeFileSync(join(work, 'manifest.json'), JSON.stringify(manifest));
const out = resolve(outPath);
if (existsSync(out)) rmSync(out);
// Stored, not compressed: JPEGs and PDFs don't shrink, and the hub reads stored entries directly.
execFileSync('zip', ['-0', '-r', '-q', out, 'manifest.json', 'files'], { cwd: work });
rmSync(work, { recursive: true, force: true });
const photos = items.reduce((n, it) => n + it.photos.length, 0); const receipts = items.reduce((n, it) => n + it.receipts.length, 0);
console.error(`${items.length} items, ${photos} photos, ${receipts} receipts -> ${out}`);
