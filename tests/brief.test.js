process.env.TZ = 'America/New_York';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief, briefText, briefHtml, isTravel, BRIEF_COLLECTIONS } from '../app/js/lib/brief.js';

const NOW = new Date('2026-12-30T09:00:00Z'); // 4:00 am Eastern
const at = (d, t) => new Date(`${d}T${t}:00`).toISOString();
const block = (id, date, a, b, x = {}) => ({ id, title: id, date, start: at(date, a), end: at(date, b), cat: 'job', ...x });
const task = (id, x = {}) => ({ id, title: id, priority: 4, done: false, createdAt: '2026-12-01T12:00:00Z', todo: x.jobId ? null : true, ...x });
const none = () => Object.fromEntries(BRIEF_COLLECTIONS.map((k) => [k, []]));
const make = (x = {}, o = {}) => buildBrief({ ...none(), ...x }, { now: NOW, ...o });
const part = (b, section, title) => b.sections.find((s) => s.title === section).parts.find((p) => p.title === title);
const names = (p) => p.items.map((i) => i.title);
const field = (it, k) => it.fields.find(([n]) => n === k)?.[1];
const jobs = [{ id: 'j', name: 'Mudroom', clientId: 'c', status: 'in-progress', phases: [{ n: 1, name: 'Boxes', on: true, steps: ['Cut', 'Glue'] }], plan: { start: '2026-12-01', end: '2027-01-04' } }];
const clients = [{ id: 'c', name: 'Araujo', siteCard: { gate: '4410' } }];
const TODAY = "TODAY'S SCHEDULE"; const WEEK = 'SEVEN-DAY LOOKAHEAD'; const LOOSE = 'UNSCHEDULED REMINDERS';

test('the subject and date are the Eastern day, in winter and summer', () => {
  assert.equal(make().subject, 'Syzygy Hub — Daily Brief — 2026-12-30');
  assert.match(briefText(make()), /Generated: Dec 30, 2026, 4:00 AM EST \(2026-12-30T09:00:00\.000Z\)/);
  assert.match(briefText(buildBrief(none(), { now: new Date('2027-07-01T08:00:00Z') })), /Jul 1, 2027, 4:00 AM EDT/);
  assert.equal(buildBrief(none(), { now: new Date('2027-01-01T03:00:00Z') }).date, '2026-12-31');
});

test('an empty hub says NO RECORDS everywhere, never unavailable', () => {
  const b = make();
  const all = b.sections.flatMap((s) => s.parts);
  assert.deepEqual(new Set(all.map((p) => p.state)), new Set(['empty', 'untracked']));
  assert.match(briefText(b), /Data check: complete/);
});

test('a list that could not be read is unavailable, not empty, and the rest still works', () => {
  const b = make({ deliveries: null, tasks: [task('Call', { due: '2026-12-28' })] });
  assert.equal(part(b, TODAY, 'Expected deliveries').state, 'missing');
  assert.equal(part(b, 'OVERDUE TASKS', 'Overdue tasks').state, 'ok');
  assert.match(briefText(b), /INCOMPLETE\. Could not read: deliveries/);
  const t = make({ tasks: null, jobs, clients, blocks: [block('B', '2026-12-30', '08:00', '09:00', { jobId: 'j' })] });
  assert.equal(field(part(t, TODAY, 'Time blocks').items[0], 'Tasks'), 'DATA UNAVAILABLE');
  assert.equal(part(t, 'RECENTLY COMPLETED TASKS', 'Completed tasks').state, 'missing');
  for (const k of BRIEF_COLLECTIONS) assert.ok(briefText(make({ jobs, clients, [k]: null })).includes('INCOMPLETE'));
});

test('today: blocks in order with their tasks and times, deleted ones left out', () => {
  const b = make({ jobs, clients,
    blocks: [block('Late', '2026-12-30', '13:00', '14:00'), block('Early', '2026-12-30', '08:00', '10:00', { jobId: 'j', phase: 1, also: [{ taskId: 'two', slot: { a: 60, b: 90 } }] }), block('Gone', '2026-12-30', '11:00', '12:00', { deleted: true }), block('Tomorrow', '2026-12-31', '08:00', '09:00')],
    tasks: [task('one', { jobId: 'j', phase: 1, blockId: 'Early', slot: { a: 0, b: 45 }, due: '2026-12-30', priority: 1 }), task('two')] });
  const p = part(b, TODAY, 'Time blocks');
  assert.deepEqual(names(p), ['8:00 am to 10:00 am: Early', '1:00 pm to 2:00 pm: Late']);
  assert.deepEqual(p.items[0].children.map((c) => [c.title, field(c, 'Time'), field(c, 'Priority')]), [['one', '8:00 am to 8:45 am', 'P1'], ['two', '9:00 am to 9:30 am', 'P4']]);
  assert.equal(field(p.items[0], 'Project'), 'Araujo · Mudroom');
  assert.equal(part(b, TODAY, 'Date-only tasks').state, 'empty'); // it has a time today
});

