// Ask Claude tools: `npm test`. A fake store stands in for the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, READ_TOOLS, PROPOSE_TOOLS, runReadTool, buildProposal, isProposal } from '../app/js/lib/claude-tools.js';
import { jobActuals } from '../app/js/lib/profit.js';
import { DEFAULT_SETTINGS, templateFor } from '../app/js/data/template.js';

const NOW = Date.parse('2026-12-17T18:00:00Z');

function fakeDb(extra = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(extra.settings || {}) };
  const clients = [{ id: 'c1', name: 'Smith', address: '1 Oak St\nOxford, MS 38655' }, { id: 'c2', name: 'Araujo', address: '' }];
  const jobs = [
    { id: 'j1', clientId: 'c1', name: 'Smith mudroom', type: 'Built-ins', status: 'closed', startDate: '2026-03-01', endDate: '2026-04-10', quoteCents: 900000, materialsEstimateCents: 150000,
      phases: [{ n: 0, name: 'Lead and design', on: true, billable: false, estMinutes: 300 }, { n: 2, name: 'Cabinet boxes', on: true, billable: true, estMinutes: 1200 }, { n: 10, name: 'Finishing', on: true, billable: true, estMinutes: 600 }] },
    { id: 'j2', clientId: 'c2', name: 'Araujo vanity', type: 'Vanity', status: 'in-progress', startDate: '2026-11-20', quoteCents: null, phases: [] },
    { id: 'j3', clientId: 'c1', name: 'Smith shelves', type: 'Floating shelves', status: 'closed', startDate: '2019-02-01', endDate: '2019-02-20', quoteCents: 120000, legacy: { ownerMinutes: 600, materialsCents: 30000 }, phases: [] },
  ];
  const entries = [
    { id: 't1', jobId: 'j1', phase: 2, date: '2026-03-10', minutes: 1500 },
    { id: 't2', jobId: 'j1', phase: 10, date: '2026-04-02', minutes: 540 },
    { id: 't3', jobId: null, overhead: 'shallow-work', aboutJobId: 'j1', date: '2026-02-20', minutes: 240 },
    { id: 't4', jobId: null, overhead: 'app-development', date: '2026-03-11', minutes: 600 },
    { id: 't5', jobId: 'j2', phase: null, date: '2026-12-01', minutes: 120 },
  ];
  const moves = [{ id: 'm1', kind: 'pull', itemId: 'i1', jobId: 'j1', qty: -5, unitCostCents: 7000, at: '2026-03-05T12:00:00Z', unit: 'sh', itemName: '3/4" maple plywood' }];
  const costs = [{ id: 'k1', jobId: 'j1', vendor: 'Roberts Refinishing', amountCents: 40000, date: '2026-04-01' }];
  const items = [
    { id: 'i1', name: '3/4" maple plywood, A1', code: 'SG 0013', supplierCode: 'MPL-34-A1', supplier: 'Certainly Wood', category: 'wood', unit: 'sh', onHand: 2, lowAt: 4, avgCostCents: 7000, lastPriceCents: 6840, lastPurchaseAt: '2026-11-30' },
    { id: 'i2', name: 'Pure White pigmented lacquer', supplier: 'Sherwin-Williams', category: 'finishes', unit: 'gal', onHand: 3, avgCostCents: 9500, lastPurchaseAt: '2025-01-10' },
    { id: 'i3', name: 'Old hinge', category: 'hardware', unit: 'ea', onHand: 0, archived: true },
  ];
  const pos = [{ id: 'po1', status: 'ordered', number: 'PO-0047', supplier: 'Certainly Wood', lines: [{ itemId: 'i1', qty: 10, poPriceCents: 6840, received: 0 }] }];
  const byJob = (list, id) => list.filter((x) => x.jobId === id);
  const db = {
    settings: () => settings,
    jobs: () => jobs, job: (id) => jobs.find((j) => j.id === id) || null,
    clients: () => clients, client: (id) => clients.find((c) => c.id === id) || null,
    jobsForClient: (id) => jobs.filter((j) => j.clientId === id),
    timeEntries: () => entries, entriesForJob: (id) => byJob(entries, id),
    leadEntriesFor: (id) => entries.filter((t) => !t.jobId && t.aboutJobId === id),
    movesForJob: (id) => byJob(moves, id), costsForJob: (id) => byJob(costs, id),
    items: () => items, item: (id) => items.find((i) => i.id === id) || null,
    movesForItem: (id) => moves.filter((m) => m.itemId === id),
    purchaseOrders: () => pos, purchaseOrder: (id) => pos.find((p) => p.id === id) || null,
    tasksForJob: () => [{ title: 'Order hinges', done: false }, { title: 'Done thing', done: true }],
  };
  db.actualsFor = (j) => jobActuals(j, { timeEntries: db.entriesForJob(j.id), stockMoves: db.movesForJob(j.id), jobCosts: db.costsForJob(j.id), now: NOW });
  return db;
}

