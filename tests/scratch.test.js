// ScratchPad's three apps: `npm test`. All data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../app/js/lib/scratch.js';
import { planMerge } from '../app/js/lib/merge-jobs.js';

test('lengths are read as typed', () => {
  for (const [t, v] of [['5', 5], ['4.75', 4.75], ['3/4', 0.75], ['39 7/16', 39.4375], ['3/4"', 0.75], ['1-3/4', 1.75], ['.5', 0.5], ['24 in', 24], ['', 0], [9.5, 9.5]]) assert.equal(s.parseLength(t), v, String(t));
  for (const t of ['abc', '1/0', '3 4', '-2', '1 1/2 3', '3/']) assert.ok(Number.isNaN(s.parseLength(t)), t);
  assert.deepEqual([0.125, 37, 40.4375, 1.875, 1.33].map(s.toFraction), ['1/8', '37', '40 7/16', '1 7/8', '1.330']);
});

test('board feet, returns and waste', () => {
  const d = s.readData('lumber', { project: { woodSpecies: 'Oak' }, boards: [{ id: 1, thickness: '4/4', width: 9, length: 64, quantity: 2 }, { id: 2, thickness: '8/4', width: 6, length: 72, quantity: 1 }], stockReturns: [{ id: 3, thickness: '5/4', width: 4, length: 28.8 }] });
  const t = s.lumberTotals(d);
  assert.deepEqual([t.used, t.returned, t.net], [14, 1, 13]);
  assert.equal(t.total.toFixed(2), '14.30');
});

test('cut counts: extras are allowed, finalized never passes cut', () => {
  const i = { id: 1, thickness: '3/4', width: '1 1/2', length: '36', quantity: 4, cut: 3, finalized: 3, description: '' };
  assert.deepEqual([s.setCut(i, 6).cut, s.setCut(i, 1).finalized, s.setCut(i, -1).cut, s.setFinalized(i, 9).finalized], [6, 1, 0, 3]);
  const extra = s.setCut(i, 5);
  assert.equal(s.editItem(extra, { ...extra, description: 'Stile' }).cut, 5);
  assert.equal(s.editItem(extra, { ...extra, quantity: 2 }).cut, 2);
  assert.deepEqual(s.cutProgress({ cutList: [extra, { ...i, id: 2 }] }), { needed: 8, cut: 7, finalized: 6, extra: 1 });
  assert.deepEqual(s.roughSize(i, { oversizeWidth: '0.125', oversizeLength: '1' }), { width: 1.625, length: 37 });
});

test('fixture spacing, and connectors taking turns', () => {
  const d = { ...s.blankData('spacing'), numFixtures: '5', firstGap: '1', lastGap: '1', partLength: '12.875', connector: 'Domino', connectorSetting: 'N/A', connector2: 'Tenso', part2ConnectorSetting: 'Standard' };
  const r = s.spacing(d);
  assert.deepEqual(r.fixtures.map((f) => s.measurement(f.at, 'in')), ['1"', '3 3/4"', '6 7/16"', '9 3/16"', '11 7/8"']);
  assert.deepEqual(r.fixtures.map((f) => f.connector), ['Domino', 'Tenso', 'Domino', 'Tenso', 'Domino']);
  assert.deepEqual([r.fixtures[0].setting1, r.fixtures[0].setting2], ['N/A', 'Standard']);
  assert.equal(s.spacing({ ...d, referencePart: '2', part2Length: '10' }).gap, 2);
  assert.equal(s.spacing({ ...d, firstGap: '' }), null);
  assert.equal(s.spacing({ ...d, partLength: '' }).standIn, true);
  assert.equal(s.measurement(25.4, 'mm'), '25.40 mm');
});

