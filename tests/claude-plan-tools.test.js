// Ask Claude with deliveries, tasks and time blocks, against the real store and planner: what the tools
// read, what a card says, and what approving it writes. Only the network and the database are stand-ins.
process.env.TZ = 'America/New_York';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T05:12:00-05:00') }); // a Thursday
globalThis.window = Object.assign(new EventTarget(), {});
globalThis.location = { hash: '#/today' };
if (!globalThis.navigator) globalThis.navigator = { onLine: true };

const store = await import('../app/js/data/store.js');
const planner = await import('../app/js/data/planner.js');
const claude = await import('../app/js/data/claude.js');

const phases = [{ n: 1, name: 'Preliminaries', on: true, billable: false, steps: [] }, { n: 2, name: 'Cabinet boxes', on: true, billable: true, steps: ['Cut parts', 'Edgeband'] }, { n: 3, name: 'Doors', on: false, steps: [] }];
const iso = (date, time) => new Date(`${date}T${time}:00-05:00`).toISOString();
const SEED = () => ({
  settings: { main: {} },
  clients: { c1: { name: 'Nikki Smith' } },
  jobs: { j1: { clientId: 'c1', name: 'Bedroom Built-In', status: 'production', phases }, j2: { clientId: 'c1', name: 'Pantry', status: 'quoted', phases }, j3: { clientId: 'c1', name: 'Old desk', status: 'closed', phases: [] } },
  purchaseOrders: { po1: { number: 'PO-0050', supplier: 'Hafele', status: 'ordered', lines: [] } },
  tasks: {
    t1: { title: 'Cut parts', jobId: 'j1', phase: 2, estMinutes: 120, done: false, order: 1, createdAt: '2026-12-01T12:00:00Z' },
    t2: { title: 'Call Roberts', jobId: null, todo: true, priority: 2, due: '2027-01-08', estMinutes: 15, done: false, order: 2, createdAt: '2026-12-02T12:00:00Z' },
    t3: { title: 'Jig for shelves', jobId: null, todo: false, projectId: 'workshop', done: false, order: 3, createdAt: '2026-12-03T12:00:00Z' },
    t4: { title: 'Send invoice', jobId: null, todo: true, done: true, doneAt: '2026-12-30T15:00:00Z', order: 4 },
  },
  blocks: { b1: { title: 'Email and Admin', cat: 'admin', activityId: 'email-and-admin', date: '2027-01-04', start: iso('2027-01-04', '08:00'), end: iso('2027-01-04', '09:00') } },
  deliveries: { d1: { what: 'Maple plywood', date: '2026-12-30', carrier: 'local', merchant: 'Florida Southern Plywood', tracking: '', done: false }, d2: { what: 'Hinges', date: '2027-01-05', carrier: 'fedex', merchant: 'Hafele', tracking: '3875 6765 0001', done: false } },
});
let data = {};
const subs = new Map();
const docs = (c) => Object.entries(data[c] || {}).map(([id, d]) => ({ id, ...structuredClone(d) }));
const emit = (c) => subs.get(c)?.(docs(c), {});
store.setBackend({
  projectId: 'test', idToken: async () => 'x',
  subscribe(c, cb) { subs.set(c, cb); cb(docs(c), {}); return () => {}; },
  async commit(ops) {
    for (const o of ops) {
      data[o.coll] ||= {};
      if (o.type === 'delete') delete data[o.coll][o.id];
      else data[o.coll][o.id] = { ...(o.type === 'merge' ? data[o.coll][o.id] : {}), ...structuredClone(o.data) };
    }
    new Set(ops.map((o) => o.coll)).forEach(emit);
  },
});
const reset = () => { data = SEED(); store.startSync({}); claude.newChat(); };

