// Demo data from design/data/sample-data.json. Names, addresses and numbers are made up.
// Hours and materials sit in `legacy` because time entries and stock pulls arrive in later phases.
import { phasesFromTemplate } from './template.js';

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
    mpl34: item('wood', 'Plywood', '3/4" maple plywood, A1', 'Certainly Wood', 'MPL-34-A1', 'sh', 3, 6, 68.40, 69.10, 12),
    mpl12: item('wood', 'Plywood', '1/2" maple plywood, B2', 'Certainly Wood', 'MPL-12-B2', 'sh', 7, 4, 54.20, 54.80, 12),
    bb12: item('wood', 'Plywood', '1/2" Baltic birch', 'Certainly Wood', 'BB-12', 'sh', 9, 4, 61.75, 62.00, 12),
    rwo: item('wood', 'Veneer', 'Rustic white oak veneer, 4×8', 'Certainly Wood', 'RWO-VNR-48', 'sh', 5, 2, 96.00, 92.50, 116),
    wo44: item('wood', 'Hardwood', 'White oak 4/4, FAS', 'Certainly Wood', 'WO-44-FAS', 'bf', 142, 60, 9.85, 9.85, 40),
    pop44: item('wood', 'Hardwood', 'Poplar 4/4', 'Certainly Wood', 'POP-44', 'bf', 88, 40, 4.10, 4.10, 40),
    hm84: item('wood', 'Hardwood', 'Hard maple 8/4', 'Certainly Wood', 'HM-84', 'bf', 36, 30, 8.90, 8.75, 91),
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
    m6: move('pull', 'hinge', 'mudroom', -12, 'ea', 2.60, 3),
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

  return {
    timeEntries,
    clients,
    jobs,
    items,
    stockMoves,
    purchaseOrders,
    jobCosts,
    settings: { main: { shopRateCents: 7500, amberBand: 0.1 } },
  };
}