test('appointments, travel and deliveries are told apart', () => {
  const b = make({ jobs, clients, deliveries: [{ id: 'd', what: 'Plywood', date: '2026-12-30', blockId: 'Unload' }, { id: 'l', what: 'Hinges', date: '2026-12-28' }, { id: 'n', what: 'Glue', date: '2026-12-29', done: true, deliveredOn: '2026-12-29' }],
    blocks: [block('Meet Feld', '2026-12-30', '08:00', '09:00', { fixed: true, cat: 'design', address: '1 Main St' }), block('Install', '2026-12-31', '08:00', '09:00', { jobId: 'j', address: '2 Oak St' }), block('Drive to Feld', '2026-12-30', '07:30', '08:00'), block('Unload', '2027-01-02', '09:00', '10:00', { fixed: true, deliveryId: 'd' }), block('Haircut', '2027-01-02', '11:00', '12:00', { fixed: true, cat: 'pers' })] });
  assert.deepEqual(names(part(b, TODAY, 'Customer appointments')), ['8:00 am to 9:00 am: Meet Feld']);
  assert.deepEqual(names(part(b, TODAY, 'Travel blocks')), ['7:30 am to 8:00 am: Drive to Feld']);
  assert.deepEqual(names(part(b, TODAY, 'Late deliveries')), ['Hinges']);
  assert.equal(part(b, TODAY, 'Expected deliveries').state, 'empty');
  assert.deepEqual(names(part(b, WEEK, 'Expected deliveries')), ['Plywood']); // the day of its unloading time
  assert.deepEqual(names(part(b, WEEK, 'Customer appointments')), ['2026-12-31 (Thu), 8:00 am to 9:00 am: Install']);
  assert.deepEqual(names(part(b, WEEK, 'Other fixed or all-day events')), ['2027-01-02 (Sat), 11:00 am to 12:00 pm: Haircut']);
  assert.deepEqual(['Travel home', 'Drive to Bunnell', 'Google Drive cleanup', 'Replace hard drive'].map(isTravel), [true, true, false, false]);
});

test('overdue tasks give the first due date, through carried-over copies', () => {
  const b = make({ jobs, clients, tasks: [
    task('a', { title: 'Sand', jobId: 'j', due: '2026-12-22', carriedTo: '2026-12-23' }), task('b', { title: 'Sand', jobId: 'j', due: '2026-12-23', carriedFrom: 'a', carriedTo: '2026-12-29' }),
    task('c', { title: 'Sand', jobId: 'j', due: '2026-12-29', carriedFrom: 'b', priority: 2 }), task('today', { due: '2026-12-30' }), task('done', { due: '2026-12-01', done: true })] });
  const p = part(b, 'OVERDUE TASKS', 'Overdue tasks');
  assert.equal(p.items.length, 1);
  assert.deepEqual([field(p.items[0], 'Original due'), field(p.items[0], 'Due now'), field(p.items[0], 'Days overdue'), field(p.items[0], 'Priority'), field(p.items[0], 'Project')], ['2026-12-22 (Tue)', '2026-12-29 (Tue)', '8', 'P2', 'Araujo · Mudroom']);
  assert.deepEqual(names(part(b, TODAY, 'Date-only tasks')), ['today']);
});

test('completed since the last report, or in the last day when there was none', () => {
  const tasks = [task('new', { done: true, doneAt: '2026-12-29T20:00:00Z' }), task('older', { done: true, doneAt: '2026-12-28T20:00:00Z' })];
  assert.deepEqual(names(part(make({ tasks }), 'RECENTLY COMPLETED TASKS', 'Completed tasks')), ['new']);
  assert.deepEqual(names(part(make({ tasks }, { since: new Date('2026-12-28T09:00:00Z') }), 'RECENTLY COMPLETED TASKS', 'Completed tasks')), ['older', 'new']);
});

test('the lookahead is the seven days after today', () => {
  const b = make({ jobs: [...jobs, { id: 'k', name: 'Later', status: 'design', phases: [], plan: { start: '2027-01-06', end: '2027-01-07' } }], tasks: [task('in', { due: '2027-01-06' }), task('out', { due: '2027-01-07' })] });
  assert.deepEqual(names(part(b, WEEK, 'Tasks due')), ['in']);
  assert.deepEqual(part(b, WEEK, 'Project deadlines').items.map((i) => field(i, 'Scheduled finish')), ['2027-01-04 (Mon)']);
  assert.deepEqual(names(part(b, WEEK, 'Projects and phases starting or finishing')), ['2027-01-06 (Wed): Project starts']);
});