/** Claude, scripted: it makes these tool calls, then says "ok". Returns the tool results it was sent. */
async function turn(...calls) {
  const sent = [];
  globalThis.fetch = async (url, { body }) => {
    sent.push(JSON.parse(body).data);
    const content = sent.length === 1 ? calls.map(([name, input], i) => ({ type: 'tool_use', id: `u${i}`, name, input })) : [{ type: 'text', text: 'ok' }];
    return { status: 200, json: async () => ({ result: { content, stop_reason: sent.length === 1 ? 'tool_use' : 'end_turn' } }) };
  };
  await claude.ask('go');
  return { results: sent[1].messages.at(-1).content, asked: sent[0] };
}
const read = async (name, input = {}) => JSON.parse((await turn([name, input])).results[0].content);
const cards = () => claude.getState().view.filter((v) => v.kind === 'proposal');
async function propose(name, input) {
  const { results } = await turn([name, input]);
  assert.ok(!results[0].is_error, results[0].content);
  return cards().at(-1);
}
const refused = async (name, input, why) => {
  const n = cards().length;
  const { results } = await turn([name, input]);
  assert.ok(results[0].is_error);
  assert.match(results[0].content, why);
  assert.equal(cards().length, n);
};
const settled = () => new Promise((r) => { setImmediate(r); });
const all = (c) => Object.values(data[c] || {});

test('every message tells Claude the day and time, and it fits the helper\'s limit on tools', async () => {
  reset();
  const { asked } = await turn(['hub_overview', {}]);
  assert.match(asked.messages[0].content[0].text, /^\(Now: Thursday 2026-12-31, 5:12\sAM\. Keith is on the today screen\.\)/);
  assert.ok(asked.tools.length <= 40);
});

test('five FedEx numbers from Hafele: one card, one undo, nothing written before Approve', async () => {
  reset();
  const numbers = ['387567657374', '387567764770', '387568013000', '387568119089', '387568225076'];
  const v = await propose('propose_deliveries', { deliveries: numbers.map((tracking, i) => ({ what: `Hafele order, box ${i + 1} of 5`, date: '2027-01-04', tracking, from: 'Hafele' })) });
  assert.equal(v.p.title, 'Add 5 deliveries');
  assert.equal(v.p.lines[0], 'Hafele order, box 1 of 5 · expected Mon, Jan 4, 2027 · FedEx · Hafele · 387567657374');
  assert.equal(all('deliveries').length, 2);
  claude.approve(v); await settled();
  const added = all('deliveries').filter((d) => numbers.includes(d.tracking));
  assert.equal(added.length, 5);
  assert.ok(added.every((d) => d.carrier === 'fedex' && d.merchant === 'Hafele' && !d.done && d.blockId === null));
  assert.equal(all('blocks').length, 1);
  store.undo(); await settled();
  assert.equal(all('deliveries').length, 2);
});

test('deliveries: duplicates, links and bad days are refused; unloading finds free time after 8', async () => {
  reset();
  const one = (extra) => ({ deliveries: [{ what: 'Box', date: '2027-01-04', ...extra }] });
  await refused('propose_deliveries', one({ tracking: '387567650001' }), /already on "Hinges", expected Tue, Jan 5, 2027/);
  await refused('propose_deliveries', one({ tracking: 'https://www.fedex.com/fedextrack/?trknbr=1' }), /number only/);
  await refused('propose_deliveries', one({ date: '2026-01-04' }), /check the year/);
  await refused('propose_deliveries', one({ date: '2027-02-30' }), /real date/);
  await refused('propose_deliveries', { deliveries: [{ what: 'Box' }] }, /real date/);
  await refused('propose_deliveries', one({ poId: 'nope' }), /No purchase order/);
  const v = await propose('propose_deliveries', { deliveries: [{ what: 'Plywood', date: '2027-01-04', poId: 'po1', unload: { minutes: 30 } }, { what: 'Lumber', date: '2027-01-04', unload: { minutes: 45 } }] });
  assert.match(v.p.lines[0], /Hafele · PO-0050 · unload 9:00 am, 30 m \(overhead\)/);
  assert.match(v.p.lines[1], /unload 9:30 am, 45 m/);
  claude.approve(v); await settled();
  const d = all('deliveries').find((x) => x.what === 'Plywood');
  assert.equal(data.blocks[d.blockId].activityId, 'deliveries');
  assert.equal(data.blocks[d.blockId].start, iso('2027-01-04', '09:00'));
  assert.ok(store.activity('deliveries'));
});

