// Ask Claude: the system prompt, the tool list, and the code behind each tool.
// Pure functions over a `db` object with the store's read API (store.jobs(), store.job(id), ...),
// so they run under `node --test` with a fake db. No DOM, no writes.
//
// Two kinds of tool:
// - read tools (hub_overview, find_jobs, ...) answer from the data already on this device;
// - propose_* tools never write. They turn Claude's suggestion into a proposal card that Keith
//   approves or rejects in the panel (data/claude.js applies an approved one through the store).
//
// Claude sees money in dollars and time in hours; the hub stores cents and minutes. The conversion
// happens here, in both directions.
import { JOB_STATUSES, DEFAULT_WORK_TYPES, statusLabel, workTypeLabel, jobNames } from './job-lists.js';
import { jobProfit, phaseActuals, shopRateReport, estimatedMinutes, originalQuote, STATUS_WORD } from './profit.js';
import { entryMinutes, weekStart, isBilled, overheadOf } from './time.js';
import { markUnbilled } from './phases.js';
import { scheduledDates } from './schedule.js';
import { isLow, isStale } from './inventory.js';
import { PLAN_PROMPT, PLAN_READ_TOOLS, PLAN_PROPOSE_TOOLS, PLAN_READERS, PLAN_BUILDERS } from './claude-plan-tools.js';

export const SYSTEM_PROMPT = `You are Claude, working inside the Syzygy Hub, the private web app that Keith uses to run Syzygy Woodworks, his one-person custom cabinetry and built-ins shop. You are talking with Keith himself.

What the hub holds:
- Clients and jobs. Each job has a quote, a materials estimate, one time estimate for the whole job, and phases with tasks (from a 13-phase starter template: 0 Lead and design, 1 Preliminaries, 2 Cabinet boxes ... 12 Close-out). Phases marked billable: false (phase 0, Preliminaries, Close-out) are overhead: time on them never counts as job labor or in the rate. Phases can also have estimated hours of their own. Those are optional and only for comparing with the hours clocked on that phase; money always uses the job's one time estimate.
- Each job has a job type, its size: $, $$ or $$$. A few older jobs may still say Career Capital or Shallow Work; those are activities now, not job types. Older jobs without a type were sized from their quote. oldKind is what the work was (Built-ins, Vanity, ...) on jobs from before December 2026; use it to find similar past jobs, but Keith no longer keeps it.
- Time entries from the hub's clock and Keith's TSheets history (Jan to Nov 2026). Only hours on a job bill to it. Overhead time (admin, design, estimates, shop upkeep) is about 30 to 40 percent of his hours and is meant to be covered by the shop rate.
- Inventory (wood, finishes, hardware) costed at a weighted average of landed cost (invoice price plus a share of tax and freight). Stock pulled to a job charges it at the average at that time.
- Outside job costs (for example a refinisher), purchase orders and receipts.
- Deliveries on their way, tasks, and the calendar of time blocks (more below).
- Jobs from 2016 to 2021 came from Airtable with totals only (hours and materials, no phases). Many 2026 jobs from TSheets have hours but no quote yet, so they can't show a rate.

Profit maths (the hub's own, use the numbers the tools return rather than recomputing):
- effective rate = (quote - materials) / hours on the job. Compare with the shop rate (currently from hub_overview, $75/h by default).
- running profit = quote - hours x shop rate - materials.
- A complete job's projectedRate is its final rate, from actual hours and materials only. noMaterialsEntered means a complete job has no material cost recorded though some was estimated, so its profit and rate read too high: say so.
- Profit uses actual material cost; markup only belongs on estimates.

How to work:
- Use the tools to look things up before answering. Don't guess at numbers. Say which jobs or dates a figure covers, and say plainly when data is missing (no quote, no phases, legacy totals).
- Tool results are in dollars and hours (minutes for tasks and the calendar). Ids (like "j_abc123") are for tool calls only; never show them to Keith, use names.
- You cannot change anything yourself. To suggest a change, call the matching propose_* tool. Keith sees it as a card with Approve and Reject; nothing is saved unless he approves. After proposing, say in a sentence or two what the card does. Don't claim anything was saved.
- Receipts and invoices: read every line. Match each line to an existing inventory item with find_items (search by name, code or supplier code) before proposing a new item. If an open purchase order from that supplier matches, use its poId. Supplies used up on one job (not kept in stock) are a job cost instead (propose_job_cost).
- Job templates: base estimated hours on how long past jobs of that type actually took by phase (job_detail gives actual hours per phase), and say how many jobs it rests on.
- Estimates: find similar past jobs (type, size, materials), show what they quoted, cost and earned per hour, then propose phases with hours (they add up to the job's one time estimate; the breakdown is only shown on the card) and a quote that earns at least the shop rate with materials marked up as Keith asks.
- Keith is practical and busy. Answer in plain, short paragraphs or a short list. Use US dollars, round sensibly, no tables wider than four columns. Don't use headings for short answers.

${PLAN_PROMPT}`;

