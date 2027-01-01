// Time clock maths: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  entryMinutes, isRunning, weekStart, addDays, summarise, splitEntry, retime, duration, stopwatch,
  guessPhase, aboutLabel, snap, minuteOfDay, atMinute, editEntry, overlapping, makeRoom, clockStartProblem, startQuarters, moveStart } from '../app/js/lib/time.js';

test('entry minutes: stored, from times, running, manual', () => {
  assert.equal(entryMinutes({ minutes: 75 }), 75);
  assert.equal(entryMinutes({ start: '2026-12-11T12:15:00Z', end: '2026-12-11T15:30:00Z' }), 195);
  const start = new Date(Date.now() - 100 * 60000 - 12000).toISOString();
  assert.equal(entryMinutes({ start, end: null, minutes: null }), 100);
  assert.equal(isRunning({ start, end: null, minutes: null }), true);
  assert.equal(isRunning({ start, end: start, minutes: 0 }), false);
  assert.equal(entryMinutes({ date: '2026-01-16', minutes: 240 }), 240);
});

test('weeks start on Monday', () => {
  assert.equal(weekStart('2026-12-13'), '2026-12-07'); // Sunday -> previous Monday
  assert.equal(weekStart('2026-12-07'), '2026-12-07');
  assert.equal(weekStart('2026-12-09'), '2026-12-07');
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
  assert.equal(addDays('2026-03-07', 1), '2026-03-08'); // across the DST change
});

test('summary splits job hours from overhead', () => {
  const s = summarise([
    { date: '2026-12-11', jobId: 'a', minutes: 195 },
    { date: '2026-12-11', jobId: null, overhead: 'shallow-work', minutes: 30 },
    { date: '2026-12-10', jobId: null, overhead: 'workshop-maintenance', minutes: 30 },
    { date: '2026-12-10', jobId: 'b', minutes: 45 },
  ]);
  assert.equal(s.minutes, 300);
  assert.equal(s.jobMinutes, 240);
  assert.equal(s.overheadMinutes, 60);
  assert.equal(s.byDay.get('2026-12-11'), 225);
  assert.equal(s.byOverhead.get('shallow-work'), 30);
  assert.equal(s.byJob.get('a'), 195);
});

test('split an entry in two', () => {
  const t = { id: 'x', jobId: 'a', date: '2026-12-11', start: '2026-12-11T17:15:00.000Z', end: '2026-12-11T20:30:00.000Z', minutes: 195 };
  const [a, b] = splitEntry(t, '2026-12-11T18:45:00.000Z');
  assert.equal(a.minutes, 90);
  assert.equal(b.minutes, 105);
  assert.equal(a.end, b.start);
  assert.equal(a.id, undefined);
  assert.equal(splitEntry(t, t.start), null);
  assert.equal(splitEntry({ minutes: 60 }, t.start), null);
});

test('retime snaps inside the day', () => {
  const r = retime({ date: '2026-12-11' }, 7 * 60 + 30, 8 * 60);
  assert.equal(r.minutes, 30);
  assert.equal(minuteOfDay(r.start), 450);
  assert.equal(minuteOfDay(atMinute('2026-12-11', 615)), 615);
  assert.equal(snap(52), 45);
  assert.equal(snap(53), 60);
  assert.equal(retime({ date: '2026-12-11' }, 600, 590).minutes, 1);
});

test('formatting', () => {
  assert.equal(duration(102), '1 h 42 m');
  assert.equal(duration(540), '9 h 00 m');
  assert.equal(stopwatch((1 * 3600 + 40 * 60 + 12) * 1000), '1:40:12');
});

test('phase guess from TSheets notes', () => {
  assert.equal(guessPhase('Install project'), 11);
  assert.equal(guessPhase('Spray clear coat'), 10);
  assert.equal(guessPhase('Clean spray gun and line'), 10);
  assert.equal(guessPhase('- Sand all parts and prep for finishing\n- Spray first coat primer on edgeband'), 10);
  assert.equal(guessPhase('Bisuit/tenso joinery on cabinet parts'), 2);
  assert.equal(guessPhase('Assemble cabinets'), 2);
  assert.equal(guessPhase('-  Laminate doors in vacuum press'), 4);
  assert.equal(guessPhase('Sand and tape shelves'), 3);
  assert.equal(guessPhase('Install countertop'), 11);
  assert.equal(guessPhase('- Assemble drawer boxes\n- Biscuit/tenso joinery stiles/rails/upper cabinet parts'), 5);
  assert.equal(guessPhase(''), null);
  assert.equal(guessPhase('Misc'), null);
});

test('lead and design notes name the job', () => {
  assert.equal(aboutLabel('Nikki Vandenbord - Bedroom Built-In\n- Draw design in SketchUp'), 'Nikki Vandenbord - Bedroom Built-In');
  assert.equal(aboutLabel('- Clint and Mary Dean - Bedroom Built-In\nDraw design'), 'Clint and Mary Dean - Bedroom Built-In');
  assert.equal(aboutLabel('Office hours:\nEmail and admin'), null);
  assert.equal(aboutLabel('Take truck for service'), null);
});