test('a card that no longer holds when it\'s approved writes nothing', async () => {
  reset();
  const input = { deliveries: [{ what: 'Box', date: '2027-01-04', tracking: '387567657374' }] };
  const a = await propose('propose_deliveries', input); const b = await propose('propose_deliveries', input);
  claude.approve(a); await settled();
  assert.throws(() => claude.approve(b), /already on "Box"/);
  assert.equal(b.status, 'pending');
  assert.equal(all('deliveries').length, 3);
});

test('find_deliveries, find_tasks and calendar', async () => {
  reset();
  const d = await read('find_deliveries');
  assert.deepEqual(d.deliveries.map((x) => [x.what, x.expected, !!x.late]), [['Maple plywood', '2026-12-30', true], ['Hinges', '2027-01-05', false]]);
  assert.equal((await read('find_deliveries', { text: 'hafele' })).total, 1);
  const t = await read('find_tasks');
  assert.deepEqual(t.tasks.map((x) => x.title), ['Cut parts', 'Edgeband', 'Cut parts', 'Edgeband', 'Call Roberts', 'Jig for shelves']);
  assert.equal(t.tasks[0].taskId, 't1');
  assert.equal(t.tasks[1].taskId, undefined);
  assert.deepEqual((await read('find_tasks', { where: 'todo' })).tasks.map((x) => [x.title, x.priority, x.due]), [['Call Roberts', 2, '2027-01-08']]);
  assert.deepEqual((await read('find_tasks', { where: 'ideas' })).tasks.map((x) => x.title), ['Jig for shelves']);
  assert.deepEqual((await read('find_tasks', { completedSince: '2026-12-28' })).completed.map((x) => x.title), ['Send invoice']);
  const c = await read('calendar', { from: '2027-01-03', to: '2027-01-04' });
  assert.deepEqual(c.days.map((x) => x.workingDay), [false, true]);
  assert.deepEqual([c.days[1].blocks[0].start, c.days[1].blocks[0].activity], ['08:00', 'Email and Admin']);
  assert.deepEqual(c.days[1].free, ['04:00 to 08:00', '09:00 to 17:00']);
});

test('tasks go to a job, To-Do or an idea list, in one undo step', async () => {
  reset();
  const v = await propose('propose_tasks', { tasks: [{ title: 'Order slides', jobId: 'j1', phase: 1, minutes: 20 }, { title: 'Renew insurance', due: '2027-01-15', priority: 1 }, { title: 'French cleat wall', listId: 'workshop' }] });
  assert.deepEqual(v.p.lines, ['Order slides · Smith · Bedroom Built-In · Preliminaries · 20 m', 'Renew insurance · To-Do · P1 · due Fri, Jan 15, 2027', 'French cleat wall · an idea in Workshop and jigs']);
  claude.approve(v); await settled();
  const by = (title) => all('tasks').find((t) => t.title === title);
  assert.deepEqual([by('Order slides').jobId, by('Order slides').phase, by('Order slides').estMinutes], ['j1', 1, 20]);
  assert.deepEqual([by('Renew insurance').todo, by('Renew insurance').due, by('Renew insurance').priority], [true, '2027-01-15', 1]);
  assert.deepEqual([by('French cleat wall').todo, by('French cleat wall').projectId], [false, 'workshop']);
  store.undo(); await settled();
  assert.equal(all('tasks').length, 4);
  await refused('propose_tasks', { tasks: [{ title: 'call roberts' }] }, /already an open task/);
  await refused('propose_tasks', { tasks: [{ title: 'Edgeband', jobId: 'j1', phase: 2 }] }, /already an open task on Bedroom/);
  await refused('propose_tasks', { tasks: [{ title: 'x', jobId: 'j1', phase: 3 }] }, /no phase 3 in use/);
  await refused('propose_tasks', { tasks: [{ title: 'x', jobId: 'j3' }] }, /Complete/);
  await refused('propose_tasks', { tasks: [{ title: 'x', due: '2026-01-15' }] }, /check the year/);
});

