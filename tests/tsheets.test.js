// TSheets CSV import: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, tsheetsRows, convert, toIso, splitJob, guessType, guessJob, hubMatches } from '../app/js/lib/tsheets.js';

const CSV = `Timesheet report for 2026-01-01 through 2026-11-30
,,,
username,local_date,local_start_time,local_end_time,tz,hours,jobcode_1,jobcode_2,jobcode_3,notes,approved_status
k,2026-01-01,2026-01-01 09:30:00,2026-01-01 10:45:00,-5,1.25,Workshop Service,Shallow Work,,"Office hours:
- Email and admin",approved
k,2026-01-01,2026-01-01 11:00:00,2026-01-01 12:30:00,-5,1.5,Workshop Service,Shallow Work,,"- Clint and Mary Dean - Bedroom Built-In
Draw design in SketchUp",approved
k,2026-06-02,2026-06-02 08:00:00,2026-06-02 11:15:00,-4,3.25,Brian Meyer,Job 01 Built In Bookcase,,Spray clear coat,approved
k,2026-06-02,2026-06-02 08:00:00,2026-06-02 11:15:00,-4,3.25,Brian Meyer,Job 01 Built In Bookcase,,Spray clear coat,approved
k,2026-01-16,,,,4,Brian Meyer,Job 01 Built In Bookcase,,"Say ""hi"", install",approved
k,2026-03-01,2026-03-01 09:00:00,2026-03-01 10:00:00,-5,1,Workshop Service,Improvement,,Outfeed table,approved
k,2026-03-02,2026-03-02 09:00:00,2026-03-02 10:00:00,-5,1,Workshop Service,App Development,Fragmenta,Build,approved
`;

test('CSV parsing handles quotes and newlines', () => {
  const rows = parseCsv('a,b\n"x, y","line1\nline2"\n"say ""hi""",2');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'line1\nline2'], ['say "hi"', '2']]);
});

test('finds the header row under the report title', () => {
  const rows = tsheetsRows(CSV);
  assert.equal(rows.length, 7);
  assert.equal(rows[4].notes, 'Say "hi", install');
  assert.equal(tsheetsRows('a,b\n1,2'), null);
});

test('converts entries, jobs and overhead', () => {
  const c = convert(tsheetsRows(CSV));
  assert.equal(c.entries.length, 7);
  assert.equal(new Set(c.entries.map((e) => e.id)).size, 7, 'identical rows still get distinct, stable ids');
  assert.equal(c.from, '2026-01-01');
  assert.equal(c.to, '2026-06-02');
  const [admin, design, spray] = c.entries;
  assert.equal(admin.overhead, 'shallow-work');
  assert.equal(admin.start, '2026-01-01T14:30:00.000Z');
  assert.equal(admin.minutes, 75);
  assert.equal(admin.aboutLabel, undefined);
  assert.equal(design.aboutLabel, 'Clint and Mary Dean - Bedroom Built-In');
  assert.equal(spray.tsJob, 'brian-meyer-job-01-built-in-bookcase');
  assert.equal(spray.phase, 10);
  assert.equal(spray.phaseGuessed, true);
  assert.equal(spray.start, '2026-06-02T12:00:00.000Z');
  const manual = c.entries[4];
  assert.equal(manual.start, null);
  assert.equal(manual.minutes, 240);
  assert.equal(manual.phase, 11);
  assert.deepEqual(c.jobs.map((j) => [j.number, j.name, j.type, j.minutes, j.count]), [[1, 'Built In Bookcase', 'Built-ins', 630, 3]]);
  assert.deepEqual(c.overhead.map((o) => o.id).sort(), ['app-development', 'shallow-work', 'workshop-improvement']);
  assert.equal(c.entries[6].note, 'Fragmenta: Build');
  // Same input, same ids: importing twice never duplicates.
  assert.deepEqual(convert(tsheetsRows(CSV)).entries.map((e) => e.id), c.entries.map((e) => e.id));
});

test('helpers', () => {
  assert.equal(toIso('2026-07-01 08:00:00', -4), '2026-07-01T12:00:00.000Z');
  assert.equal(toIso('', -4), null);
  assert.deepEqual(splitJob('Job 13 CNC Service 2026'), { number: 13, name: 'CNC Service 2026' });
  assert.deepEqual(splitJob('Workshop'), { number: null, name: 'Workshop' });
  assert.equal(guessType('Fireplace Built In'), 'Fireplace surround');
  assert.equal(guessType('Platforms Cherry'), 'CNC services');
  assert.equal(guessType('TV Cabinet'), 'Furniture');
});

