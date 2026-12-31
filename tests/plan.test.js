// Tasks and calendar maths: `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  layoutColumns, pushLater, nextWorkDay, firstFreeSlot, nextRepeat, parseDay, parseDuration, parseQuickAdd,
  doneIn, scheduleSteps, eventIdFor, blockIdFromEventId, blockToEvent, eventToBlock, differsFromEvent, guessCategory, span, clockLabel,
  minuteOn, isoAt, blockSpan, mapsUrl, taskSlot, placeSlot, stripTasks, layoutTasks, isHubEvent, isRateLimit,
} from '../app/js/lib/plan.js';

test('overlapping blocks sit side by side', () => {
  const l = layoutColumns([
    { id: 'a', a: 480, b: 660 }, { id: 'b', a: 600, b: 720 }, { id: 'c', a: 720, b: 780 }, { id: 'd', a: 630, b: 650 },
  ]);
  assert.equal(l.get('a').cols, 3);
  assert.notEqual(l.get('a').col, l.get('b').col);
  assert.equal(l.get('c').cols, 1); // starts after the cluster ends
});

test('push later shifts later items by the same amount and stops at a fixed one', () => {
  const day = [
    { id: 'adona', a: 660, b: 810 }, { id: 'lunch', a: 810, b: 840 }, { id: 'vb', a: 840, b: 990 },
    { id: 'early', a: 480, b: 600 },
  ];
  // Stretch Adona 11:00–1:30 to 2:00: Lunch and Vandenbord move 30 m.
  const r = pushLater(day, { id: 'adona', a0: 660, b0: 810, a: 660, b: 840 }, { dayEnd: 1020 });
  assert.deepEqual(r.changes, [{ id: 'lunch', a: 840, b: 870 }, { id: 'vb', a: 870, b: 1020 }]);
  assert.equal(r.pastDayEnd, false);
  const r2 = pushLater(day, { id: 'adona', a0: 660, b0: 810, a: 660, b: 870 }, { dayEnd: 1020 });
  assert.equal(r2.pastDayEnd, true);
  // A fixed client visit never moves; nothing after it moves either.
  const fixed = day.map((x) => (x.id === 'lunch' ? { ...x, fixed: true } : x));
  const r3 = pushLater(fixed, { id: 'adona', a0: 660, b0: 810, a: 660, b: 840 });
  assert.deepEqual(r3.changes, []);
  assert.equal(r3.stoppedAt, 'lunch');
  // Gwen's read-only events are ignored.
  const ro = [...day, { id: 'gwen', a: 900, b: 960, readOnly: true }];
  assert.equal(pushLater(ro, { id: 'adona', a0: 660, b0: 810, a: 660, b: 840 }).changes.length, 2);
  // Moving earlier pulls later items earlier.
  assert.deepEqual(pushLater(day, { id: 'lunch', a0: 810, b0: 840, a: 780, b: 810 }).changes, [{ id: 'vb', a: 810, b: 960 }]);
});

test('next working day skips the weekend', () => {
  assert.equal(nextWorkDay('2026-12-18'), '2026-12-21'); // Fri -> Mon
  assert.equal(nextWorkDay('2026-12-15'), '2026-12-16');
  assert.equal(nextWorkDay('2026-12-18', [1, 2, 3, 4, 5, 6]), '2026-12-19');
});

test('first free slot', () => {
  assert.equal(firstFreeSlot([], 240, 60), 240);
  assert.equal(firstFreeSlot([{ a: 240, b: 300 }, { a: 330, b: 400 }], 240, 30), 300);
  assert.equal(firstFreeSlot([{ a: 240, b: 300 }, { a: 320, b: 400 }], 240, 30), 400);
});