const str = { type: 'string' };
const num = { type: 'number' };
const dateStr = { type: 'string', description: 'YYYY-MM-DD' };

export const READ_TOOLS = [
  { name: 'hub_overview', description: "Today's date, the shop rate and settings, counts of jobs by status and type, overhead categories (the activities) and their parts, idea lists, working hours, the date range of time records, and the job starter template. Call this first in a new conversation.", input_schema: { type: 'object', properties: {} } },
  { name: 'find_jobs', description: 'Search and list jobs with their quote, materials, hours, rate and profit. Filters combine. Returns up to `limit` jobs (default 25, max 80).', input_schema: { type: 'object', properties: {
    text: { type: 'string', description: 'Words in the job name, client name, type or notes' },
    status: { type: 'array', items: { type: 'string', enum: JOB_STATUSES.map((x) => x.id) }, description: JOB_STATUSES.map((x) => `${x.id} = ${x.label}`).join(', ') },
    type: { type: 'string', description: 'Job type as hub_overview lists it, e.g. "$$"' },
    clientId: str,
    from: { ...dateStr, description: 'Jobs active on or after this date (start or end date)' },
    to: dateStr,
    hasQuote: { type: 'boolean', description: 'Only jobs with (true) or without (false) a quote' },
    sort: { type: 'string', enum: ['recent', 'rate', 'profit', 'hours'], description: 'recent (default), rate (lowest effective rate first), profit (lowest first), hours (most first)' },
    limit: num,
  } } },
  { name: 'job_detail', description: 'Everything about one job: client, dates, notes, quote (which includes its change orders, listed with the original quote), jobs merged into it, profit, the time estimate, actual hours by phase, materials pulled from stock by item, outside job costs, hours by month and open tasks.', input_schema: { type: 'object', properties: { jobId: str }, required: ['jobId'] } },
  { name: 'shop_rate_report', description: 'The Shop rate report: closed jobs in a date range, the pooled effective rate, rate by job type, phase overruns, billed share of hours, overhead by category, and what an hour of any kind earned. Use for "should I change my rate" questions.', input_schema: { type: 'object', properties: { from: dateStr, to: dateStr, type: { type: 'string', description: 'Only this job type' } } } },
  { name: 'time_summary', description: 'Hours in a date range grouped by job, overhead category, week, month or day.', input_schema: { type: 'object', properties: { from: dateStr, to: dateStr, groupBy: { type: 'string', enum: ['job', 'overhead', 'week', 'month', 'day'] } }, required: ['from', 'to', 'groupBy'] } },
  { name: 'find_items', description: 'Search inventory items (wood, finishes, hardware) by name, code, supplier code or supplier. Returns on-hand count, unit, average cost, last price and when last bought.', input_schema: { type: 'object', properties: {
    text: { type: 'string', description: 'Words to match. Several words must all match.' },
    category: { type: 'string', enum: ['wood', 'finishes', 'hardware', 'supplies'] },
    supplier: str,
    low: { type: 'boolean', description: 'Only items at or below their low-stock level' },
    stale: { type: 'boolean', description: 'Only items whose price is stale' },
    includeArchived: { type: 'boolean' },
    limit: num,
  } } },
  { name: 'item_history', description: 'Purchases (with invoice and landed prices), pulls to jobs, returns and counts for one inventory item, newest first.', input_schema: { type: 'object', properties: { itemId: str, limit: num }, required: ['itemId'] } },
  { name: 'find_clients', description: 'Search clients by name. Returns id, name, town and how many jobs.', input_schema: { type: 'object', properties: { text: str }, required: ['text'] } },
  { name: 'purchase_orders', description: 'Shopping lists and purchase orders that are not fully received, with their lines. Use to match a receipt to an order.', input_schema: { type: 'object', properties: { supplier: str } } },
  ...PLAN_READ_TOOLS,
];

const phaseSchema = { type: 'object', properties: {
  n: { type: 'number', description: 'Phase number from the template (0 to 12)' },
  name: str,
  on: { type: 'boolean', description: 'false to switch an optional phase off for this job' },
  estHours: num,
  billable: { type: 'boolean', description: 'false for phase 0, Preliminaries and Close-out: time on them counts as overhead, not job labor' },
  optional: { type: 'boolean' },
  steps: { type: 'array', items: str },
}, required: ['name'] };