test('changing an entry\'s day or hours keeps its start time and moves the end', () => {
  const t = { date: '2026-12-14', start: atMinute('2026-12-14', 480), end: atMinute('2026-12-14', 600), minutes: 120 };
  assert.deepEqual(editEntry(t, {}), {});
  assert.deepEqual(editEntry(t, { minutes: 150 }), { minutes: 150, start: t.start, end: atMinute('2026-12-14', 630) });
  assert.deepEqual(editEntry(t, { date: '2026-12-15' }), { date: '2026-12-15', minutes: 120, start: atMinute('2026-12-15', 480), end: atMinute('2026-12-15', 600) });
  assert.deepEqual(editEntry({ date: '2026-12-14', minutes: 60 }, { minutes: 90 }), { minutes: 90 }); // TSheets rows with no times
});

test('a clock can start earlier than now, but not later or before the one it takes over from', () => {
  const now = Date.parse('2026-12-28T16:44:20Z');
  assert.equal(clockStartProblem('2026-12-28T16:00:00Z', { now }), null);
  assert.equal(clockStartProblem('2026-12-28T16:45:00Z', { now }), 'future');
  assert.equal(clockStartProblem('2026-12-28T16:00:00Z', { now, after: '2026-12-28T15:00:00Z' }), null);
  assert.equal(clockStartProblem('2026-12-28T16:00:00Z', { now, after: '2026-12-28T16:00:30Z' }), 'before');
});

test('overlapping entries, not ones that only touch', () => {
  const now = Date.parse('2026-12-28T16:44:20Z');
  const list = [
    { id: 'a', start: '2026-12-28T14:00:00Z', end: '2026-12-28T15:35:00Z' },
    { id: 'b', start: '2026-12-28T15:35:00Z', end: null },
    { id: 'c', minutes: 60 },
  ];
  const ids = (...x) => overlapping(list, ...x).map((t) => t.id);
  assert.deepEqual(ids('2026-12-28T15:30:00Z', '2026-12-28T16:44:20Z', 'b', now), ['a']);
  assert.deepEqual(ids('2026-12-28T15:35:00Z', '2026-12-28T16:44:20Z', 'b', now), []);
  assert.deepEqual(ids('2026-12-28T16:00:00Z', '2026-12-28T16:30:00Z', null, now), ['b']);
});

test('an entry you were already clocked on gives way to the new time', () => {
  const at = (m) => atMinute('2026-12-31', m);
  const now = Date.parse(at(645));
  const e = (id, a, b) => ({ id, date: '2026-12-31', start: at(a), end: b == null ? null : at(b), minutes: b == null ? null : b - a });
  const room = (list, a, b) => {
    const r = makeRoom(list, at(a), at(b), now);
    return { changes: r.changes.map((c) => [c.entry.id, c.patch]), left: r.left.map((t) => t.id) };
  };
  // Switched at 10:37, second start moved back to 10:30: the first ends at 10:30.
  assert.deepEqual(room([e('a', 450, 555), e('b', 555, 637)], 630, 645), { changes: [['b', { end: at(630), minutes: 75 }]], left: [] });
  // An end dragged later: the next one starts later, and a running clock only moves its start.
  assert.deepEqual(room([e('b', 600, 660)], 540, 615), { changes: [['b', { start: at(615), minutes: 45 }]], left: [] });
  assert.deepEqual(room([e('r', 600, null)], 540, 615), { changes: [['r', { start: at(615) }]], left: [] });
  // Never stops the running clock, removes an entry or splits one.
  assert.deepEqual(room([e('r', 600, null)], 610, 660), { changes: [], left: ['r'] });
  assert.deepEqual(room([e('in', 600, 610)], 590, 620), { changes: [], left: ['in'] });
  assert.deepEqual(room([e('around', 500, 640)], 540, 600), { changes: [], left: ['around'] });
});

test('quarter hours to move a start to', () => {
  const at = (m) => atMinute('2027-01-01', m);
  const late = Date.parse(at(18 * 60));
  const from = (m, now = late) => startQuarters(at(m), now).map(minuteOfDay);
  assert.deepEqual(from(14 * 60 + 17), [14 * 60 + 15]);
  assert.deepEqual(from(14 * 60 + 15), []);
  assert.deepEqual(from(14 * 60 + 25), [14 * 60 + 15, 14 * 60 + 30]);
  assert.deepEqual(from(14 * 60 + 25, Date.parse(at(14 * 60 + 29))), [14 * 60 + 15]); // 2:30 hasn't come yet
  assert.deepEqual(startQuarters(at(23 * 60 + 55), Date.parse(at(24 * 60 + 30))).map(minuteOfDay), [23 * 60 + 45]); // stays on its day
});

test('moving a start moves the switch with it', () => {
  const at = (m) => atMinute('2027-01-01', 14 * 60 + m);
  const now = Date.parse(at(60));
  const r = { id: 'r', start: at(17), end: null, minutes: null };
  const prev = { id: 'p', start: at(0), end: at(17), minutes: 17 };
  assert.deepEqual(moveStart([r, prev], r, at(15), now), { room: [{ entry: prev, patch: { end: at(15), minutes: 15 } }], prevId: 'p' });
  assert.equal(moveStart([r, prev], r, at(30), now).room[0].patch.minutes, 30);
  assert.deepEqual(moveStart([r], r, at(15), now), { room: [], prevId: null });
  // A minute's entry inside the move would vanish: leave that to Edit clock.
  assert.equal(moveStart([r, { ...prev, start: at(16), minutes: 1 }], r, at(15), now), null);
  // One that ended a little before isn't the switch: the usual question covers it.
  assert.deepEqual(moveStart([r, { ...prev, end: at(15.5) }], r, at(0), now), null);
  assert.deepEqual(moveStart([r, { ...prev, start: at(-30), end: at(10) }], r, at(0), now), { room: [], prevId: null });
});