const at = (hhmm) => `2026-12-19T${hhmm}:00.000Z`;
const ts = (id, a, b, minutes, target = 'j101') => ({ id, date: '2026-12-19', start: a && at(a), end: b && at(b), minutes, target });
const mine = (id, a, b, minutes, jobId = 'j101') => ({ id, date: '2026-12-19', start: a && at(a), end: b && at(b), minutes, jobId });
const skips = (m) => [...m].filter(([, v]) => v.skip).map(([k]) => k).sort();

test('hours in the hub at the same time are skipped, whatever the job', () => {
  const m = hubMatches([ts('a', '15:30', '16:00', 30), ts('b', '17:00', '17:30', 30, null), ts('c', '19:00', '20:00', 60)],
    [mine('h1', '15:35', '16:00', 25, 'other'), mine('h2', '17:00', '17:30', 30, null)]);
  assert.deepEqual(skips(m), ['a', 'b']);
  assert.equal(m.has('c'), false);
});

test('a short overlap is pointed out, not skipped', () => {
  const m = hubMatches([ts('a', '12:00', '16:00', 240)], [mine('h', '15:45', '16:15', 30, 'other')]);
  assert.equal(m.get('a').why, 'overlap');
  assert.equal(m.get('a').skip, false);
});

test('hours typed without times cover only as much as they hold', () => {
  const six = ['12:00', '13:00', '14:00', '15:00', '16:00', '17:00'].map((t, i) => ts(`t${i}`, t, `${t.slice(0, 2)}:30`, 30));
  assert.equal(skips(hubMatches(six, [mine('h', null, null, 180)])).length, 6);
  const one = hubMatches(six, [mine('h', null, null, 30)]);
  assert.equal(skips(one).length, 1);
  assert.equal(one.size, 6, 'the rest are still pointed out');
  assert.equal(hubMatches(six, [mine('h', null, null, 180, 'other')]).size, 0);
  assert.equal(hubMatches(six, [{ ...mine('h', null, null, 180), date: '2026-12-18' }]).size, 0);
});

test('same job at other times: only an equal length is skipped; a TSheets entry without times can match', () => {
  const m = hubMatches([ts('a', '12:00', '12:30', 30), ts('b', '13:00', '14:00', 60)], [mine('h', '18:00', '18:30', 30)]);
  assert.deepEqual(skips(m), ['a']);
  assert.equal(m.get('b').skip, false);
  assert.deepEqual(skips(hubMatches([ts('c', null, null, 90)], [mine('h', '18:00', '19:30', 90)])), ['c']);
});

test('guesses the hub job for a TSheets job', () => {
  const clients = [{ id: 'ad', name: 'Adona Corporation' }, { id: 'nv', name: 'Nikki Vandenbord' }];
  const old = { id: 'ts-98', clientId: 'ad', name: 'Platforms Cherry', number: 98, source: 'tsheets' };
  const bedroom = { id: 'bed', clientId: 'nv', name: 'Bedroom Built-In and Nightstands' };
  const tray = { id: 'tray', clientId: 'nv', name: 'Ceiling Tray' };
  const adona = { client: 'Adona Corporation', name: 'Platforms Cherry', number: 101, label: 'Adona Corporation - Job 101 Platforms Cherry', last: '2026-12-22' };
  const bed = { client: 'Donald Vandenbord', name: 'Bedroom Built In', number: 1, label: 'Donald Vandenbord - Job 01 Bedroom Built In', last: '2026-12-21' };
  assert.equal(guessJob(adona, [old, { id: 'o102', clientId: 'ad', name: 'Order 102' }, { id: 'o101', clientId: 'ad', name: 'Order 101' }], clients), 'o101');
  assert.equal(guessJob(adona, [old, { id: 'n', clientId: 'ad', name: 'Cherry platforms', number: 101 }], clients), 'n');
  assert.equal(guessJob(adona, [old, { id: 'j101', clientId: 'ad', name: 'Job 101' }], clients), 'j101');
  assert.equal(guessJob(adona, [old], clients), null, 'never an earlier order from TSheets');
  assert.equal(guessJob(bed, [tray, bedroom], clients), 'bed');
});
