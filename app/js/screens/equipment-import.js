// Import an equipment bundle (.zip from scripts/airtable-equipment-to-import.mjs): the Airtable
// "Workshop Contents" list with its photos and receipts. Records are written first, then each file
// is uploaded to file storage. Importing again skips what is already there, so a stopped import
// can simply be run again. Starter-list machines can hand their maintenance schedule and log to
// the matching real machine.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, plural } from '../lib/format.js';
import * as store from '../data/store.js';
import { readZip, entryBlob, entryText } from '../lib/zip.js';
import { putFile, removeFile } from '../data/files.js';
import { isStarter, matchStarter } from '../lib/equipment.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

const docId = (key) => `wc-${key}`;
const base = (file) => file.split('/').pop();

/** Read the bundle's manifest, or null when the zip isn't an equipment bundle. */
export async function readEquipmentBundle(file) {
  const entries = await readZip(file);
  const man = entries.find((e) => e.name === 'manifest.json');
  if (!man) return null;
  const manifest = JSON.parse(await entryText(file, man));
  if (manifest?.format !== 'syzygy-hub-equipment' || !Array.isArray(manifest.items)) return null;
  return { manifest, entries: new Map(entries.map((e) => [e.name, e])) };
}

export function openEquipmentImport(file, { manifest, entries }) {
  const items = manifest.items;
  const nPhotos = items.reduce((n, it) => n + it.photos.length, 0);
  const nReceipts = items.reduce((n, it) => n + it.receipts.length, 0);
  const paid = items.reduce((n, it) => n + (it.priceCents || 0), 0);
  const nSerials = items.filter((it) => it.serial).length;
  const already = items.filter((it) => store.equipmentItem(docId(it.key))).length;

  // Starter-list machines: move their schedule and log onto a real machine, or delete them.
  const starters = store.equipment().filter(isStarter);
  const targets = items.map((it) => ({ id: docId(it.key), name: it.name, model: it.model, kind: it.kind, priceCents: it.priceCents }));
  const pickers = starters.map((s) => {
    const guess = matchStarter(s, targets);
    const has = (s.schedule?.length || 0) + (s.log?.length || 0);
    const sel = h('select.input', { 'aria-label': `What to do with ${s.name}` },
      h('option', { value: '' }, has ? 'Keep it as it is' : 'Keep it'),
      h('option', { value: '-', selected: !guess && !s.log?.length }, 'Delete it'),
      targets.slice().sort((a, b) => a.name.localeCompare(b.name)).map((t) => h('option', { value: t.id, selected: t.id === guess }, `Move to ${t.name}`)));
    return { s, sel };
  });

  const status = h('div');
  const bar = h('progress', { max: '1', value: '0', style: { width: '100%', height: '10px' }, hidden: true });
  const go = h('button.btn.primary', { type: 'button' }, icon('upload', { size: 18 }), already ? 'Import the rest' : 'Import');
  const body = h('div', { style: { display: 'grid', gap: '14px' } },
    h('p', { style: { margin: 0 } }, `${plural(items.length, 'item')} from Airtable ${manifest.source === 'airtable-workshop-contents' ? 'Workshop Contents' : ''}, with ${plural(nPhotos, 'photo')} and ${plural(nReceipts, 'receipt')}. ${money(paid, { whole: true })} paid in all.`),
    nSerials ? h('p.muted', { style: { margin: 0 } }, `${plural(nSerials, 'serial number')} read from nameplate photos are filled in and marked "from photo" so you can check them.`) : null,
    already ? h('p.muted', { style: { margin: 0 } }, `${plural(already, 'item')} already imported. Those keep any changes you made; only missing photos and receipts are added.`) : null,
    pickers.length ? h('div', { style: { display: 'grid', gap: '8px' } },
      h('p', { style: { margin: 0 } }, h('strong', 'Starter-list machines. '), 'Move each one\'s maintenance schedule and log onto your real machine, or delete it.'),
      pickers.map(({ s, sel }) => h('label.field', `${s.name}${s.schedule?.length ? ` (${plural(s.schedule.length, 'maintenance job')})` : ''}`, sel))) : null,
    h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'Uploading takes a few minutes. Keep this window open; if it stops, import the same file again to finish.'),
    bar, status);

  let running = false;
  const { close } = openSheet({
    title: 'Import equipment',
    body,
    actions: [h('button.btn', { type: 'button', onclick: () => { if (!running) close(); else toast('Still uploading. Closing now would stop it part way; import again later to finish.'); } }, 'Close'), go],
  });

  go.addEventListener('click', async () => {
    if (running) return;
    if (!store.files()) { clear(status).append(h('p.err', 'File storage isn\'t set up yet. See docs/STORAGE-SETUP.md.')); return; }
    running = true; go.disabled = true;
    try {
      await writeRecords(items, pickers.map(({ s, sel }) => ({ s, to: sel.value })));
      bar.hidden = false;
      const total = nPhotos + nReceipts;
      let done = 0; let skipped = 0; let failed = 0;
      for (const it of items) {
        const id = docId(it.key);
        const doc = store.equipmentItem(id);
        const have = new Set([...(doc?.photos || []), ...(doc?.receipts || [])].map((p) => p.path));
        const photos = []; const receipts = [];
        for (const [list, out, kind] of [[it.photos, photos, 'photo'], [it.receipts, receipts, 'receipt']]) {
          for (const f of list) {
            const path = `equipment/${id}/${base(f.file)}`;
            if (have.has(path)) { skipped++; done++; continue; }
            clear(status).append(h('p.muted', { style: { margin: 0 } }, `Uploading ${kind}s for ${it.name}… (${done + 1} of ${total})`));
            try {
              const blob = await entryBlob(file, entries.get(f.file), f.type);
              await putFile(path, blob, f.type);
              out.push(kind === 'photo'
                ? { id: base(f.file).replace(/\.\w+$/, ''), path, thumb: f.thumb, w: f.w, h: f.h, name: f.name }
                : { id: base(f.file).replace(/\.\w+$/, ''), path, name: f.name, type: f.type, size: f.size });
            } catch (err) { failed++; console.error(path, err); }
            done++; bar.value = done / total;
          }
        }
        if (photos.length || receipts.length) {
          const cur = store.equipmentItem(id) || {};
          const allPhotos = [...(cur.photos || []), ...photos];
          await store.importDocs([{ type: 'merge', coll: 'equipment', id, data: {
            photos: allPhotos, receipts: [...(cur.receipts || []), ...receipts], photo: cur.photo || allPhotos[0]?.thumb || null,
          } }]);
        }
      }
      bar.value = 1;
      clear(status).append(failed
        ? h('p.err', `Done, but ${plural(failed, 'file')} didn't upload. Import the same file again to retry them.`)
        : h('p', { style: { margin: 0 } }, icon('check', { size: 16 }), ` All done: ${plural(items.length, 'item')}, ${plural(total - skipped, 'file')} uploaded${skipped ? `, ${skipped} already there` : ''}.`));
      go.hidden = true;
      toast(`Imported ${plural(items.length, 'item')} into Equipment`);
    } catch (err) {
      console.error(err);
      clear(status).append(h('p.err', `The import stopped: ${err.message || err}. Import the same file again to carry on.`));
      go.disabled = false;
    } finally { running = false; }
  });
}