test('a job\'s block: its tasks get their time, an overlap is pointed out', async () => {
  reset();
  const v = await propose('propose_time_block', { date: '2027-01-04', start: '08:30', minutes: 180, jobId: 'j1', phase: 2, tasks: [{ taskId: 't1', minutes: 120 }, { title: 'edgeband', minutes: 30 }] });
  assert.match(v.p.note, /Overlaps Email and Admin \(8:00 am to 9:00 am\)/);
  assert.match(claude.getState().messages.at(-2).content[0].content, /Overlaps Email and Admin/);
  assert.equal(v.p.lines[1], '8:30 am to 11:30 am (3 h)');
  claude.approve(v); await settled();
  const [id, b] = Object.entries(data.blocks).find(([, x]) => x.jobId === 'j1');
  assert.deepEqual([b.title, b.phase, b.cat, b.start], ['Bedroom Built-In', 2, 'job', iso('2027-01-04', '08:30')]);
  assert.deepEqual(store.tasksInBlock(id).map((t) => [t.title, t.slot]), [['Cut parts', { a: 0, b: 120 }], ['Edgeband', { a: 135, b: 165 }]]);
  await refused('propose_time_block', { date: '2027-01-05', start: '08:00', minutes: 60, jobId: 'j2' }, /Estimate Submitted/);
  await refused('propose_time_block', { date: '2027-01-05', start: '08:00', minutes: 60, jobId: 'j1', phase: 2, tasks: [{ taskId: 't1', minutes: 90 }] }, /need 90 minutes/);
  await refused('propose_time_block', { date: '2026-01-05', start: '08:00', minutes: 60, jobId: 'j1' }, /check the year/);
  await refused('propose_time_block', { date: '2027-01-05', start: '8am', minutes: 60, jobId: 'j1' }, /24-hour/);
});

test('an activity\'s block mixes jobs and To-Do, and a new To-Do in it gets no deadline', async () => {
  reset();
  const v = await propose('propose_time_block', { date: '2027-01-05', start: '13:00', minutes: 60, activity: 'email and admin', tasks: [{ taskId: 't2' }, { title: 'Order blades', minutes: 10 }] });
  claude.approve(v); await settled();
  const t = all('tasks').find((x) => x.title === 'Order blades');
  assert.deepEqual([t.todo, t.due, t.jobId], [true, null, null]);
  assert.equal(data.tasks.t2.due, '2027-01-08');
  assert.equal(data.blocks[t.blockId].activityId, 'email-and-admin');
  await refused('propose_time_block', { date: '2027-01-05', start: '13:00', minutes: 60, activity: 'Fishing' }, /No activity "Fishing"/);
});

test('a block that repeats, and one for a single new task', async () => {
  reset();
  const v = await propose('propose_time_block', { date: '2027-01-04', start: '08:15', minutes: 15, activity: 'email-and-admin', repeat: { kind: 'weekdays', until: '2027-01-08' } });
  assert.equal(v.p.lines[0], 'Monday to Friday, 5 days from Mon, Jan 4, 2027 to Fri, Jan 8, 2027');
  assert.match(v.p.note, /on Mon, Jan 4, 2027\.$/);
  claude.approve(v); await settled();
  assert.equal(all('blocks').length, 6);
  store.undo(); await settled();
  assert.equal(all('blocks').length, 1);
  const one = await propose('propose_time_block', { date: '2027-01-06', start: '14:00', minutes: 45, tasks: [{ title: 'Dentist' }], fixed: true });
  claude.approve(one); await settled();
  const t = all('tasks').find((x) => x.title === 'Dentist');
  const b = data.blocks[t.blockId];
  assert.deepEqual([t.due, t.todo, b.fixed, b.title, planner.sittings(store.tasks().find((x) => x.title === 'Dentist'))[0].minutes], [null, true, true, 'Dentist', 45]);
});