test('tool list: unique names, every tool has a schema, proposals are named propose_*', () => {
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of TOOLS) assert.equal(t.input_schema.type, 'object');
  assert.ok(PROPOSE_TOOLS.every((t) => isProposal(t.name)));
  assert.ok(READ_TOOLS.every((t) => !isProposal(t.name)));
});

test('find_jobs reports profit in dollars and hours, from the hub maths', () => {
  const r = runReadTool('find_jobs', { text: 'mudroom' }, fakeDb(), NOW);
  assert.equal(r.total, 1);
  const j = r.jobs[0];
  assert.equal(j.client, 'Smith');
  assert.equal(j.quote, 9000);
  assert.equal(j.hours, 34); // 1500 + 540 minutes; lead time is overhead and doesn't bill
  assert.equal(j.materials, 750); // 5 sheets x $70 + $400 refinisher
  // (9000 - 750) / 34 = 242.65
  assert.equal(j.rateSoFar, 242.65);
  assert.equal(j.runningProfit, 9000 - 34 * 75 - 750);
});

test('find_jobs filters and sorts', () => {
  const db = fakeDb();
  assert.deepEqual(runReadTool('find_jobs', { status: ['closed'], sort: 'rate' }, db, NOW).jobs.map((j) => j.id), ['j3', 'j1']);
  assert.deepEqual(runReadTool('find_jobs', { hasQuote: false }, db, NOW).jobs.map((j) => j.id), ['j2']);
  assert.deepEqual(runReadTool('find_jobs', { from: '2026-11-01' }, db, NOW).jobs.map((j) => j.id), ['j2']);
  assert.equal(runReadTool('find_jobs', { limit: 1 }, db, NOW).shown, 1);
});

test('job_detail: estimate vs actual by phase, lead time in phase 0, stock and costs', () => {
  const r = runReadTool('job_detail', { jobId: 'j1' }, fakeDb(), NOW);
  const ph = Object.fromEntries(r.phases.map((p) => [p.n, p]));
  assert.equal(ph[0].actualHours, 4);
  assert.equal(ph[2].estHours, 20);
  assert.equal(ph[2].actualHours, 25);
  assert.equal(r.town, 'Oxford');
  assert.deepEqual(r.stockPulled, [{ item: '3/4" maple plywood', qty: 5, unit: 'sh', cost: 350 }]);
  assert.equal(r.jobCosts[0].vendor, 'Roberts Refinishing');
  assert.deepEqual(r.openTasks, ['Order hinges']);
  assert.match(runReadTool('job_detail', { jobId: 'nope' }, fakeDb(), NOW).error, /No job/);
});

test('shop_rate_report leaves out non-shop overhead and reports the billed share', () => {
  const r = runReadTool('shop_rate_report', { from: '2026-01-01', to: '2026-12-31' }, fakeDb(), NOW);
  assert.equal(r.closedJobsWithQuote, 1);
  assert.equal(r.pooledEffectiveRate, 242.65);
  // Job hours 34 + 2 = 36; overhead counted: shallow work 4 h (app development is not shop work).
  assert.equal(r.jobHours, 36);
  assert.equal(r.allShopHours, 40);
  assert.equal(r.billedShareOfHours, 0.9);
  assert.deepEqual(r.notCountedAsShopWork, ['App Development']);
});

test('time_summary groups hours', () => {
  const r = runReadTool('time_summary', { from: '2026-03-01', to: '2026-03-31', groupBy: 'overhead' }, fakeDb(), NOW);
  assert.equal(r.totalHours, 35);
  assert.deepEqual(r.groups[0], { overhead: 'Job work', hours: 25 });
  const m = runReadTool('time_summary', { from: '2026-01-01', to: '2026-12-31', groupBy: 'month' }, fakeDb(), NOW);
  assert.deepEqual(m.groups.map((g) => g.month), ['2026-02', '2026-03', '2026-04', '2026-12']);
});

test('find_items: all words must match; archived hidden unless asked; low and stale', () => {
  const db = fakeDb();
  assert.deepEqual(runReadTool('find_items', { text: 'maple a1' }, db, NOW).items.map((i) => i.id), ['i1']);
  assert.deepEqual(runReadTool('find_items', { text: 'MPL-34' }, db, NOW).items.map((i) => i.id), ['i1']);
  assert.equal(runReadTool('find_items', { text: 'hinge' }, db, NOW).total, 0);
  assert.equal(runReadTool('find_items', { text: 'hinge', includeArchived: true }, db, NOW).total, 1);
  assert.deepEqual(runReadTool('find_items', { low: true }, db, NOW).items.map((i) => i.id), ['i1']);
  assert.deepEqual(runReadTool('find_items', { stale: true }, db, NOW).items.map((i) => i.id), ['i2']);
  assert.equal(runReadTool('find_items', {}, db, NOW).items[0].averageCost, 70);
});

