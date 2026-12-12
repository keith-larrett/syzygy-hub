// Turn an Airtable "Syzygy Woodworks Job Base" export into a hub import file.
//   node scripts/airtable-to-import.mjs jobs.json customers.json > airtable-jobbase.import.json
// Inputs are arrays of Airtable records as returned by the Airtable API/MCP (cellValuesByFieldId).
// The output holds client names and addresses, so keep it out of git (see .gitignore).
// Then in the hub: Settings > Import > Choose import file.
import { readFileSync } from 'node:fs';

const [jobsPath, customersPath] = process.argv.slice(2);
if (!jobsPath || !customersPath) { console.error('usage: airtable-to-import.mjs jobs.json customers.json'); process.exit(1); }
const read = (p) => { const d = JSON.parse(readFileSync(p, 'utf8')); return Array.isArray(d) ? d : d.records; };

// Field ids in the Job Base (stable even if fields are renamed).
const J = { name: 'fldNS1DKCAIpf2vgQ', type: 'fldIRzzkW56tPuQ7D', start: 'fldawU3eSFPTDEx1E', statusDate: 'fldZ5zag0sX74U4wS', status: 'fld1A03DXpgUFb1jz',
  revenue: 'fldfv2NedPHnLjwAZ', jobCost: 'fldnswxmTugHpd9HU', laborCost: 'fldcDzjqxvxVDcLJK', net: 'fldZ1dfAGr3MAEZdO',
  hiredHours: 'fldU81W98RkpNbu02', ownerHours: 'fldFVeMB6CnthViBU', ownerRate: 'fldqgb8hfuawwE6DB', customers: 'fldWzoYmCux7cSdXt' };
const C = { name: 'fldCs7vEkTArX9Ugp', contact: 'fldatqly8SxUBFHYU', phone: 'fld3aKuciXef6Gd8r', email: 'fldIofX69xiunn6oO', address: 'fldRGO8j55QYlpxMs' };

const TYPE = { 'Project': 'Project', 'Repeat Job': 'Repeat job', 'Small Job': 'Small job', 'CNC Services': 'CNC services', 'Supplies': 'Supplies', 'Installation': 'Installation' };
const cents = (n) => (n == null || Number.isNaN(n) ? null : Math.round(n * 100));
const mins = (h) => (h == null ? 0 : Math.round(h * 60));

const jobs = read(jobsPath).map((r) => {
  const f = r.cellValuesByFieldId;
  const full = (f[J.name] || '').trim();
  const m = full.match(/^(.*?)\s+Job\s+(\d+)\s+(.+)$/i);
  const status = f[J.status]?.name || '';
  const customer = f[J.customers]?.[0]?.id;
  return {
    id: `at-${r.id}`,
    clientId: customer ? `at-${customer}` : null,
    name: m ? m[3] : full,
    legacyName: full,
    number: m ? Number(m[2]) : null,
    type: TYPE[f[J.type]?.name] || f[J.type]?.name || 'Other',
    // Every Airtable job is 2016–2021, so all come in closed; the original status is kept below.
    status: 'closed',
    quoteCents: cents(f[J.revenue] ?? 0),
    materialsEstimateCents: null,
    startDate: f[J.start] || null,
    endDate: f[J.statusDate] || null,
    phases: [],
    legacy: {
      source: 'airtable',
      airtableId: r.id,
      status: status === 'COMPLETE' ? null : status.replace(/^\d+\s+/, ''),
      materialsCents: cents(f[J.jobCost] ?? 0),
      hiredLaborCents: cents(f[J.laborCost] ?? 0),
      ownerMinutes: mins(f[J.ownerHours]),
      hiredMinutes: mins(f[J.hiredHours]),
      netProfitCents: cents(f[J.net]),
      ownerNetRateCents: f[J.ownerRate] ? cents(f[J.ownerRate]) : null,
    },
    createdAt: r.createdTime,
  };
});

const firstJob = {};
for (const j of jobs) if (j.clientId && j.startDate && (!firstJob[j.clientId] || j.startDate < firstJob[j.clientId])) firstJob[j.clientId] = j.startDate;

const withJobs = new Set(jobs.map((j) => j.clientId));
const clients = read(customersPath).filter((r) => {
  // Skip empty Airtable rows (no name and no jobs).
  return (r.cellValuesByFieldId[C.name] || '').trim() || withJobs.has(`at-${r.id}`);
}).map((r) => {
  const f = r.cellValuesByFieldId;
  const id = `at-${r.id}`;
  const name = (f[C.name] || '').trim() || (f[C.contact] || '').trim() || 'Unnamed client';
  const contact = (f[C.contact] || '').trim();
  return {
    id, name,
    contactName: contact && contact !== name ? contact : '',
    phone: f[C.phone] || '',
    email: f[C.email] || '',
    address: (f[C.address] || '').trim(),
    siteCard: {},
    notes: '',
    since: firstJob[id] || r.createdTime.slice(0, 10),
    source: 'airtable',
    airtableId: r.id,
    createdAt: r.createdTime,
  };
});

const known = new Set(clients.map((c) => c.id));
const orphans = jobs.filter((j) => !j.clientId || !known.has(j.clientId));
if (orphans.length) console.error(`${orphans.length} jobs have no matching customer`);

process.stdout.write(JSON.stringify({
  format: 'syzygy-hub-import', version: 1, source: 'airtable',
  description: 'Airtable Syzygy Woodworks Job Base (2016–2021)',
  createdAt: new Date().toISOString(),
  clients, jobs,
}, null, 1));
console.error(`${clients.length} clients, ${jobs.length} jobs`);
