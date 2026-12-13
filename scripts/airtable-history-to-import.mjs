// Turn the Airtable inventory bases' Purchase Orders and Job Orders into hub stock history.
//   node scripts/airtable-history-to-import.mjs airtable-inventory.import.json <dir> > airtable-history.import.json
// <dir> holds six Airtable record exports (cellValuesByFieldId, as the Airtable API/MCP returns them):
//   wood-po.json wood-jo.json finishes-po.json finishes-jo.json hardware-po.json hardware-jo.json
// The output names clients (Job Orders' "Job" pick list), so keep it out of git (see .gitignore).
// Then in the hub: Settings > Import > Choose import file.
//
// History moves are kind 'history-buy' (a past purchase) and 'history-use' (a past Job Order).
// They carry no jobId and never change counts, averages or job profit: the Airtable counts and
// the Job Base's legacy totals already include them. The hub links each Job Order to a job by its
// label when it can (lib/history.js), and shows the label as written when it can't.
// Airtable's PO and Job Order "Cost" is a lookup of the item's CURRENT cost, not the price paid,
// so no cost comes across.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [itemsPath, dir] = process.argv.slice(2);
if (!itemsPath || !dir) { console.error('usage: airtable-history-to-import.mjs airtable-inventory.import.json <dir>'); process.exit(1); }
const read = (p) => { const d = JSON.parse(readFileSync(p, 'utf8')); return Array.isArray(d) ? d : d.records; };
const { items } = JSON.parse(readFileSync(itemsPath, 'utf8'));

// Field ids per base (stable even if fields are renamed).
const BASES = {
  wood: {
    po: { number: 'fld8mmV0jRvLhUhe3', date: 'fldSNZzV5SoB8Kqt5', supplier: 'fldq2arhCQI3rNxYy', product: 'fldjazzJgySHXUDgE', qty: 'fldYnLee27SSVXQEp' },
    jo: { id: 'fld6c3o8FzsuzDLkU', date: 'fldcgF9Jb1jZAtGDF', product: 'fldxVN3KnSlcN6I8y', platform: 'fldvlrutv43P7XKV6', job: 'fldApP5dFYOakn4Oz', qty: 'fldVvCfSOHiDoY4Wf', notes: 'fld2kveFmlaPa3mgU' },
  },
  finishes: {
    po: { number: 'fld1j1oW8PlNoezxy', date: 'fldLKE2RUQeDf4IMA', supplier: 'fldjZPUdrOy5y7Ph3', product: 'fldc7e2F5wIJ4eVz9', qty: 'fldRkqHaR5IU2h8XU' },
    jo: { id: 'fldZ9IR4uxiwGX3Dp', date: 'fldlCBlRpQjZllVpO', product: 'fldqSswGcQbeUq0r3', platform: 'fldoi6Xpk2TReh2eB', job: 'fldtmuy9uWEcrHm74', qty: 'fldOshIODF8FvimfK', notes: 'fldNSgozf7qip1BD0' },
  },
  hardware: {
    po: { number: 'fldVKSfccC3ZISnzw', date: 'fldFbvT7YDWPzIwOy', supplier: 'flddqGLtvBghSLDj1', product: 'fld6y5TV9jqVoSJB7', qty: 'fldLLhyqVSq6mVWZS' },
    jo: { id: 'fldTAzIkyk0I0BRFn', date: 'fldZEbtV4MRd1rMY8', product: 'fldkjjnWgDTqe4Ot1', platform: 'fldiJXOFoPB3yVQgz', job: 'fldnNlppyJmoLla92', qty: 'fldIT8z4HsQRPWahI', notes: 'fldPI1yRf6I3B1sBn' },
  },
};

const byId = new Map(items.map((i) => [i.id, i]));
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const byCode = new Map();
for (const i of items) for (const k of [i.code, i.name]) if (k) byCode.set(`${i.category}:${norm(k)}`, i);

const moves = [];
const missed = {};
const findItem = (cat, link) => {
  if (!link) return null;
  return byId.get(`at-${link.id}`) || byCode.get(`${cat}:${norm(link.name)}`) || null;
};
const isoAt = (d, created) => (d ? `${d}T12:00:00.000Z` : created);

for (const [cat, F] of Object.entries(BASES)) {
  for (const r of read(join(dir, `${cat}-po.json`))) {
    const f = r.cellValuesByFieldId;
    const link = f[F.po.product]?.[0];
    const item = findItem(cat, link);
    if (!item) { if (link) (missed[cat] ||= new Set()).add(link.name); continue; }
    const number = String(f[F.po.number] || '').trim();
    const adj = /\badj/i.test(number);
    moves.push({
      id: `at-${r.id}`, kind: 'history-buy', itemId: item.id, qty: Number(f[F.po.qty]) || 0,
      at: isoAt(f[F.po.date], r.createdTime), poNumber: adj ? '' : number,
      supplier: f[F.po.supplier]?.[0]?.name || '', note: adj ? 'Inventory adjustment' : '',
      unit: item.unit, itemName: item.name, source: 'airtable', airtableId: r.id,
    });
  }
  for (const r of read(join(dir, `${cat}-jo.json`))) {
    const f = r.cellValuesByFieldId;
    const link = f[F.jo.product]?.[0];
    const item = findItem(cat, link);
    if (!item) { if (link) (missed[cat] ||= new Set()).add(link.name); continue; }
    const platform = f[F.jo.platform]?.name || '';
    const label = (f[F.jo.job] || []).map((x) => x.name.trim()).join(', ');
    moves.push({
      id: `at-${r.id}`, kind: 'history-use', itemId: item.id, qty: -(Number(f[F.jo.qty]) || 0),
      at: isoAt(f[F.jo.date], r.createdTime), jobLabel: label || platform || '',
      platform: platform === 'Workshop Job' ? '' : platform,
      note: String(f[F.jo.notes] || '').trim(), orderNumber: String(f[F.jo.id] || '').trim(),
      unit: item.unit, itemName: item.name, source: 'airtable', airtableId: r.id,
    });
  }
}

for (const [cat, names] of Object.entries(missed)) console.error(`${cat}: ${names.size} Airtable products not in the hub, their history skipped: ${[...names].slice(0, 12).join(', ')}${names.size > 12 ? '…' : ''}`);
const buys = moves.filter((m) => m.kind === 'history-buy').length;
console.error(`${buys} purchases, ${moves.length - buys} job orders, for ${new Set(moves.map((m) => m.itemId)).size} items`);

process.stdout.write(JSON.stringify({
  format: 'syzygy-hub-import', version: 1, source: 'airtable',
  description: 'Airtable inventory history: purchase orders and job orders',
  createdAt: new Date().toISOString(),
  stockMoves: moves,
}, null, 1));