test('unscheduled: no due date and no time still to come. Ideas are only counted', () => {
  const b = make({ jobs, clients, settings: [{ id: 'main', projects: [{ id: 'l', name: 'CNC ideas' }] }], blocks: [block('Past', '2026-12-29', '08:00', '09:00'), block('Next', '2026-12-31', '08:00', '09:00')],
    tasks: [task('loose', { priority: 2 }), task('missed', { blockId: 'Past' }), task('booked', { blockId: 'Next' }), task('dated', { due: '2027-02-01' }), task('idea', { projectId: 'l', todo: false }), task('work', { jobId: 'j', phase: 1 })] });
  const p = part(b, LOOSE, 'To-Do tasks');
  assert.deepEqual(names(p), ['loose', 'missed']);
  assert.match(field(p.items[1], 'Last planned'), /2026-12-29/);
  assert.deepEqual(names(part(b, LOOSE, 'Project tasks')), ['work']);
  assert.deepEqual(part(b, LOOSE, 'Idea lists').items, [{ title: 'CNC ideas', fields: [['Ideas', '1']] }]);
});

test('project status, quotes, orders and what waits for what', () => {
  const b = make({ clients, items: [{ id: 'i', name: 'Maple', unit: 'sh' }], purchaseOrders: [{ id: 'p', status: 'part', number: 'PO-1', supplier: 'Wood Co', orderedAt: '2026-12-20', lines: [{ itemId: 'i', qty: 10, received: 4 }] }, { id: 'r', status: 'received', lines: [] }],
    jobs: [...jobs, { id: 'q', name: 'Pantry', clientId: 'c', status: 'quoted', quoteCents: 840000 }, { id: 'n', name: 'Next', clientId: 'c', status: 'production', plan: { after: 'j' } }, { id: 'x', name: 'Old', status: 'closed' }] });
  assert.deepEqual(names(part(b, 'PROJECT STATUS', 'Active projects')), ['Araujo · Mudroom', 'Araujo · Next']);
  assert.equal(field(part(b, 'PROJECT STATUS', 'Active projects').items[0], 'Template steps not made into tasks'), '2');
  assert.deepEqual(names(part(b, 'PROJECT STATUS', 'Outstanding quotes and customer decisions')), ['Araujo · Pantry']);
  assert.equal(field(part(b, 'PROJECT STATUS', 'Outstanding supplier orders').items[0], 'Still to come'), '6 sh Maple');
  assert.deepEqual(names(part(b, 'PROJECT STATUS', 'Projects waiting for another project')), ['Araujo · Next']);
  const text = briefText(b);
  assert.ok(!text.includes('8,400') && !text.includes('4410')); // no money, no gate codes
});

test('odd records never stop the email, and HTML is escaped', () => {
  const b = make({ jobs: [{ id: 'j', status: 'in-progress' }, { id: 'k', name: null, status: 'quoted' }], tasks: [{ id: 't' }, task('<b>x</b>', { jobId: 'gone', due: '2026-12-01' })], blocks: [{ id: 'b', date: '2026-12-30' }, block('B', '2026-12-30', '08:00', '09:00', { jobId: 'gone', title: '' })], deliveries: [{ id: 'd' }], purchaseOrders: [{ id: 'p', status: 'ordered' }] });
  assert.ok(briefText(b).includes('END OF REPORT'));
  assert.ok(b.sections.flatMap((s) => s.parts).every((p) => p.state !== 'missing'));
  assert.ok(briefHtml(b).includes('&lt;b&gt;x&lt;/b&gt;') && !briefHtml(b).includes('<b>x</b>'));
});

test('a task ticked in one of its blocks is done there and still open in the next', () => {
  const b = make({ jobs, clients, tasks: [task('mill', { jobId: 'j', phase: 1, blockId: 'A' })],
    blocks: [block('A', '2026-12-30', '08:00', '10:00', { jobId: 'j', doneTasks: ['mill'] }), block('B', '2026-12-30', '11:00', '12:00', { jobId: 'j', also: [{ taskId: 'mill', slot: null }] })] });
  const [x, y] = part(b, TODAY, 'Time blocks').items;
  assert.match(field(x.children[0], 'Status'), /^done in this time block/);
  assert.equal(field(x, 'Status'), 'marked done');
  assert.equal(field(y.children[0], 'Status'), 'to do');
  assert.equal(field(y, 'Status'), undefined);
});