test('hub_overview and purchase_orders', () => {
  const o = runReadTool('hub_overview', {}, fakeDb(), NOW);
  assert.equal(o.shopRate, 75);
  assert.equal(o.jobsByStatus.closed, 2);
  assert.equal(o.timeRecords.first, '2026-02-20');
  assert.equal(o.inventory.low, 1);
  const p = runReadTool('purchase_orders', { supplier: 'certainly' }, fakeDb(), NOW);
  assert.equal(p.orders[0].lines[0].item, '3/4" maple plywood, A1');
  assert.match(runReadTool('nope', {}, fakeDb(), NOW).error, /Unknown/);
});

test('propose_purchase: converts to cents, matches items, allows new items, rejects bad lines', () => {
  const db = fakeDb();
  const p = buildProposal('propose_purchase', { supplier: 'Certainly Wood', poId: 'po1', invoiceNo: '88213', tax: 77.43, lines: [
    { itemId: 'i1', qty: 10, unitPrice: 69.1 },
    { newItem: { name: 'Rustic white oak veneer 4x8', category: 'wood', unit: 'sh' }, qty: 2, unitPrice: 98 },
  ] }, db);
  assert.equal(p.kind, 'purchase');
  assert.equal(p.data.poId, 'po1');
  assert.equal(p.data.taxCents, 7743);
  assert.equal(p.data.lines[0].unitCents, 6910);
  assert.equal(p.data.lines[1].newItem.name, 'Rustic white oak veneer 4x8');
  assert.match(p.lines.join('\n'), /total \$964\.43/);
  assert.throws(() => buildProposal('propose_purchase', { supplier: 'X', lines: [{ itemId: 'zzz', qty: 1, unitPrice: 1 }] }, db), /no item/);
  assert.throws(() => buildProposal('propose_purchase', { supplier: 'X', lines: [{ itemId: 'i1', qty: 0, unitPrice: 1 }] }, db), /qty/);
  assert.throws(() => buildProposal('propose_purchase', { supplier: 'X', poId: 'nope', lines: [{ itemId: 'i1', qty: 1, unitPrice: 1 }] }, db), /No purchase order/);
});

test('propose_estimate: new lead with phases from the template and the rate it earns', () => {
  const db = fakeDb();
  const p = buildProposal('propose_estimate', { clientId: 'c1', name: 'Smith pantry', type: 'Built-ins', quote: 8000, materialsEstimate: 1500, basis: 'Like the mudroom',
    phases: [{ n: 0, estHours: 4 }, { n: 2, name: 'Cabinet boxes', estHours: 40 }, { n: 10, name: 'Finishing', estHours: 25 }] }, db);
  assert.equal(p.kind, 'estimate');
  assert.equal(p.data.quoteCents, 800000);
  assert.equal(p.data.phases[0].name, 'Lead and design');
  assert.equal(p.data.phases[0].billable, false);
  assert.equal(p.data.phases[1].estMinutes, 2400);
  assert.deepEqual(p.data.phases[1].steps, ['Cut parts on CNC', 'Sand edges', 'Edgeband decks, tops and soffits', 'Biscuit, Tenso or pocket-hole joinery', 'Assemble']);
  // (8000 - 1500) / 65 billable hours = $100/h
  assert.match(p.lines.join('\n'), /Earns \$100\/h/);
  assert.throws(() => buildProposal('propose_estimate', { name: 'x', quote: 10, phases: [{ name: 'a' }], basis: '' }, db), /clientId/);
  assert.throws(() => buildProposal('propose_estimate', { clientId: 'c1', name: 'x', quote: 0, phases: [{ name: 'a' }] }, db), /quote/);
});

test('propose_job_template, propose_job_cost, propose_shop_rate', () => {
  const db = fakeDb();
  const t = buildProposal('propose_job_template', { jobType: 'Built-ins', basis: '6 jobs', phases: [{ n: 2, name: 'Cabinet boxes', estHours: 30 }] }, db);
  assert.equal(t.data.jobType, 'Built-ins');
  assert.equal(t.data.phases[0].estMinutes, 1800);
  assert.match(t.lines[0], /30 billable hours/);
  const c = buildProposal('propose_job_cost', { jobId: 'j2', vendor: 'Roberts Refinishing', amount: 412.5 }, db);
  assert.equal(c.data.amountCents, 41250);
  assert.throws(() => buildProposal('propose_job_cost', { jobId: 'zz', amount: 1 }, db), /No job/);
  const r = buildProposal('propose_shop_rate', { rate: 85, why: 'Overhead is 41%' }, db);
  assert.equal(r.data.shopRateCents, 8500);
  assert.throws(() => buildProposal('propose_shop_rate', { rate: 5, why: '' }, db), /between/);
});

test('templateFor: a job type template wins over the starter template', () => {
  const s = { phaseTemplate: [{ n: 0, name: 'Starter' }], typeTemplates: [{ type: 'Vanity', phases: [{ n: 0, name: 'Vanity phase' }] }] };
  assert.equal(templateFor(s, 'Vanity')[0].name, 'Vanity phase');
  assert.equal(templateFor(s, 'Kitchen')[0].name, 'Starter');
  assert.equal(templateFor({ phaseTemplate: [1] }, 'Kitchen')[0], 1);
});