/** Create the records (not the files) in one write, and settle the starter-list machines. */
async function writeRecords(items, starterPlans) {
  const ops = [];
  const extra = new Map(); // target id -> { schedule, log }
  for (const { s, to } of starterPlans) {
    if (!to) continue;
    if (to !== '-') {
      const x = extra.get(to) || { schedule: [], log: [], meterLabel: '', meter: null };
      x.schedule.push(...(s.schedule || [])); x.log.push(...(s.log || []));
      if (s.meterLabel) { x.meterLabel ||= s.meterLabel; x.meter ??= s.meter ?? null; }
      extra.set(to, x);
    }
    ops.push({ type: 'delete', coll: 'equipment', id: s.id });
  }
  items.forEach((it, i) => {
    const id = docId(it.key);
    const cur = store.equipmentItem(id);
    const x = extra.get(id);
    if (cur) {
      if (x) ops.push({ type: 'merge', coll: 'equipment', id, data: { schedule: [...(cur.schedule || []), ...x.schedule], log: [...(cur.log || []), ...x.log], ...(x.meterLabel && !cur.meterLabel ? { meterLabel: x.meterLabel, meter: x.meter } : {}) } });
      return;
    }
    ops.push({ type: 'set', coll: 'equipment', id, data: {
      name: it.name, kind: it.kind || '', maker: it.maker || '', makerUrl: it.makerUrl || '', makerPhone: it.makerPhone || '',
      model: it.model || '', serial: it.serial || '', serialFromPhoto: !!it.serial, boughtAt: it.boughtAt || null,
      priceCents: it.priceCents ?? null, replacementCents: null, photo: it.photos[0]?.thumb || null, photos: [], receipts: [],
      meterLabel: x?.meterLabel || '', meter: x?.meter ?? null, notes: it.notes || '', archived: false,
      schedule: x?.schedule || [], log: x?.log || [], order: 1000 + i, source: 'airtable', sourceKey: it.key,
    } });
  });
  await store.importDocs(ops);
}

/** Settings: remove everything the equipment import made, files included. */
export async function removeImportedEquipment() {
  const docs = store.equipment().filter((e) => e.source === 'airtable');
  if (!docs.length) return;
  if (!(await confirmSheet({ title: 'Remove imported equipment?', message: `Remove ${plural(docs.length, 'machine')} that came from Airtable, with their photos, receipts, maintenance schedules and logs. Machines you added in the hub stay. This can't be undone.`, confirmLabel: 'Remove' }))) return;
  toast(`Removing ${plural(docs.length, 'machine')}…`);
  for (const e of docs) for (const p of [...(e.photos || []), ...(e.receipts || [])]) { try { await removeFile(p.path); } catch (err) { console.error(err); } }
  await store.importDocs(docs.map((e) => ({ type: 'delete', coll: 'equipment', id: e.id })));
  toast(`Removed ${plural(docs.length, 'imported machine')}`);
}