test('parts of different lengths: extra above, below or both', () => {
  // Sides 32 1/4, stiles 36 1/2: 4 1/4 extra on the stiles.
  const d = { ...s.blankData('spacing'), numFixtures: '7', firstGap: '2.375', lastGap: '2.375', partLength: '32.25', part2Length: '36.5', direction: 'Top to bottom' };
  const at = (x, i = 0) => { const f = s.spacing({ ...d, ...x }).fixtures.at(i); return [s.measurement(f.at, 'in'), f.other == null ? null : s.measurement(f.other, 'in'), f.misses]; };
  assert.deepEqual(at({}), ['2 3/8"', '2 3/8"', false]); // as before: all of it below
  assert.deepEqual(at({ offsetSide: 'first' }), ['2 3/8"', '6 5/8"', false]);
  const both = { offsetSide: 'both', offsetAmount: '1.5' };
  assert.deepEqual(at(both), ['2 3/8"', '3 7/8"', false]);
  assert.equal(s.partOffset({ ...d, ...both }).second, 2.75);
  // Measured from the other part, and from the bottom: the parts themselves don't move.
  assert.deepEqual(at({ ...both, referencePart: '2' }), ['2 3/8"', '7/8"', false]);
  assert.deepEqual(at({ ...both, direction: 'Bottom to Top' }), ['2 3/8"', '5 1/8"', false]);
  assert.equal(s.partOffset({ ...d, direction: 'Bottom to Top' }).side, 'first');
  // A fixture the shorter part doesn't reach.
  assert.equal(at({ offsetSide: 'first', referencePart: '2' })[2], true);
  assert.deepEqual([{ offsetAmount: '' }, { offsetAmount: '5' }].map((x) => s.partOffset({ ...d, offsetSide: 'both', ...x }).problem), ['missing', 'over']);
  assert.equal(at({ offsetSide: 'both' })[1], null);
  assert.equal(s.partOffset({ ...d, part2Length: '32.25' }), null);
  assert.deepEqual(s.partEnds('Front to back').start.id, 'front');
});

test('first and last gaps on each part', () => {
  // Keith's example: 30" sides, 40" stiles, 2" of the extra at the top.
  const d = { ...s.blankData('spacing'), numFixtures: '7', firstGap: '2.375', lastGap: '2.375', partLength: '30', part2Length: '40', direction: 'Top to bottom', offsetSide: 'both', offsetAmount: '2' };
  const gaps = (x, n) => s.partGaps(s.spacing({ ...d, ...x }), n)?.map((g) => s.measurement(g, 'in')) ?? null;
  assert.deepEqual(gaps({}, 1), ['2 3/8"', '2 3/8"']);
  assert.deepEqual(gaps({}, 2), ['4 3/8"', '10 3/8"']);
  assert.deepEqual(gaps({ direction: 'Bottom to Top' }, 2), ['10 3/8"', '4 3/8"']);
  assert.equal(gaps({ offsetAmount: '' }, 2), null);
  // Worked out from the stiles, the sides miss fixture 7: the gap is to the last one they do have.
  assert.deepEqual(gaps({ referencePart: '2' }, 1), ['3/8"', '1/4"']);
});

test('default names', () => {
  const named = (app, key, species) => { const d = s.blankData(app); d[key].woodSpecies = species; return s.defaultName(app, d); };
  assert.equal(named('lumber', 'project', 'Alder '), 'lumber tracker_Alder');
  assert.equal(named('cutlist', 'projectInfo', 'Maple'), 'cutlist tracker_Maple');
  assert.equal(named('cutlist', 'projectInfo', ''), 'cutlist tracker');
  assert.equal(s.defaultName('spacing', { partCombination: 'Tops/Decks' }), 'Tops/Decks');
  assert.equal(s.fileName('Tops/Decks'), 'Tops_Decks.json');
  assert.equal(s.freeName('a', ['A', 'a 2']), 'a 3');
});

test('files: told apart, read from older versions, and back out unchanged', () => {
  const old = { projectInfo: { projectName: 'Shelves', client: 'Smith', notes: '', oversizeWidth: '0.125', oversizeLength: '1' }, cutList: [{ id: 7, thickness: '3/4', width: '2', length: '30', quantity: 2, cut: 1, finalized: 1, description: 'Rail' }] };
  assert.equal(s.detectApp(old), 'cutlist');
  const d = s.readData('cutlist', old);
  assert.equal(d.projectInfo.woodSpecies, '');
  assert.deepEqual(d.cutList, old.cutList);
  assert.equal(s.writtenFor('cutlist', d), 'Smith, Shelves');
  assert.equal(s.exportData('cutlist', d, { client: 'Jones', job: 'Hall' }).projectInfo.projectName, 'Hall');
  assert.equal(s.exportData('cutlist', d).projectInfo.client, 'Smith');
  for (const a of s.APPS) assert.deepEqual([s.detectApp(s.blankData(a.id)), s.readData(a.id, s.blankData(a.id))], [a.id, s.blankData(a.id)]);
  for (const x of [null, [], {}, { kind: 'todoist' }]) assert.equal(s.detectApp(x), null);
});

test('merging jobs takes the files along', () => {
  const r = planMerge({ keep: { id: 'b', clientId: 'c', name: 'B' }, from: { id: 'n', clientId: 'c', name: 'N' }, theirs: { scratchFiles: [{ id: 'f', jobId: 'n' }] } });
  assert.deepEqual(r.ops.find((o) => o.coll === 'scratchFiles'), { type: 'merge', coll: 'scratchFiles', id: 'f', data: { jobId: 'b', clientId: 'c' } });
});