export const PROPOSE_TOOLS = [
  { name: 'propose_purchase', description: 'Propose recording a receipt or invoice for stock. On approval the hub fills in a purchase order (a new one, or the existing poId) with these lines and opens the receive screen with prices, tax and freight filled in, where Keith checks landed costs and marks it received. Each line needs itemId (an existing item from find_items) or newItem.', input_schema: { type: 'object', properties: {
    supplier: str,
    poId: { type: 'string', description: 'An open purchase order these lines arrived against, if any' },
    invoiceNo: str,
    date: dateStr,
    tax: { type: 'number', description: 'Sales tax in dollars' },
    freight: { type: 'number', description: 'Freight or delivery in dollars' },
    lines: { type: 'array', items: { type: 'object', properties: {
      itemId: str,
      newItem: { type: 'object', properties: { name: str, category: { type: 'string', enum: ['wood', 'finishes', 'hardware', 'supplies'] }, unit: { type: 'string', description: 'sh, bf, lf, ea, gal, qt, box, roll, lb...' }, kind: str, supplierCode: str }, required: ['name', 'category', 'unit'] },
      printed: { type: 'string', description: 'The line as printed on the receipt' },
      qty: num,
      unitPrice: { type: 'number', description: 'Price per unit in dollars before tax' },
    }, required: ['qty', 'unitPrice'] } },
    note: { type: 'string', description: 'Anything Keith should check, e.g. a line you could not read' },
  }, required: ['supplier', 'lines'] } },
  { name: 'propose_job_cost', description: 'Propose adding an outside cost to a job (outsourced work, a one-off purchase used up on that job). Amount includes tax and freight.', input_schema: { type: 'object', properties: { jobId: str, vendor: str, description: str, amount: num, date: dateStr }, required: ['jobId', 'amount'] } },
  { name: 'propose_job_template', description: 'Propose a phase template with estimated hours, either for one job type (used when Keith starts a new job of that type) or, with no jobType, as the starter template for every job.', input_schema: { type: 'object', properties: {
    jobType: { type: 'string', description: 'e.g. Built-ins. Leave out to replace the starter template for all jobs.' },
    phases: { type: 'array', items: phaseSchema },
    basis: { type: 'string', description: 'One line: what the hours rest on, e.g. "6 built-ins jobs, 2025 to 2026"' },
  }, required: ['phases', 'basis'] } },
  { name: 'propose_estimate', description: 'Propose an estimate: a new job (status Lead) with quote, materials estimate and phase hours, or new figures for an existing job (jobId) that has not started.', input_schema: { type: 'object', properties: {
    jobId: { type: 'string', description: 'Existing job to update. Leave out to create a new job.' },
    clientId: { type: 'string', description: 'Existing client for a new job' },
    newClientName: { type: 'string', description: 'For a new job when the client is not in the hub yet' },
    name: { type: 'string', description: 'Job name for a new job' },
    type: str,
    quote: { type: 'number', description: 'Quote in dollars' },
    materialsEstimate: { type: 'number', description: 'Material cost estimate in dollars (actual cost, before any markup)' },
    phases: { type: 'array', items: phaseSchema },
    basis: { type: 'string', description: 'Which past jobs it rests on and the rate it earns at the estimate' },
  }, required: ['quote', 'phases', 'basis'] } },
  { name: 'propose_shop_rate', description: 'Propose a new shop rate.', input_schema: { type: 'object', properties: { rate: { type: 'number', description: 'Dollars per hour' }, why: str }, required: ['rate', 'why'] } },
  ...PLAN_PROPOSE_TOOLS,
];

export const TOOLS = [...READ_TOOLS, ...PROPOSE_TOOLS];
export const isProposal = (name) => name.startsWith('propose_');

