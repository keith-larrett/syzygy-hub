import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insuranceGroups, insuranceCsv, insuredCents, webUrl, matchStarter, isStarter } from '../app/js/lib/equipment.js';
import { readZip, entryBlob, isZip } from '../app/js/lib/zip.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const eq = [
  { id: 'a', name: 'Shaper', kind: 'Heavy Machinery', priceCents: 460099, serial: 'X1', receipts: [{}], photos: [{}, {}] },
  { id: 'b', name: 'Lathe', kind: 'Heavy Machinery', priceCents: 427999, replacementCents: 550000 },
  { id: 'c', name: 'Pin nailer, 23 gauge', kind: 'Power Tool', priceCents: 14900, notes: 'Says "23ga"' },
  { id: 'd', name: 'Old saw', kind: 'Power Tool', priceCents: 10000, archived: true },
  { id: 'e', name: 'Vacuum press', kind: '', priceCents: null },
];

test('insured value prefers replacement value', () => {
  assert.equal(insuredCents(eq[1]), 550000);
  assert.equal(insuredCents(eq[0]), 460099);
  assert.equal(insuredCents(eq[4]), 0);
});

test('insurance groups: by kind, biggest first, archived left out, gaps counted', () => {
  const { groups, total, missing } = insuranceGroups(eq);
  assert.deepEqual(groups.map((g) => g.kind), ['Heavy Machinery', 'Power Tool', 'Other']);
  assert.deepEqual(groups[0].items.map((e) => e.id), ['b', 'a']);
  assert.equal(groups[0].insuredCents, 550000 + 460099);
  assert.equal(groups[0].paidCents, 427999 + 460099);
  assert.equal(total.count, 4);
  assert.equal(total.insuredCents, 550000 + 460099 + 14900);
  assert.deepEqual(missing, { price: 1, photo: 3, receipt: 3, serial: 3 });
});

test('insurance CSV quotes commas and quotes', () => {
  const csv = insuranceCsv(eq).split('\r\n');
  assert.equal(csv.length, 5);
  assert.match(csv[0], /^Kind,Item,Maker/);
  assert.equal(csv[1], 'Heavy Machinery,Lathe,,,,,4279.99,5500.00,0,No,');
  assert.equal(csv[3], 'Power Tool,"Pin nailer, 23 gauge",,,,,149.00,,0,No,"Says ""23ga"""');
});

test('webUrl adds https', () => {
  assert.equal(webUrl('www.festoolusa.com'), 'https://www.festoolusa.com');
  assert.equal(webUrl('http://x.com'), 'http://x.com');
  assert.equal(webUrl(''), '');
});

test('starter machines match the real machine, skipping accessories', () => {
  const real = [
    { id: 'cnc', name: 'ShotBot CNC Router', priceCents: 4192500 },
    { id: 'pj', name: 'Grizzly Spiral Polar Bear Planer/Jointer', priceCents: 233400 },
    { id: 'lip', name: 'Hoffmann Lipping Planer', priceCents: 117400 },
    { id: 'ts', name: 'Hammer Sliding Table Saw', kind: 'Heavy Machinery' },
    { id: 'ts2', name: 'Bosch Table Saw', kind: 'Mobile Equipment', priceCents: 30000 },
    { id: 'jg', name: 'Jessem Table Saw Guide' },
    { id: 'dc', name: 'Oneida Dust Collector System', priceCents: 372897 },
    { id: 'eb', name: 'Festool Conturo Edge Bander Set', priceCents: 445000 },
  ];
  const m = (name) => matchStarter({ name }, real);
  assert.equal(m('CNC router'), 'cnc');
  assert.equal(m('Planer'), 'pj');
  assert.equal(m('Jointer'), 'pj');
  assert.equal(m('Table saw'), 'ts'); // the heavy machine beats the job-site saw
  assert.equal(m('Dust collector'), 'dc');
  assert.equal(m('Edge bander'), 'eb');
  assert.equal(m('Laser engraver'), null);
  assert.equal(isStarter({ name: 'Jointer', schedule: [] }), true);
  assert.equal(isStarter({ name: 'Jointer', maker: 'Grizzly' }), false);
  assert.equal(isStarter({ name: 'Jointer', source: 'airtable' }), false);
});

test('zip reader reads stored and deflated entries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zt-'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ format: 'x', n: 'é'.repeat(500) }));
  writeFileSync(join(dir, 'b.bin'), Buffer.from([1, 2, 3, 4, 5]));
  execFileSync('zip', ['-q', '-0', join(dir, 's.zip'), 'manifest.json', 'b.bin'], { cwd: dir });
  execFileSync('zip', ['-q', '-9', join(dir, 'd.zip'), 'manifest.json', 'b.bin'], { cwd: dir });
  for (const z of ['s.zip', 'd.zip']) {
    const blob = new Blob([readFileSync(join(dir, z))]);
    assert.equal(await isZip(blob), true);
    const entries = await readZip(blob);
    assert.deepEqual(entries.map((e) => e.name).sort(), ['b.bin', 'manifest.json']);
    const man = entries.find((e) => e.name === 'manifest.json');
    assert.equal(JSON.parse(await (await entryBlob(blob, man)).text()).n.length, 500);
    const bin = entries.find((e) => e.name === 'b.bin');
    assert.deepEqual([...new Uint8Array(await (await entryBlob(blob, bin)).arrayBuffer())], [1, 2, 3, 4, 5]);
  }
  assert.equal(await isZip(new Blob(['{"a":1}'])), false);
});
