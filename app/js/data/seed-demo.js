// Demo data from design/data/sample-data.json. Names, addresses and numbers are made up.
// Hours and materials sit in `legacy` because time entries and stock pulls arrive in later phases.
import { phasesFromTemplate } from './template.js';
import { DEFAULT_PROJECTS } from '../lib/plan.js';

export function demoSeed() {
  const now = new Date().toISOString();
  const clients = {
    araujo: { name: 'Amandio Araujo', address: '22 Belle Terre Pkwy, Palm Coast, FL', since: '2025-06-01',
      siteCard: { gate: '4410', parking: 'Park in drive, not on lawn', notes: 'Dog named Biscuit' } },
    vandenbord: { name: 'Nikki Vandenbord', phone: '(386) 555-0142', email: 'nikki@example.com',
      address: '48 Bird of Paradise Dr, Palm Coast, FL', since: '2025-03-01',
      siteCard: { gate: '2741', parking: 'Left of the drive, not the grass', notes: 'Two cats; keep garage door shut' } },
    adona: { name: 'Adona', since: '2020-01-01' },
    benning: { name: 'Carla Benning', since: '2026-12-01' },
    feld: { name: 'Marcus Feld', since: '2024-02-01' },
  };
  for (const c of Object.values(clients)) { c.createdAt = now; c.updatedAt = now; }

  const withHours = (hoursByPhase) => {
    const phases = phasesFromTemplate();
    hoursByPhase.forEach((h, i) => { phases[i].estMinutes = Math.round(h * 60); if (h === null) phases[i].on = false; });
    return phases;
  };
  // est hours per phase 0..12 (phase 0 is overhead). null = switched off.
  const job = (clientId, name, type, status, quote, est, matEst, hours, materials, startDate, extra = {}) => ({
    clientId, name, type, status,
    quoteCents: quote == null ? null : Math.round(quote * 100),
    materialsEstimateCents: Math.round(matEst * 100),
    phases: withHours(est),
    legacy: { ownerMinutes: Math.round(hours * 60), materialsCents: Math.round(materials * 100) },
    startDate, createdAt: now, updatedAt: now, ...extra,
  });

  const jobs = {
    fireplace: job('araujo', 'Fireplace Surround', 'Fireplace surround', 'installing', 6200, [4, 3, 10, null, 14, null, 10, null, null, null, 15, 6, 2], 1500, 67.5, 1310, '2026-09-21', { number: 212 }),
    mudroom: job('araujo', 'Mudroom', 'Built-ins', 'in-progress', 9800, [6, 4, 22, 6, 14, 8, 10, null, 4, 4, 14, 8, 2], 1960, 41.25, 2145, '2026-11-02', { number: 214 }),
    tg: job('vandenbord', 'T&G Ceiling Tray', 'Millwork', 'installing', 4600, [2, 2, null, null, null, null, 18, null, null, 4, 4, 6, 0], 980, 38, 980, '2026-10-05'),
    bedroom: job('vandenbord', 'Bedroom Built-In', 'Built-ins', 'in-progress', 12400, [8, 6, 28, 8, 22, 10, 10, null, 6, 6, 12, 8, 2], 4900, 72.5, 3860, '2026-10-19'),
    nightstands: job('vandenbord', 'Nightstands', 'Furniture', 'in-progress', 3200, [2, 2, 12, null, 8, 6, null, null, null, null, 10, 2, 0], 420, 6, 410, '2026-11-30'),
    job101: job('adona', 'Job 101', 'CNC services', 'in-progress', 7500, [0, 4, 30, null, 20, null, null, null, 6, null, 6, 4, 0], 1600, 28.75, 1520, '2026-11-16'),
    pantry: job('vandenbord', 'Pantry Built-In', 'Built-ins', 'quoted', 8400, [6, 2, 20, 8, 12, null, 10, null, 6, null, 10, 8, 2], 1900, 0, 0, null),
    shelves: job('benning', 'Floating shelves', 'Floating shelves', 'lead', null, [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0, 0, 0, null),
    bookcase: job('vandenbord', 'Office bookcase', 'Built-ins', 'closed', 3800, [2, 2, 14, 4, 8, null, 4, null, null, null, 6, 4, 1], 700, 36, 640, '2025-04-07', { endDate: '2025-05-30' }),
    feld1: job('feld', 'Kitchen island', 'Kitchen', 'closed', 6250, [4, 2, 30, null, 16, 8, 6, 6, null, null, 10, 6, 1], 1400, 58, 1380, '2024-03-04', { endDate: '2024-05-10' }),
    feld2: job('feld', 'Bar cabinet', 'Furniture', 'closed', 5000, [2, 2, 18, 4, 10, null, 4, null, null, 4, 8, 4, 1], 900, 49, 860, '2024-08-05', { endDate: '2024-09-20' }),
  };

  // Stock from design/data/sample-data.json (inventoryWood) plus a few finishes and hardware.
  const ago = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const item = (category, kind, name, supplier, supplierCode, unit, onHand, lowAt, avg, last, lastDaysAgo, extra = {}) => ({
    category, kind, name, supplier, supplierCode, unit, onHand, lowAt,
    avgCostCents: Math.round(avg * 100), lastPriceCents: Math.round(last * 100), lastPurchaseAt: ago(lastDaysAgo),
    createdAt: now, updatedAt: now, ...extra,
  });
  const items = {
    mpl34: item('wood', 'Plywood', '3/4" maple plywood, A1', 'Certainly Wood', 'MPL-34-A1', 'sh', 3, 6, 68.40, 69.10, 12, { favorite: true }),
    mpl12: item('wood', 'Plywood', '1/2" maple plywood, B2', 'Certainly Wood', 'MPL-12-B2', 'sh', 7, 4, 54.20, 54.80, 12),
    bb12: item('wood', 'Plywood', '1/2" Baltic birch', 'Certainly Wood', 'BB-12', 'sh', 9, 4, 61.75, 62.00, 12),
    rwo: item('wood', 'Veneer', 'Rustic white oak veneer, 4×8', 'Certainly Wood', 'RWO-VNR-48', 'sh', 5, 2, 96.00, 92.50, 116),
    wo44: item('wood', 'Hardwood', 'White oak 4/4, FAS', 'Certainly Wood', 'WO-44-FAS', 'bf', 142, 60, 9.85, 9.85, 40),
    pop44: item('wood', 'Hardwood', 'Poplar 4/4', 'Certainly Wood', 'POP-44', 'bf', 88, 40, 4.10, 4.10, 40),
    hm84: item('wood', 'Hardwood', 'Hard maple 8/4', 'Certainly Wood', 'HM-84', 'bf', 36, 30, 8.90, 8.75, 91),
    lauan: item('wood', 'Plywood', '1/4" lauan', 'Hood Distribution', 'LAU-14', 'sh', 0, null, 18.50, 18.50, 1480, { source: 'airtable' }),
    cher12: item('wood', 'Plywood', '1/2" cherry plywood', 'Hood Distribution', 'CHR-12', 'sh', 2, null, 92.00, 92.00, 1210, { source: 'airtable' }),
    ash44: item('wood', 'Hardwood', 'Ash 4/4', 'Certainly Wood', 'ASH-44', 'bf', 14, null, 5.60, 5.60, 990, { source: 'airtable' }),
    pwl: item('finishes', 'Pigmented lacquer', 'Pure White pigmented lacquer, satin', 'Sherwin-Williams', 'EM6500', 'gal', 1.5, 2, 52.27, 52.27, 30),
    cvs: item('finishes', 'Sealer', 'CV catalyzed sealer', 'Sherwin-Williams', 'EM1000', 'gal', 0.75, 1, 57.40, 57.40, 60),
    clr: item('finishes', 'Polyurethane', 'Clear WB polycarbonate urethane, satin', 'Target Coatings', 'EM9300', 'gal', 4.25, 2, 80.56, 80.56, 200),
    hinge: item('hardware', 'Hinges', '110° clip hinge, full overlay', 'Hafele', '329.28.440', 'ea', 8, 20, 2.60, 2.60, 70),
    slide: item('hardware', 'Drawer guides', 'Grass Dynapro 16 2D, 21"', 'Hafele', '433.19.455', 'pr', 5, 4, 17.92, 17.92, 70),
    tenso: item('hardware', 'Lamello', 'Tenso P-14', 'Hafele', '267.91.152', 'ea', 426, 100, 1.05, 1.05, 130),
  };
  const move = (kind, itemId, jobId, qty, unit, unitCost, daysAgo, extra = {}) => ({ kind, itemId, jobId, qty, unit, unitCostCents: Math.round(unitCost * 100), at: new Date(Date.now() - daysAgo * 86400000).toISOString(), itemName: items[itemId].name, createdAt: now, updatedAt: now, ...extra });
  const stockMoves = {
    m1: move('receive', 'mpl34', null, 10, 'sh', 69.10, 12, { poNumber: 'PO-0046', supplier: 'Certainly Wood' }),
    m2: move('pull', 'mpl34', 'mudroom', -5, 'sh', 68.40, 2),
    m3: move('pull', 'mpl34', 'job101', -6, 'sh', 68.20, 18),
    m4: move('count', 'mpl34', null, -1, 'sh', 68.20, 30, { note: 'Damaged sheet' }),
    m5: move('pull', 'pwl', 'bedroom', -0.5, 'gal', 52.27, 5),
    ...Object.fromEntries(Array.from({ length: 6 }, (_, k) => [`h${k}`, move('history-use', 'mpl12', null, -2, 'sh', 0, 60 + k * 40, { jobLabel: 'Workshop', source: 'airtable' })])),
    m6: move('pull', 'hinge', 'mudroom', -12, 'ea', 2.60, 3),
    hb1: move('history-buy', 'slide', null, 25, 'pr', 0, 200, { poNumber: '722133962', supplier: 'Hafele', source: 'airtable' }),
    hb2: move('history-buy', 'slide', null, 2, 'pr', 0, 260, { poNumber: '', supplier: 'Hafele', note: 'Inventory adjustment', source: 'airtable' }),
    hu1: move('history-use', 'slide', null, -14, 'pr', 0, 42, { jobLabel: 'Amandio Araujo - Mudroom', source: 'airtable' }),
    hu2: move('history-use', 'slide', null, -8, 'pr', 0, 85, { jobLabel: 'Workshop', source: 'airtable' }),
  };
  const purchaseOrders = {
    po47: { status: 'ordered', number: 'PO-0047', supplier: 'Certainly Wood', orderedAt: ago(3), createdAt: now, updatedAt: now,
      lines: [{ itemId: 'mpl34', qty: 10, poPriceCents: 6840, received: 0 }, { itemId: 'mpl12', qty: 4, poPriceCents: 5420, received: 0 }, { itemId: 'rwo', qty: 2, poPriceCents: 9250, received: 0 }] },
    listSw: { status: 'list', supplier: 'Sherwin-Williams', createdAt: now, updatedAt: now,
      lines: [{ itemId: 'pwl', qty: 2, poPriceCents: 5227, received: 0 }, { itemId: 'cvs', qty: 1, poPriceCents: 5740, received: 0 }] },
    listHafele: { status: 'list', supplier: 'Hafele', createdAt: now, updatedAt: now,
      lines: [{ itemId: 'hinge', qty: 12, poPriceCents: 260, received: 0 }] },
  };
  const jobCosts = {
    roberts: { jobId: 'fireplace', vendor: 'Roberts Refinishing', description: 'Spray finish, surround and mantel', amountCents: 85000, phase: 10, date: ago(20), source: 'manual', createdAt: now, updatedAt: now },
  };

  // Time entries for the last two weeks (demo jobs also keep their imported totals in `legacy`).
  const timeEntries = {};
  const dayIso = (daysAgo) => { const d = new Date(Date.now() - daysAgo * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const at = (date, hhmm) => { const [hh, mm] = hhmm.split(':').map(Number); const d = new Date(`${date}T00:00:00`); d.setHours(hh, mm); return d.toISOString(); };
  let n = 0;
  const te = (daysAgo, from, till, jobId, phase, overhead, note, extra = {}) => {
    const date = dayIso(daysAgo);
    if (new Date(`${date}T12:00:00`).getDay() === 0) return; // no Sunday work
    const start = at(date, from); const end = at(date, till);
    timeEntries[`te${++n}`] = { date, start, end, minutes: Math.round((Date.parse(end) - Date.parse(start)) / 60000), jobId, phase, overhead, note, approved: daysAgo > 1, source: 'clock', createdAt: now, updatedAt: now, ...extra };
  };
  for (let d = 1; d <= 13; d++) {
    te(d, '07:30', '08:00', null, null, 'shallow-work', 'Email and admin');
    if (d % 2) {
      te(d, '08:00', '11:15', 'mudroom', d > 7 ? 2 : 4, null, d > 7 ? 'Cut parts on CNC, edgeband' : 'Doors: mill stiles and rails');
      te(d, '12:15', '15:30', 'fireplace', 4, null, 'Raised panels; re-cut two stiles');
    } else {
      te(d, '08:00', '11:15', 'bedroom', 2, null, 'Face frames, pocket screws');
      te(d, '11:15', '11:45', null, null, 'workshop-maintenance', 'Planer knives');
      te(d, '12:15', '15:00', 'job101', 2, null, 'Carcass glue-up');
      te(d, '15:00', '15:45', null, null, 'workshop-improvement', 'Outfeed table top');
    }
  }
  te(4, '15:30', '16:30', null, null, 'shallow-work', 'Design and estimate', { aboutJobId: 'pantry' });

  // Tasks and blocks for this week (Phase 4), as on screens 09 and 17.
  const dayOf = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const monday = (() => { const d = new Date(); return -((d.getDay() + 6) % 7); })();
  const atMin = (n, min) => { const d = new Date(`${dayOf(n)}T00:00:00`); d.setMinutes(min); return d.toISOString(); };
  const blk = (n, a, b, title, extra = {}) => ({ title, cat: 'job', date: dayOf(n), start: atMin(n, a), end: atMin(n, b), allDay: false, jobId: null, phase: null, projectId: null, address: '', notes: '', fixed: false, startClock: false, done: false, carriedTo: null, seriesId: null, seriesStep: null, source: 'hub', readOnly: false, deleted: false, createdAt: now, updatedAt: now, ...extra });
  const m = monday;
  const blocks = {
    b1: blk(m, 450, 480, 'Plan day, approve time', { cat: 'admin' }),
    b2: blk(m, 480, 660, 'Araujo Mudroom: cut parts on CNC', { jobId: 'mudroom', phase: 2 }),
    b3: blk(m, 660, 810, 'Adona – Job 101', { jobId: 'job101', phase: 2, startClock: true }),
    b4: blk(m, 810, 840, 'Lunch', { cat: 'pers' }),
    b5: blk(m, 840, 1020, 'Vandenbord: ceiling tray install', { jobId: 'tg', phase: 11, address: '48 Bird of Paradise Dr, Palm Coast, FL' }),
    b6: blk(m + 1, 480, 720, 'Vandenbord Bedroom Built-In: face frames', { jobId: 'bedroom', phase: 4 }),
    b7: blk(m + 1, 780, 960, 'Fireplace drawings, rev B', { cat: 'design' }),
    b8: blk(m + 2, 450, 480, 'Admin and email', { cat: 'admin' }),
    b9: blk(m + 2, 510, 600, 'Site visit · Amandio Araujo', { cat: 'design', fixed: true, address: '22 Belle Terre Pkwy, Palm Coast, FL' }),
    b10: blk(m + 2, 630, 780, 'Araujo Fireplace: install mantel', { jobId: 'fireplace', phase: 11, address: '22 Belle Terre Pkwy, Palm Coast, FL' }),
    b11: blk(m + 2, 900, 960, 'Gwen – dentist', { cat: 'pers', readOnly: true, source: 'google', gCal: 'gwen@example.com' }),
    b12: blk(m + 3, 480, 720, 'Adona – Job 101: doors', { jobId: 'job101', phase: 4 }),
    b13: blk(m + 3, 780, 900, 'Hub: Google sync errors', { cat: 'app', projectId: 'software' }),
    b14: blk(m + 4, 480, 690, 'Vandenbord Nightstands: glue-up', { jobId: 'nightstands', phase: 2 }),
    b15: blk(m + 4, 780, 960, 'Shop: outfeed table', { cat: 'shop', projectId: 'workshop' }),
  };
  const tk = (title, extra = {}) => ({ title, jobId: null, projectId: null, phase: null, estMinutes: null, due: null, priority: 4, repeat: '', notes: '', checklist: [], blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: 0, source: 'hub', createdAt: now, updatedAt: now, ...extra });
  const tasks = {
    t1: tk('Call Certainly Wood re: oak veneer', { estMinutes: 10, priority: 3 }),
    t2: tk('Photo of Fireplace for portfolio', { estMinutes: 15, due: dayOf(m + 4) }),
    t3: tk('Sand fireplace doors to 220', { jobId: 'fireplace', phase: 10, estMinutes: 45, due: dayOf(-1), priority: 1, notes: 'Two doors still show 150 scratches on the rails. Check under raking light.', checklist: [{ text: 'Doors 1 and 2', done: true }, { text: 'Doors 3 and 4', done: false }, { text: 'Blow off, tack cloth', done: false }] }),
    t4: tk('Fill nail holes, mantel', { jobId: 'fireplace', phase: 10, estMinutes: 20, due: dayOf(0), priority: 2 }),
    t5: tk('Edge-band uppers', { jobId: 'mudroom', phase: 2, estMinutes: 40, due: dayOf(0), priority: 2, blockId: 'b3', order: 1, slot: { a: 0, b: 90 } }),
    t6: tk('Drill hinge cups', { jobId: 'mudroom', phase: 4, estMinutes: 30, due: dayOf(0), priority: 2, blockId: 'b3', order: 2, slot: { a: 90, b: 150 } }),
    t7: tk('Order bench seat cushion', { jobId: 'mudroom', phase: 1, estMinutes: 10, due: dayOf(3), priority: 3 }),
    t8: tk('Order Hafele hinges, 110°', { jobId: 'bedroom', phase: 1, estMinutes: 10, due: dayOf(-2), priority: 1 }),
    t9: tk('Send drawings rev B to Nikki', { jobId: 'bedroom', phase: 0, estMinutes: 20, due: dayOf(-1), priority: 2 }),
    t10: tk('Cut door rails and stiles', { jobId: 'job101', phase: 4, estMinutes: 90 }),
    t11: tk('Empty shop vac and clean filters', { projectId: 'workshop', estMinutes: 15, due: dayOf(0), repeat: 'monthly', priority: 1 }),
    t12: tk('Revisit cutting dovetails on the CNC', { projectId: 'cnc' }),
    t13: tk('Design template for laser engraved quotes', { projectId: 'workshop', todo: true, priority: 3, estMinutes: 60 }),
    t14: tk('Archive emails into single PDF', { projectId: 'software', todo: true, priority: 2, estMinutes: 45 }),
    t15: tk('Figure out estimate for new order', { todo: true, priority: 1, estMinutes: 30 }),
    t16: tk('Look into replacing security camera hard drive', { projectId: 'workshop', todo: true, priority: 3 }),
    t17: tk('Renew shop insurance', { projectId: 'business', todo: true, due: dayOf(5), estMinutes: 30 }),
    t18: tk('80/20 pneumatic clamps for workbench', { projectId: 'pneumatic', todo: false }),
    t19: tk('80/20 pneumatic clamps for front of workbench', { projectId: 'pneumatic', todo: false }),
    t20: tk('Pneumatic x-axis fence for CNC', { projectId: 'pneumatic', todo: false }),
    t21: tk('Pneumatic y-axis pop up for CNC', { projectId: 'pneumatic', todo: false }),
  };

  // The schedule (Phase 5), as on screen 25: dates on the jobs and their phases.
  const spreadDemo = (j, start, end) => {
    const wd = [1, 2, 3, 4, 5];
    const isWd = (d) => wd.includes(new Date(`${d}T12:00:00`).getDay());
    const add = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const days = []; for (let d = start; d <= end; d = add(d, 1)) if (isWd(d)) days.push(d);
    const bars = j.phases.filter((p) => p.on !== false && p.n !== 0);
    const w = bars.map((p) => p.estMinutes || 1); const sum = w.reduce((a, b) => a + b, 0);
    let cum = 0; const edge = [0]; for (const x of w) { cum += x; edge.push(Math.round((cum / sum) * days.length)); }
    bars.forEach((p, i) => { const a = Math.min(days.length - 1, edge[i]); const b = Math.max(a, Math.min(days.length - 1, edge[i + 1] - 1)); p.start = days[a]; p.end = days[b]; });
    j.plan = { start: days[0], end: days.at(-1), after: null, afterType: 'finish', order: 0 };
  };
  spreadDemo(jobs.mudroom, dayOf(m - 21), dayOf(m + 32));
  spreadDemo(jobs.fireplace, dayOf(m - 56), dayOf(m + 3));
  jobs.tg.plan = { start: dayOf(m - 7), end: dayOf(m + 1), after: null, afterType: 'finish', order: 1 };
  spreadDemo(jobs.bedroom, dayOf(m - 14), dayOf(m + 23));
  jobs.nightstands.plan = { start: dayOf(m + 2), end: dayOf(m + 18), after: null, afterType: 'finish', order: 2 };
  jobs.job101.plan = { start: dayOf(m - 10), end: dayOf(m + 19), after: null, afterType: 'finish', order: 3 };
  jobs.pantry.plan = { start: dayOf(m + 24), end: dayOf(m + 53), after: 'bedroom', afterType: 'finish', order: 4 };
  jobs.nightstands.status = 'on-hold'; jobs.nightstands.notes = 'Waiting on walnut veneer';
  jobs.bookcase.plan = { start: '2025-04-07', end: '2025-05-30', after: null, afterType: 'finish', order: 9 };

  // Equipment (Phase 5), as on screen 26.
  const equipment = {
    cnc: { name: 'ShopBot CNC router', kind: 'CNC', maker: 'ShopBot', model: 'PRSalpha 4×8', serial: '', boughtAt: '2019-03-12', priceCents: 2450000, photo: null, meterLabel: 'Spindle hours', meter: 1642, notes: '', archived: false, order: 0, createdAt: now, updatedAt: now,
      schedule: [
        { id: 's1', name: 'Lube linear rails and racks', every: 1, unit: 'months', lastDone: dayOf(-30), lastMeter: 1610, notes: '' },
        { id: 's2', name: 'Check spindle runout', every: 3, unit: 'months', lastDone: dayOf(-40), lastMeter: null, notes: '' },
        { id: 's3', name: 'Replace spoilboard', every: 400, unit: 'hours', lastDone: '2026-08-12', lastMeter: 1420, notes: '' },
        { id: 's4', name: 'Clean VFD filter', every: 6, unit: 'months', lastDone: dayOf(-60), lastMeter: null, notes: '' },
      ],
      log: [
        { id: 'l1', date: dayOf(-30), type: 'Service', notes: 'Lubed rails, tensioned belts', costCents: 0, meter: 1610 },
        { id: 'l2', date: '2026-10-02', type: 'Repair', notes: 'Replaced Z-axis prox switch', costCents: 4680, meter: 1560 },
        { id: 'l3', date: '2026-08-12', type: 'Upgrade', notes: 'New spoilboard, surfaced', costCents: 8820, meter: 1420 },
        { id: 'l4', date: '2026-06-03', type: 'Repair', notes: 'Spindle collet and nut', costCents: 6495, meter: 1310 },
      ] },
    saw: { name: 'Table saw, 3 HP', kind: 'Saw', maker: 'SawStop', model: 'PCS', boughtAt: '2016-05-01', priceCents: 329900, photo: null, meterLabel: '', meter: null, notes: '', archived: false, order: 1, createdAt: now, updatedAt: now,
      schedule: [{ id: 's5', name: 'Clean and wax the top, check alignment', every: 3, unit: 'months', lastDone: dayOf(-80), lastMeter: null, notes: '' }], log: [] },
    dust: { name: 'Dust collector, 3 HP', kind: 'Dust', maker: 'Oneida', model: 'Cyclone', boughtAt: '2020-02-01', priceCents: 289500, photo: null, meterLabel: '', meter: null, notes: '', archived: false, order: 2, createdAt: now, updatedAt: now,
      schedule: [{ id: 's6', name: 'Empty bin and clean filter', every: 1, unit: 'months', lastDone: dayOf(-35), lastMeter: null, notes: '' }], log: [] },
  };

  const dl = (n, what, extra = {}) => ({ what, date: dayOf(n), carrier: '', merchant: '', tracking: '', window: '', notes: '', jobId: null, poId: null, blockId: null, done: false, deliveredOn: null, createdAt: now, updatedAt: now, ...extra });
  const deliveries = {
    d1: dl(0, 'Masking paper', { carrier: 'amazon', tracking: 'TBA000000000001' }),
    d2: dl(-1, 'Hinges and drawer guides', { carrier: 'ups', merchant: 'Hafele', tracking: '1Z5R89390357567127', jobId: 'bedroom' }),
    d3: dl(2, 'Maple plywood and oak veneer', { carrier: 'local', merchant: 'Certainly Wood', window: '8 to 10 am', notes: 'Driver calls first', poId: 'po47', jobId: 'mudroom' }),
    d4: dl(12, 'Bench seat cushion', { carrier: 'fedex', tracking: '986578788855', jobId: 'mudroom' }),
    d5: dl(-4, 'Oil brush', { carrier: 'usps', tracking: '9400111206206406260787', done: true, deliveredOn: dayOf(-4) }),
  };

  const scratchFiles = {
    sf1: { app: 'lumber', name: 'lumber tracker_White Oak', clientId: 'vandenbord', jobId: 'bedroom', createdAt: now, updatedAt: ago(1), data: {
      project: { client: '', projectName: '', woodSpecies: 'White Oak', wastePercentage: 10 },
      boards: [{ id: 1, thickness: '4/4', width: 8, length: 96, quantity: 3 }, { id: 2, thickness: '8/4', width: 6.5, length: 72, quantity: 1 }],
      stockReturns: [{ id: 3, thickness: '4/4', width: 4, length: 36 }] } },
    sf2: { app: 'cutlist', name: 'cutlist tracker_White Oak', clientId: 'vandenbord', jobId: 'bedroom', createdAt: now, updatedAt: ago(1), data: {
      projectInfo: { projectName: '', client: '', woodSpecies: 'White Oak', notes: '', oversizeWidth: '0.125', oversizeLength: '1' },
      cutList: [
        { id: 1, thickness: '3/4', width: '1 1/2', length: '36', quantity: 4, cut: 4, finalized: 4, description: 'Drawer stack stiles' },
        { id: 2, thickness: '3/4', width: '2 1/4', length: '67 1/4', quantity: 4, cut: 3, finalized: 1, description: 'Upper stiles' },
        { id: 3, thickness: '3/4', width: '3 5/8', length: '60', quantity: 2, cut: 3, finalized: 0, description: 'Crown' }] } },
    sf3: { app: 'spacing', name: 'Sides - Stiles', clientId: 'araujo', jobId: 'mudroom', createdAt: now, updatedAt: ago(2), data: {
      partCombination: 'Sides - Stiles', firstGap: '2.5', lastGap: '2.5', numFixtures: '7', unit: 'in', referencePart: '1', part: 'Sides', partLength: '34.5',
      connector: 'Tenso', connectorSetting: 'plus shim', connector2: 'Biscuit #twenty', connector2Setting: 'plus 0.5mm', part2: 'Stiles', part2Length: '36', part2ConnectorSetting: 'Standard', part2Connector2Setting: 'Standard', direction: 'Top to bottom' } },
  };

  return {
    scratchFiles,
    deliveries,
    equipment,
    tasks,
    blocks,
    timeEntries,
    clients,
    jobs,
    items,
    stockMoves,
    purchaseOrders,
    jobCosts,
    settings: { main: { shopRateCents: 7500, amberBand: 0.1, projects: [...DEFAULT_PROJECTS, { id: 'pneumatic', name: 'Pneumatic Cylinder Applications', group: 'Workshop', cat: 'shop', activityId: 'workshop-improvement' }] } },
  };
}