// ---------- helpers ----------
const usd = (c) => (c == null ? null : Math.round(c) / 100);
const hrs = (m) => (m == null ? null : Math.round(m / 6) / 10);
const rateUsd = (cph) => (cph == null || !Number.isFinite(cph) ? null : Math.round(cph) / 100);
const toCents = (d) => (d == null || d === '' || !Number.isFinite(Number(d)) ? null : Math.round(Number(d) * 100));
const toMinutes = (h) => (h == null || !Number.isFinite(Number(h)) ? 0 : Math.max(0, Math.round(Number(h) * 60)));
const lc = (v) => String(v ?? '').toLowerCase();
const words = (t) => lc(t).split(/\s+/).filter(Boolean);
const hit = (fields, t) => { const hay = fields.map(lc).join(' '); return words(t).every((w) => hay.includes(w)); };
const clamp = (n, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(Number(n)) ? Number(n) : d));
const today = (now) => new Date(now - new Date(now).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const town = (address) => { const lines = String(address || '').split('\n').map((s) => s.trim()).filter(Boolean); const last = lines[lines.length - 1] || ''; return last.split(',')[0] || ''; };

function jobRow(db, j, s) {
  const a = db.actualsFor(j);
  const p = jobProfit(j, a, s);
  const c = db.client(j.clientId);
  return {
    id: j.id, name: j.name, client: c?.name || null, type: workTypeLabel(j.jobType, s.workTypes), oldKind: j.type || undefined, status: statusLabel(j.status),
    start: j.startDate || null, end: j.endDate || null, scheduledFinish: scheduledDates(j)?.end || undefined,
    quote: usd(j.quoteCents), materials: usd(a.materialsCents), materialsEstimate: usd(j.materialsEstimateCents),
    hours: hrs(a.minutes), estHours: hrs(p.estMinutes) || null,
    rateSoFar: rateUsd(p.rateSoFar), projectedRate: rateUsd(p.projectedRate), runningProfit: usd(p.runningProfitCents),
    vsShopRate: p.status ? STATUS_WORD[p.status] : null,
    noMaterialsEntered: p.noMaterials || undefined,
    legacy: j.legacy ? true : undefined,
  };
}

const ofType = (j, type, s) => lc(workTypeLabel(j.jobType, s.workTypes)) === lc(type) || lc(j.type) === lc(type);

// ---------- read tools ----------
const READERS = {
  ...PLAN_READERS,

  hub_overview(db, _in, now) {
    const s = db.settings();
    const jobs = db.jobs();
    const count = (f) => jobs.reduce((m, j) => { const k = f(j) || 'none'; m[k] = (m[k] || 0) + 1; return m; }, {});
    const dates = db.timeEntries().map((t) => t.date).filter(Boolean).sort();
    const items = db.items().filter((i) => !i.archived);
    return {
      today: today(now),
      shopRate: usd(s.shopRateCents), amberBandPercent: Math.round((s.amberBand ?? 0.1) * 100),
      overheadTargetPercent: (s.overheadTarget || []).map((x) => Math.round(x * 100)),
      weekTargetHours: s.weekTargetHours,
      jobsByStatus: count((j) => statusLabel(j.status)), jobsByType: count((j) => workTypeLabel(j.jobType, s.workTypes)),
      clients: db.clients().length,
      timeRecords: { count: dates.length, first: dates[0] || null, last: dates[dates.length - 1] || null },
      overheadCategories: s.overheadCategories.map((c) => ({ id: c.id, name: c.name, notShopWork: !!c.notShop, ...(c.tracked === false ? { personal: true } : {}), ...(c.retired ? { pastTimeOnly: true } : {}), ...(c.parts?.length ? { parts: c.parts.filter((p) => !p.retired).map((p) => p.name) } : {}) })),
      ideaLists: db.lists?.().map((l) => ({ id: l.id, name: l.name, group: l.group })),
      workingHours: s.workingDay, workDays: s.workDays?.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]),
      inventory: { items: items.length, low: items.filter((i) => isLow(i)).length, stalePrices: items.filter((i) => isStale(i, s.stalePriceDays, now)).length },
      starterTemplate: s.phaseTemplate.map((p) => ({ n: p.n, name: p.name, optional: !!p.optional, billable: p.billable !== false, estHours: hrs(p.estMinutes || 0) })),
      typeTemplates: (s.typeTemplates || []).map((t) => t.type),
      savedTemplates: (s.templates || []).map((t) => ({ name: t.name, phases: t.phases.map((p) => ({ name: p.name, tasks: p.steps })) })),
      jobTypes: (s.workTypes || DEFAULT_WORK_TYPES).map((t) => ({ label: workTypeLabel(t.id, s.workTypes), name: t.name })),
    };
  },

  find_jobs(db, q = {}) {
    const s = db.settings();
    let list = db.jobs();
    if (q.text) list = list.filter((j) => hit([...jobNames(j), j.type, j.notes, db.client(j.clientId)?.name], q.text));
    if (q.status?.length) list = list.filter((j) => q.status.includes(j.status));
    if (q.type) list = list.filter((j) => ofType(j, q.type, s));
    if (q.clientId) list = list.filter((j) => j.clientId === q.clientId);
    if (q.hasQuote != null) list = list.filter((j) => (j.quoteCents != null) === !!q.hasQuote);
    if (q.from || q.to) list = list.filter((j) => { const a = j.startDate || j.endDate; const b = j.endDate || j.startDate; return (!q.from || (b && b >= q.from)) && (!q.to || (a && a <= q.to)); });
    let rows = list.map((j) => jobRow(db, j, s));
    const by = {
      rate: (a, b) => (a.rateSoFar ?? 1e9) - (b.rateSoFar ?? 1e9),
      profit: (a, b) => (a.runningProfit ?? 1e12) - (b.runningProfit ?? 1e12),
      hours: (a, b) => (b.hours || 0) - (a.hours || 0),
      recent: (a, b) => (b.end || b.start || '').localeCompare(a.end || a.start || ''),
    }[q.sort] || ((a, b) => (b.end || b.start || '').localeCompare(a.end || a.start || ''));
    rows.sort(by);
    const total = rows.length;
    rows = rows.slice(0, clamp(q.limit, 1, 80, 25));
    return { total, shown: rows.length, jobs: rows };
  },

  job_detail(db, { jobId } = {}, now) {
    const j = db.job(jobId);
    if (!j) return { error: `No job with id ${jobId}. Use find_jobs.` };
    const s = db.settings();
    const own = db.entriesForJob(j.id);
    const lead = db.leadEntriesFor(j.id);
    const phases = phaseActuals(j, [...own, ...lead], now).map((p) => ({ n: p.n, name: p.name, on: p.on, billable: p.billable, estHours: hrs(p.estMinutes), actualHours: hrs(p.minutes) }));
    const pulls = new Map();
    for (const m of db.movesForJob(j.id)) {
      const k = m.itemId || m.itemName;
      const r = pulls.get(k) || { item: m.itemName || db.item(m.itemId)?.name || 'Item', unit: m.unit || '', qty: 0, costCents: 0 };
      r.qty += -(m.qty || 0); r.costCents += Math.round(-(m.qty || 0) * (m.unitCostCents || 0));
      pulls.set(k, r);
    }
    const months = new Map();
    for (const t of own) { const k = (t.date || '').slice(0, 7); months.set(k, (months.get(k) || 0) + entryMinutes(t, now)); }
    const tasks = db.tasksForJob ? db.tasksForJob(j.id) : [];
    return {
      ...jobRow(db, j, s),
      town: town(j.address || db.client(j.clientId)?.address),
      notes: j.notes ? String(j.notes).slice(0, 1500) : '',
      legacyTotals: j.legacy ? { hours: hrs(j.legacy.ownerMinutes), materials: usd(j.legacy.materialsCents), hiredLabor: usd(j.legacy.hiredLaborCents) } : undefined,
      originalQuote: j.changeOrders?.length ? usd(originalQuote(j)) : undefined,
      changeOrders: j.changeOrders?.length ? j.changeOrders.map((c) => ({ date: c.date || null, description: c.description || '', amount: usd(c.amountCents), extraHours: hrs(c.estMinutes) || undefined, extraMaterials: usd(c.materialsCents) || undefined })) : undefined,
      mergedJobs: j.mergedFrom?.length ? j.mergedFrom.map((m) => ({ name: m.name, quote: usd(m.quoteCents), mergedOn: (m.at || '').slice(0, 10) })) : undefined,
      leadAndDesignHours: hrs(lead.reduce((a, t) => a + entryMinutes(t, now), 0)),
      phases,
      stockPulled: [...pulls.values()].filter((r) => r.qty).map((r) => ({ item: r.item, qty: Math.round(r.qty * 100) / 100, unit: r.unit, cost: usd(r.costCents) })),
      jobCosts: db.costsForJob(j.id).map((c) => ({ vendor: c.vendor || '', description: c.description || '', amount: usd(c.amountCents), date: c.date || null })),
      hoursByMonth: Object.fromEntries([...months].sort().map(([k, m]) => [k, hrs(m)])),
      openTasks: tasks.filter((t) => !t.done).slice(0, 20).map((t) => t.title),
    };
  },

  shop_rate_report(db, q = {}, now) {
    const s = db.settings();
    const entries = db.timeEntries();
    const rows = db.jobs().filter((j) => j.status === 'closed' && (!q.type || ofType(j, q.type, s))).map((job) => {
      const own = db.entriesForJob(job.id);
      return { job, actuals: db.actualsFor(job), phases: phaseActuals(job, own, now), lastDate: own.reduce((m, t) => (t.date > m ? t.date : m), job.startDate || '') };
    });
    const billed = (t) => isBilled(t, db.job(t.jobId));
    const notShop = s.overheadCategories.filter((c) => c.notShop).map((c) => c.id);
    const r = shopRateReport({ jobs: rows, entries, from: q.from || null, to: q.to || null, settings: s, now, notShop, billed });
    const all = q.type ? shopRateReport({ jobs: [], entries, from: q.from || null, to: q.to || null, settings: s, now, notShop, billed }) : r;
    const name = (id) => s.overheadCategories.find((c) => c.id === id)?.name || id;
    return {
      shopRate: usd(s.shopRateCents),
      closedJobsWithQuote: r.jobs.length, closedJobsWithHoursButNoQuote: r.missingQuote,
      pooledEffectiveRate: rateUsd(r.average), vsShopRate: r.status ? STATUS_WORD[r.status] : null,
      byType: r.byType.map((t) => ({ type: t.type, jobs: t.count, rate: rateUsd(t.rate) })),
      phaseOverrun: r.overrun.slice(0, 13).map((o) => ({ phase: o.name, jobs: o.jobs, estHours: hrs(o.est), actualHours: hrs(o.actual), overPercent: Math.round(o.ratio * 100) })),
      billedShareOfHours: all.billed.share == null ? null : Math.round(all.billed.share * 100) / 100,
      jobHours: hrs(all.billed.jobMinutes), allShopHours: hrs(all.billed.allMinutes),
      overheadByCategory: all.overhead.byCategory.map((c) => ({ category: name(c.id), hours: hrs(c.minutes), share: Math.round(c.share * 100) / 100 })),
      notCountedAsShopWork: notShop.map(name),
      earnedPerHourWorked: rateUsd(r.average != null && all.billed.share != null ? r.average * all.billed.share : null),
      jobs: r.jobs.slice(0, 60).map((d) => ({ id: d.job.id, name: d.job.name, type: workTypeLabel(d.job.jobType, s.workTypes), oldKind: d.job.type || undefined, end: d.job.endDate || d.lastDate || null, quote: usd(d.job.quoteCents), materials: usd(d.actuals.materialsCents), hours: hrs(d.minutes), rate: rateUsd(d.rate) })),
    };
  },

  time_summary(db, { from, to, groupBy } = {}, now) {
    const s = db.settings();
    const groups = new Map();
    let total = 0;
    for (const t of db.timeEntries()) {
      if (!t.date || (from && t.date < from) || (to && t.date > to)) continue;
      const m = entryMinutes(t, now);
      total += m;
      let k;
      if (groupBy === 'job') k = t.jobId ? (db.job(t.jobId)?.name || 'Deleted job') : `Overhead: ${s.overheadCategories.find((c) => c.id === t.overhead)?.name || t.overhead || 'other'}`;
      else if (groupBy === 'overhead') k = isBilled(t, db.job(t.jobId)) ? 'Job work' : (s.overheadCategories.find((c) => c.id === overheadOf(t))?.name || overheadOf(t));
      else if (groupBy === 'week') k = weekStart(t.date);
      else if (groupBy === 'month') k = t.date.slice(0, 7);
      else k = t.date;
      groups.set(k, (groups.get(k) || 0) + m);
    }
    const order = ['week', 'month', 'day'].includes(groupBy) ? [...groups].sort((a, b) => a[0].localeCompare(b[0])) : [...groups].sort((a, b) => b[1] - a[1]);
    return { from, to, totalHours: hrs(total), groups: order.slice(0, 120).map(([k, m]) => ({ [groupBy]: k, hours: hrs(m) })) };
  },

  find_items(db, q = {}, now) {
    const s = db.settings();
    let list = db.items();
    if (!q.includeArchived) list = list.filter((i) => !i.archived);
    if (q.text) list = list.filter((i) => hit([i.name, i.code, i.supplierCode, i.supplier, i.kind], q.text));
    if (q.category) list = list.filter((i) => i.category === q.category);
    if (q.supplier) list = list.filter((i) => lc(i.supplier).includes(lc(q.supplier)));
    if (q.low) list = list.filter((i) => isLow(i));
    if (q.stale) list = list.filter((i) => isStale(i, s.stalePriceDays, now));
    const total = list.length;
    return { total, items: list.slice(0, clamp(q.limit, 1, 80, 30)).map((i) => ({
      id: i.id, name: i.name, code: i.code || undefined, supplierCode: i.supplierCode || undefined, supplier: i.supplier || undefined,
      category: i.category, kind: i.kind || undefined, unit: i.unit, onHand: i.onHand ?? 0, lowAt: i.lowAt ?? undefined,
      averageCost: usd(i.avgCostCents), lastPrice: usd(i.lastPriceCents), lastBought: i.lastPurchaseAt || null, favorite: i.favorite || undefined, archived: i.archived || undefined,
    })) };
  },

  item_history(db, { itemId, limit } = {}) {
    const i = db.item(itemId);
    if (!i) return { error: `No item with id ${itemId}. Use find_items.` };
    const moves = db.movesForItem(itemId).slice(0, clamp(limit, 1, 100, 40));
    return { item: i.name, unit: i.unit, onHand: i.onHand ?? 0, averageCost: usd(i.avgCostCents), moves: moves.map((m) => ({
      kind: m.kind, date: (m.at || '').slice(0, 10), qty: m.qty, unitCost: usd(m.unitCostCents), invoicePrice: usd(m.invoiceUnitCents),
      job: m.jobId ? db.job(m.jobId)?.name || null : undefined, supplier: m.supplier || undefined, po: m.poNumber || undefined,
    })) };
  },

  find_clients(db, { text } = {}) {
    const list = db.clients().filter((c) => hit([c.name, c.contactName], text || ''));
    return { total: list.length, clients: list.slice(0, 25).map((c) => ({ id: c.id, name: c.name, town: town(c.address), jobs: db.jobsForClient(c.id).length })) };
  },

  purchase_orders(db, { supplier } = {}) {
    const list = db.purchaseOrders().filter((p) => p.status !== 'received' && (!supplier || lc(p.supplier).includes(lc(supplier))));
    return { orders: list.map((p) => ({ poId: p.id, number: p.number || null, status: p.status === 'list' ? 'shopping list' : p.status, supplier: p.supplier || '', ordered: p.orderedAt || null,
      lines: (p.lines || []).map((l) => ({ itemId: l.itemId, item: db.item(l.itemId)?.name || 'Deleted item', qty: l.qty, received: l.received || 0, poPrice: usd(l.poPriceCents) })) })) };
  },
};