test('repeats', () => {
  assert.equal(nextRepeat('2026-12-15', 'daily'), '2026-12-16');
  assert.equal(nextRepeat('2026-12-18', 'weekdays'), '2026-12-21');
  assert.equal(nextRepeat('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(nextRepeat('2026-11-02', 'quarterly'), '2027-02-02');
  assert.equal(nextRepeat('2026-12-01', 'yearly'), '2027-12-01');
  assert.equal(nextRepeat('2026-12-01', ''), null);
});

test('quick add parses job, phase, estimate, date and priority', () => {
  const targets = [
    { kind: 'job', id: 'mud', words: ['araujo', 'mudroom'] },
    { kind: 'job', id: 'fp', words: ['araujo', 'fireplace'] },
    { kind: 'project', id: 'cnc', words: ['cnc'] },
  ];
  const today = '2026-12-15'; // Tuesday
  const r = parseQuickAdd('Edge-band uppers #mudroom p3 30m tomorrow !1', targets, today);
  assert.equal(r.title, 'Edge-band uppers');
  assert.equal(r.jobId, 'mud');
  assert.equal(r.phase, 3);
  assert.equal(r.estMinutes, 30);
  assert.equal(r.due, '2026-12-16');
  assert.equal(r.priority, 1);
  const r2 = parseQuickAdd('#cnc Surface the spoilboard 1h30m fri', targets, today);
  assert.equal(r2.projectId, 'cnc');
  assert.equal(r2.estMinutes, 90);
  assert.equal(r2.due, '2026-12-18');
  assert.equal(r2.title, 'Surface the spoilboard');
  assert.equal(parseQuickAdd('Call Certainly Wood dec 18', targets, today).due, '2026-12-18');
  assert.equal(parseQuickAdd('Order veneer 1/5', targets, today).due, '2027-01-05');
  assert.equal(parseQuickAdd('#nothing here', targets, today).title, '#nothing here');
});

test('day and duration words', () => {
  assert.equal(parseDay('mon', '2026-12-15'), '2026-12-21');
  assert.equal(parseDay('tue', '2026-12-15'), '2026-12-22'); // same weekday means next week
  assert.equal(parseDay('banana', '2026-12-15'), null);
  assert.equal(parseDuration('1.5h'), 90);
  assert.equal(parseDuration('45min'), 45);
  assert.equal(parseDuration('45'), null);
  assert.equal(parseQuickAdd('Sand 1h 45m doors').estMinutes, 105);
  assert.equal(parseQuickAdd('Sand 1h 45m doors').title, 'Sand doors');
  assert.equal(parseQuickAdd('Cut 3 panels').estMinutes, null);
  assert.equal(span(90), '1 h 30 m');
  assert.equal(span(180), '3 h');
  assert.equal(clockLabel(13 * 60 + 30), '1:30');
});

test('block minutes on their day', () => {
  const start = isoAt('2026-12-15', 8 * 60);
  const end = isoAt('2026-12-15', 24 * 60);
  assert.equal(minuteOn(start, '2026-12-15'), 480);
  assert.equal(minuteOn(end, '2026-12-15'), 1440);
  assert.deepEqual(blockSpan({ date: '2026-12-15', start, end }), { a: 480, b: 1440 });
});

test('finishing steps keep cure gaps and roll to the next working morning', () => {
  const steps = [
    { name: 'Set up', minutes: 30 }, { name: 'Primer', minutes: 60, waitMinutes: 60 }, { name: 'Sand primer', minutes: 60 },
    { name: 'Top coat 1', minutes: 60, waitMinutes: 120 }, { name: 'Top coat 2', minutes: 60 },
  ];
  const r = scheduleSteps(steps, '2026-12-18', 12 * 60, { dayStart: 7 * 60, dayEnd: 17 * 60 });
  assert.deepEqual(r.map((s) => [s.date, s.a]), [
    ['2026-12-18', 720], ['2026-12-18', 750], ['2026-12-18', 870], ['2026-12-18', 930], ['2026-12-21', 420],
  ]);
});

test('Google event ids round-trip and only use a-v and 0-9', () => {
  const id = 'aZ09xYq3Lm0Pq8Rs7Tu6';
  const ev = eventIdFor(id);
  assert.match(ev, /^[0-9a-v]{5,1024}$/);
  assert.equal(blockIdFromEventId(ev), id);
  assert.equal(blockIdFromEventId('abc123'), null);
});

test('block to event and back keeps the hub fields', () => {
  const b = {
    id: 'x1', title: 'Adona – Job 101', cat: 'job', date: '2026-12-15',
    start: isoAt('2026-12-15', 660), end: isoAt('2026-12-15', 840), jobId: 'j1', phase: 3,
    address: '22 Belle Terre Pkwy', notes: '', fixed: true, startClock: true, done: false, allDay: false,
  };
  const ev = blockToEvent(b);
  assert.equal(ev.extendedProperties.private.phase, '3');
  const back = eventToBlock({ ...ev, start: { dateTime: b.start }, end: { dateTime: b.end } });
  assert.equal(differsFromEvent(b, back), false);
  assert.equal(back.jobId, 'j1');
  assert.equal(back.fixed, true);
  const gwen = eventToBlock({ summary: 'Gwen – dentist', start: { date: '2026-12-17' }, end: { date: '2026-12-18' } });
  assert.equal(gwen.allDay, true);
  assert.equal(gwen.date, '2026-12-17');
  assert.equal(gwen.cat, 'pers'); // "dentist" reads as personal
  assert.equal(gwen.catGuess, true);
  assert.equal(back.catGuess, false);
  assert.equal(eventToBlock({ summary: 'Kennedy Space Center', start: { date: '2026-12-17' } }).cat, 'admin');
});

test('category guessed from routine block titles', () => {
  const cases = { 'Read': 'read', 'Stretch/Mindfulness': 'read', 'Row': 'exer', 'Row 5k': 'exer', 'App Development': 'app',
    'Get ready for work': 'pers', 'Lunch': 'pers', 'Email and admin': 'admin', 'Order hardware': null, 'Shop: dust collection': 'shop' };
  for (const [t, cat] of Object.entries(cases)) assert.equal(guessCategory(t), cat, t);
});

test('maps link', () => {
  assert.equal(mapsUrl('22 Belle Terre Pkwy\nPalm Coast'), 'https://www.google.com/maps/dir/?api=1&destination=22%20Belle%20Terre%20Pkwy%20Palm%20Coast');
});

test('timed tasks inside a block: slots, placement and the Google description', () => {
  const b = { id: 'b1', title: 'Adona', date: '2026-12-16', start: isoAt('2026-12-16', 8 * 60), end: isoAt('2026-12-16', 12 * 60 + 30), notes: 'Bring clamps' };
  const sp = blockSpan(b);
  assert.deepEqual(sp, { a: 480, b: 750 });
  // Keith's example: Edgeband 8:00–10:30, then Sand straight after.
  const edge = { title: 'Edgeband panels', slot: placeSlot(sp, [], { atMin: 480, len: 150 }) };
  assert.deepEqual(edge.slot, { a: 0, b: 150 });
  const sand = { title: 'Sand panels', done: true, slot: placeSlot(sp, [edge], { len: 120 }) };
  assert.deepEqual(sand.slot, { a: 150, b: 270 });
  assert.deepEqual(taskSlot(sand, sp), { a: 630, b: 750 });
  // Full block: no room for another; a drop near the end snaps inside.
  assert.equal(placeSlot(sp, [edge, sand], { len: 60 }), null);
  assert.deepEqual(placeSlot(sp, [], { atMin: 748, len: 60 }), { a: 255, b: 270 });
  // The slot moves with the block (offsets), and is cut if the block shrinks.
  assert.deepEqual(taskSlot(sand, { a: 540, b: 700 }), { a: 690, b: 700 });
  assert.equal(taskSlot({ title: 'x' }, sp), null);
  // Google gets the tasks under the notes; pulling back keeps only the notes.
  const ev = blockToEvent(b, { tasks: [edge, sand] });
  assert.match(ev.description, /^Bring clamps\n\n— Tasks in this block —\n☐ 8:00–10:30 Edgeband panels\n☑ 10:30–12:30 Sand panels$/);
  assert.equal(stripTasks(ev.description), 'Bring clamps');
  assert.equal(eventToBlock({ ...ev, start: { dateTime: b.start }, end: { dateTime: b.end } }).notes, 'Bring clamps');
  assert.equal(blockToEvent({ ...b, notes: '' }, { tasks: [] }).description, '');
});

test('hub events carry no Google reminders', () => {
  const ev = blockToEvent({ id: 'b1', title: 'Email and admin', date: '2026-12-17', start: isoAt('2026-12-17', 450), end: isoAt('2026-12-17', 480) });
  assert.deepEqual(ev.reminders, { useDefault: false, overrides: [] });
});

test('tasks picked for a time block go one after the other, with time to change over when there is room', () => {
  const at = null;
  // 8:00-11:30 with 1.5 h and 2 h: a full block, no gap.
  assert.deepEqual(layoutTasks(210, [{ len: 90, at }, { len: 120, at }]), [{ a: 0, b: 90 }, { a: 90, b: 210 }]);
  assert.deepEqual(layoutTasks(240, [{ len: 90, at }, { len: 120, at }]), [{ a: 0, b: 90 }, { a: 105, b: 225 }]);
  assert.deepEqual(layoutTasks(220, [{ len: 90, at }, { len: 120, at }]), [{ a: 0, b: 90 }, { a: 100, b: 220 }]);
  assert.equal(layoutTasks(200, [{ len: 90, at }, { len: 120, at }]), null);
  assert.deepEqual(layoutTasks(60, []), []);
});

test('a picked task keeps the time it was dragged to, unless it no longer fits', () => {
  assert.deepEqual(layoutTasks(240, [{ len: 60, at: 30 }, { len: 60, at: 180 }]), [{ a: 30, b: 90 }, { a: 180, b: 240 }]);
  assert.deepEqual(layoutTasks(240, [{ len: 60, at: 30 }, { len: 90, at: 180 }]), [{ a: 0, b: 60 }, { a: 75, b: 165 }]);
});

test('"too many requests" from Google is not the same as "you may not change this event"', () => {
  const body = (reason) => ({ error: { errors: [{ reason }] } });
  assert.ok(isRateLimit(429, null));
  assert.ok(isRateLimit(403, body('rateLimitExceeded')));
  assert.ok(isRateLimit(403, body('userRateLimitExceeded')));
  assert.ok(isRateLimit(403, body('quotaExceeded')));
  assert.ok(!isRateLimit(403, body('forbiddenForNonOrganizer')));
  assert.ok(!isRateLimit(403, null));
  assert.ok(!isRateLimit(404, body('notFound')));
  assert.ok(isHubEvent({}));
  assert.ok(isHubEvent({ gId: eventIdFor('abc') }));
  assert.ok(!isHubEvent({ gId: '7kq3invite' }));
});

test('a task in several blocks is ticked in each on its own', () => {
  const t = { id: 't', title: 'Mill lumber', done: false, slot: { a: 0, b: 60 } };
  assert.equal(doneIn(t, { doneTasks: ['t'] }), true);
  assert.equal(doneIn(t, { doneTasks: ['x'] }), false);
  assert.equal(doneIn(t, {}), false);
  assert.equal(doneIn(t, null), false);
  assert.equal(doneIn({ ...t, done: true }, { doneTasks: [] }), true); // the whole task is done
  assert.equal(doneIn(t, { done: true }), true); // marked done before ticks were kept per block
  assert.equal(doneIn(t, { done: true, doneTasks: ['x'] }), false); // put in afterwards
  const b = { id: 'b', start: isoAt('2026-12-31', 630), end: isoAt('2026-12-31', 750), date: '2026-12-31' };
  assert.match(blockToEvent({ ...b, doneTasks: ['t'] }, { tasks: [t] }).description, /☑ 10:30–11:30 Mill lumber/);
  assert.match(blockToEvent(b, { tasks: [t] }).description, /☐ 10:30–11:30 Mill lumber/);
});
