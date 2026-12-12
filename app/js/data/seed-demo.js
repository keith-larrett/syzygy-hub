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

  return {
    clients,
    jobs,
    settings: { main: { shopRateCents: 7500, amberBand: 0.1 } },
  };
}