/** Run a read tool. Returns a plain object (sent back to Claude as JSON). */
export function runReadTool(name, input, db, now = Date.now()) {
  const fn = READERS[name];
  if (!fn) return { error: `Unknown tool ${name}` };
  try { return fn(db, input || {}, now); } catch (e) { return { error: String(e?.message || e) }; }
}

// ---------- proposals ----------
// A proposal: { kind, title, lines: [text], note, data } where data is what data/claude.js writes.
// Validation errors are thrown as Error(message) and returned to Claude so it can fix the call.

function phasesFrom(list, base) {
  if (!Array.isArray(list) || !list.length) throw new Error('phases must list at least one phase');
  return markUnbilled(list.map((p, k) => {
    const tpl = base.find((b) => (p.n != null && b.n === p.n) || lc(b.name) === lc(p.name)) || {};
    const name = String(p.name || tpl.name || '').trim();
    if (!name) throw new Error(`phase ${k + 1} needs a name`);
    return {
      n: Number.isFinite(Number(p.n)) ? Number(p.n) : (tpl.n ?? k),
      name,
      on: p.on !== false,
      optional: p.optional ?? !!tpl.optional,
      billable: p.billable ?? (tpl.billable !== false),
      estMinutes: toMinutes(p.estHours),
      steps: Array.isArray(p.steps) ? p.steps.map(String).filter(Boolean) : [...(tpl.steps || [])],
    };
  }));
}
const hoursText = (phases) => phases.filter((p) => p.on !== false && p.estMinutes).map((p) => `${p.name} ${hrs(p.estMinutes)} h`).join(' · ');

const BUILDERS = {
  ...PLAN_BUILDERS,

  propose_purchase(db, q) {
    if (!Array.isArray(q.lines) || !q.lines.length) throw new Error('lines must list at least one line');
    const po = q.poId ? db.purchaseOrder(q.poId) : null;
    if (q.poId && !po) throw new Error(`No purchase order with poId ${q.poId}. Use purchase_orders, or leave poId out.`);
    const lines = q.lines.map((l, k) => {
      const qty = Number(l.qty);
      const unitCents = toCents(l.unitPrice);
      if (!(qty > 0)) throw new Error(`line ${k + 1}: qty must be more than 0`);
      if (unitCents == null || unitCents < 0) throw new Error(`line ${k + 1}: unitPrice must be a dollar amount`);
      if (l.itemId) {
        const it = db.item(l.itemId);
        if (!it) throw new Error(`line ${k + 1}: no item with id ${l.itemId}. Use find_items or newItem.`);
        return { itemId: it.id, name: it.name, unit: it.unit, qty, unitCents, printed: l.printed || '' };
      }
      const n = l.newItem;
      if (!n?.name || !n.category || !n.unit) throw new Error(`line ${k + 1}: needs itemId or newItem with name, category and unit`);
      return { newItem: { name: String(n.name).trim(), category: n.category, unit: n.unit, kind: n.kind || '', supplierCode: n.supplierCode || '' }, name: String(n.name).trim(), unit: n.unit, qty, unitCents, printed: l.printed || '' };
    });
    const taxCents = Math.max(0, toCents(q.tax) || 0);
    const freightCents = Math.max(0, toCents(q.freight) || 0);
    const sub = lines.reduce((a, l) => a + Math.round(l.qty * l.unitCents), 0);
    const fresh = lines.filter((l) => l.newItem).length;
    return {
      kind: 'purchase',
      title: `Record ${q.supplier || 'the'} ${q.invoiceNo ? `invoice ${q.invoiceNo}` : 'receipt'}${po ? ` against ${po.number || 'the open order'}` : ''}`,
      lines: [
        ...lines.map((l) => `${l.qty} ${l.unit} ${l.name}${l.newItem ? ' (new item)' : ''} at $${(l.unitCents / 100).toFixed(2)}`),
        `Subtotal $${(sub / 100).toFixed(2)}${taxCents ? ` · tax $${(taxCents / 100).toFixed(2)}` : ''}${freightCents ? ` · freight $${(freightCents / 100).toFixed(2)}` : ''} · total $${((sub + taxCents + freightCents) / 100).toFixed(2)}`,
        `Opens the receive screen filled in${fresh ? `, after adding ${fresh} new ${fresh === 1 ? 'item' : 'items'} to inventory` : ''}. You check it and press Mark received.`,
      ],
      note: q.note || '',
      data: { supplier: String(q.supplier || po?.supplier || '').trim(), poId: po?.id || null, invoiceNo: q.invoiceNo || '', date: q.date || null, taxCents, freightCents, lines },
    };
  },

  propose_job_cost(db, q) {
    const j = db.job(q.jobId);
    if (!j) throw new Error(`No job with id ${q.jobId}. Use find_jobs.`);
    const amountCents = toCents(q.amount);
    if (!(amountCents > 0)) throw new Error('amount must be more than 0');
    return {
      kind: 'jobCost',
      title: `Add a cost to ${j.name}`,
      lines: [`${q.vendor || q.description || 'Cost'}: $${(amountCents / 100).toFixed(2)}${q.date ? ` on ${q.date}` : ''}`, q.vendor && q.description ? q.description : null].filter(Boolean),
      note: '',
      data: { jobId: j.id, vendor: String(q.vendor || '').trim(), description: String(q.description || '').trim(), amountCents, date: q.date || null },
    };
  },

  propose_job_template(db, q) {
    const s = db.settings();
    const phases = phasesFrom(q.phases, s.phaseTemplate);
    const billable = phases.filter((p) => p.on !== false && p.billable !== false).reduce((a, p) => a + p.estMinutes, 0);
    return {
      kind: 'template',
      title: q.jobType ? `Job template for ${q.jobType}` : 'Replace the starter template for every new job',
      lines: [`${phases.length} phases, ${hrs(billable)} billable hours`, hoursText(phases), q.jobType && (s.typeTemplates || []).some((t) => t.type === q.jobType) ? `Replaces the ${q.jobType} template you have now.` : null, q.jobType ? `Used when you start a new ${q.jobType} job. Existing jobs don't change.` : 'Existing jobs don\'t change.'].filter(Boolean),
      note: q.basis || '',
      data: { jobType: q.jobType ? String(q.jobType).trim() : null, phases, basis: q.basis || '' },
    };
  },

  propose_estimate(db, q) {
    const s = db.settings();
    const quoteCents = toCents(q.quote);
    if (!(quoteCents > 0)) throw new Error('quote must be more than 0');
    const materialsEstimateCents = Math.max(0, toCents(q.materialsEstimate) || 0);
    let existing = null;
    if (q.jobId) {
      existing = db.job(q.jobId);
      if (!existing) throw new Error(`No job with id ${q.jobId}`);
    } else {
      if (!q.name) throw new Error('name is needed for a new job');
      if (q.clientId && !db.client(q.clientId)) throw new Error(`No client with id ${q.clientId}. Use find_clients, or give newClientName.`);
      if (!q.clientId && !q.newClientName) throw new Error('give clientId (find_clients) or newClientName');
    }
    const type = q.type || existing?.type || null;
    const base = (type && (s.typeTemplates || []).find((t) => t.type === type)?.phases) || existing?.phases || s.phaseTemplate;
    const phases = phasesFrom(q.phases, base);
    const estMin = estimatedMinutes({ phases });
    const rate = estMin ? (quoteCents - materialsEstimateCents) / (estMin / 60) : null;
    const client = q.clientId ? db.client(q.clientId)?.name : (existing ? db.client(existing.clientId)?.name : q.newClientName);
    return {
      kind: 'estimate',
      title: existing ? `New estimate on ${existing.name}` : `New job: ${q.name}${client ? ` for ${client}` : ''}${!q.clientId && q.newClientName ? ' (new client)' : ''}`,
      lines: [
        `Quote $${Math.round(quoteCents / 100).toLocaleString('en-US')} · materials $${Math.round(materialsEstimateCents / 100).toLocaleString('en-US')} · ${hrs(estMin)} h`,
        rate != null ? `Earns $${Math.round(rate / 100)}/h at the estimate (shop rate $${Math.round(s.shopRateCents / 100)}/h)` : null,
        hoursText(phases),
      ].filter(Boolean),
      note: q.basis || '',
      data: { jobId: existing?.id || null, clientId: q.clientId || null, newClientName: q.clientId ? null : (q.newClientName || null), name: q.name || null, type, quoteCents, materialsEstimateCents, estMinutes: estMin, phases, basis: q.basis || '' },
    };
  },

  propose_shop_rate(db, q) {
    const cents = toCents(q.rate);
    if (!(cents >= 1000 && cents <= 100000)) throw new Error('rate must be between $10 and $1,000 an hour');
    const s = db.settings();
    return { kind: 'shopRate', title: `Change the shop rate to $${(cents / 100).toFixed(cents % 100 ? 2 : 0)}/h`, lines: [`Now $${(s.shopRateCents / 100).toFixed(0)}/h. Every job's labor value and rate colour use it.`], note: q.why || '', data: { shopRateCents: cents } };
  },
};

/** Turn a propose_* call into a proposal card. Throws Error(message) if the input can't be used. */
export function buildProposal(name, input, db, now = Date.now()) {
  const fn = BUILDERS[name];
  if (!fn) throw new Error(`Unknown proposal ${name}`);
  return fn(db, input || {}, now);
}
