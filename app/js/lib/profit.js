// Job profit maths. Pure functions, no DOM, so they run under `node --test`.
// Source: design/HANDOFF-SPEC.md section 3, overridden by design/HANDOFF-ADDENDUM.md section A.
//
// All money in integer cents, all time in minutes, rates in cents per hour.
//
//   materials so far = stock pulls + job costs (outsourcing, one-offs) + legacy (Airtable) costs
//   rate so far      = (quote − materials so far) ÷ hours so far
//   projected rate   = (quote − projected materials) ÷ (hours so far + remaining estimated hours)
//   running profit   = quote − hours × shop rate − materials so far
//   A complete job has nothing left to project: its projected rate IS the rate so far (the final
//   rate), from actual hours and materials only. Estimates never fill in for what wasn't entered.
//
// Colour (good / warn / bad) comes from the PROJECTED rate:
//   good ≥ shop rate, warn ≥ shop rate × (1 − amber band), bad below that.
// Running profit below $0 is always flagged separately (addendum A.1).

import { entryMinutes, weekStart, addDays, isBilled, overheadOf } from './time.js';
import { workTypeLabel } from './job-lists.js';

export const DEFAULT_SHOP_RATE_CENTS = 7500;
export const DEFAULT_AMBER_BAND = 0.1;

/**
 * Billable estimated minutes. A job has one time estimate (job.estMinutes), and that's what every
 * money figure uses. Jobs saved before that (v0.6 and earlier) have hours on their phases only: those
 * add up until the job is next saved, counting phases switched on and leaving out overhead ones.
 */
export function estimatedMinutes(job) {
  if (job?.estMinutes != null) return job.estMinutes;
  return (job?.phases || [])
    .filter((p) => p.on !== false && p.billable !== false)
    .reduce((sum, p) => sum + (p.estMinutes || 0), 0);
}

/**
 * A phase's own estimate: optional, and only for comparing with the hours clocked on that phase and
 * sharing out the schedule. Money always uses the job's estimate (estimatedMinutes), never these.
 */
export function phaseEstimate(phase) {
  return phase.on === false ? 0 : (phase.estMinutes || 0);
}

// ---------- Change orders ----------
// job.changeOrders = [{ id, date, description, amountCents, estMinutes, materialsCents }], where hours and
// materials are optional extras. The job's own quoteCents, estMinutes and materialsEstimateCents always
// INCLUDE them, so every figure in the hub counts change orders without knowing about them. The original
// quote is worked out from the two, and a credit is a negative amount.

const add = (list, key) => (list || []).reduce((n, c) => n + (c[key] || 0), 0);

/** What a job's change orders add up to: { count, amountCents, estMinutes, materialsCents }. */
export function changeOrderTotals(job) {
  const list = job?.changeOrders || [];
  return { count: list.length, amountCents: add(list, 'amountCents'), estMinutes: add(list, 'estMinutes'), materialsCents: add(list, 'materialsCents') };
}
/** The quote before any change orders, or null when the job has none yet. */
export const originalQuote = (job) => (job?.quoteCents == null ? null : job.quoteCents - add(job.changeOrders, 'amountCents'));
/** The job's quote when its original quote becomes `cents`. */
export const quoteFromOriginal = (job, cents) => (cents == null ? null : cents + add(job.changeOrders, 'amountCents'));

/** The fields a new list of change orders gives a job. One without a quote still has none: change orders alone aren't its price. */
export function withChangeOrders(job, list) {
  const was = changeOrderTotals(job);
  const now = changeOrderTotals({ changeOrders: list });
  const mat = now.materialsCents - was.materialsCents;
  return {
    changeOrders: list,
    quoteCents: job.quoteCents == null ? null : job.quoteCents + now.amountCents - was.amountCents,
    estMinutes: estimatedMinutes(job) + now.estMinutes - was.estMinutes,
    materialsEstimateCents: job.materialsEstimateCents == null && !mat ? null : (job.materialsEstimateCents || 0) + mat,
  };
}

/** Quote, estimates and change orders of two jobs made into one. A quote or estimate neither has stays empty. */
export function combinedMoney(a, b) {
  const sum = (key) => (a[key] == null && b[key] == null ? null : (a[key] || 0) + (b[key] || 0));
  return {
    quoteCents: sum('quoteCents'),
    materialsEstimateCents: sum('materialsEstimateCents'),
    estMinutes: estimatedMinutes(a) + estimatedMinutes(b),
    changeOrders: [...(a.changeOrders || []), ...(b.changeOrders || [])],
  };
}

/**
 * Collect actuals for one job from the hub's records: legacy (Airtable) totals, time entries
 * (a running clock counts up to `now`), stock pulls net of returns, and other job costs.
 * Time on phases that aren't billed is kept apart, in unbilledMinutes: it's overhead, not labor.
 */
export function jobActuals(job, { timeEntries = [], stockMoves = [], jobCosts = [], now = Date.now() } = {}) {
  const legacy = job.legacy || {};
  let minutes = legacy.ownerMinutes || 0;
  let unbilled = 0;
  let stockCents = 0;
  let otherCents = (legacy.materialsCents || 0) + (legacy.hiredLaborCents || 0);

  for (const t of timeEntries) {
    if (t.jobId !== job.id) continue;
    if (isBilled(t, job)) minutes += entryMinutes(t, now); else unbilled += entryMinutes(t, now);
  }
  for (const m of stockMoves) {
    // A pull is a negative qty against the job; a return is positive.
    if (m.jobId !== job.id) continue;
    stockCents += Math.round(-(m.qty || 0) * (m.unitCostCents || 0));
  }
  for (const c of jobCosts) {
    if (c.jobId !== job.id) continue;
    otherCents += c.amountCents || 0;
  }
  return { minutes: Math.round(minutes), unbilledMinutes: Math.round(unbilled), stockCents, otherCents, materialsCents: stockCents + otherCents };
}

export function classify(rateCentsPerHour, shopRateCents = DEFAULT_SHOP_RATE_CENTS, amberBand = DEFAULT_AMBER_BAND) {
  if (rateCentsPerHour == null || !Number.isFinite(rateCentsPerHour)) return null;
  const r = Math.round(rateCentsPerHour);
  if (r >= shopRateCents) return 'good';
  if (r >= Math.round(shopRateCents * (1 - amberBand))) return 'warn';
  return 'bad';
}

/**
 * The full profit picture for a job.
 * @param {object} job  { quoteCents, materialsEstimateCents, estMinutes, status }
 * @param {object} actuals  { minutes, materialsCents }
 * @param {object} settings { shopRateCents, amberBand }
 */
export function jobProfit(job, actuals, settings = {}) {
  const shopRate = settings.shopRateCents ?? DEFAULT_SHOP_RATE_CENTS;
  const band = settings.amberBand ?? DEFAULT_AMBER_BAND;
  const quote = job.quoteCents ?? null;
  const minutes = actuals?.minutes || 0;
  const materials = actuals?.materialsCents || 0;
  const estMin = estimatedMinutes(job);
  const hours = minutes / 60;

  const laborCents = Math.round(hours * shopRate);
  const runningProfitCents = quote == null ? null : quote - laborCents - materials;
  const rateSoFar = quote == null || minutes === 0 ? null : (quote - materials) / hours;

  const remainingMin = Math.max(0, estMin - minutes);
  const projMaterials = Math.max(materials, job.materialsEstimateCents || 0);
  const projHours = (minutes + remainingMin) / 60;
  const closed = job.status === 'closed';
  const projectedRate = closed ? rateSoFar : quote == null || projHours === 0 ? null : (quote - projMaterials) / projHours;

  return {
    quoteCents: quote,
    minutes,
    unbilledMinutes: actuals?.unbilledMinutes || 0,
    estMinutes: estMin,
    percentOfEstimate: estMin ? minutes / estMin : null,
    overEstimate: estMin > 0 && minutes > estMin,
    laborCents,
    materialsCents: materials,
    runningProfitCents,
    losing: runningProfitCents != null && runningProfitCents < 0,
    rateSoFar,
    projectedRate,
    status: classify(projectedRate, shopRate, band),
    // Complete, expected to use materials, and none entered: the profit and final rate read too high.
    noMaterials: closed && materials <= 0 && (job.materialsEstimateCents || 0) > 0,
  };
}

/**
 * Quote check on the New job screen (spec 10.8): the rate the quote earns at the estimate.
 * Returns { estMinutes, laborCents, marginCents, rate, status }.
 */
export function quoteCheck({ quoteCents, materialsEstimateCents = 0, estMinutes, phases }, settings = {}) {
  const shopRate = settings.shopRateCents ?? DEFAULT_SHOP_RATE_CENTS;
  const estMin = estimatedMinutes({ estMinutes, phases });
  const laborCents = Math.round((estMin / 60) * shopRate);
  if (quoteCents == null || estMin === 0) {
    return { estMinutes: estMin, laborCents, marginCents: null, rate: null, status: null };
  }
  const rate = (quoteCents - materialsEstimateCents) / (estMin / 60);
  return {
    estMinutes: estMin,
    laborCents,
    marginCents: quoteCents - laborCents - materialsEstimateCents,
    rate,
    status: classify(rate, shopRate, settings.amberBand ?? DEFAULT_AMBER_BAND),
  };
}

export const STATUS_WORD = { good: 'On rate', warn: 'Close', bad: 'Below' };

// ---------- Hours by phase (estimate vs actual) ----------

/**
 * One row per job phase: { n, name, on, billable, estMinutes, minutes, overMinutes }.
 * Phase 0 (lead and design) collects overhead entries marked aboutJobId, which never bill.
 * Job entries with no phase land in a final row { n: null, name: 'No phase' } when there are any.
 */
export function phaseActuals(job, entries, now = Date.now()) {
  const byPhase = new Map();
  let none = 0;
  for (const t of entries) {
    const m = entryMinutes(t, now);
    if (t.jobId === job.id) {
      if (t.phase == null || !(job.phases || []).some((p) => p.n === t.phase)) none += m;
      else byPhase.set(t.phase, (byPhase.get(t.phase) || 0) + m);
    } else if (!t.jobId && t.aboutJobId === job.id) {
      byPhase.set(0, (byPhase.get(0) || 0) + m);
    }
  }
  const rows = (job.phases || []).map((p) => {
    const minutes = byPhase.get(p.n) || 0;
    const est = phaseEstimate(p);
    return { n: p.n, name: p.name, on: p.on !== false, billable: p.billable !== false, estMinutes: est, minutes, overMinutes: est ? Math.max(0, minutes - est) : 0 };
  });
  // Lead time stays visible on a job whose lead and design phase was renamed, billed or deleted.
  if (byPhase.get(0) && !rows.some((r) => r.n === 0)) rows.unshift({ n: 0, name: 'Lead and design', on: true, billable: false, estMinutes: 0, minutes: byPhase.get(0), overMinutes: 0 });
  if (none) rows.push({ n: null, name: 'No phase', on: true, billable: true, estMinutes: 0, minutes: none, overMinutes: 0 });
  return rows;
}

// ---------- Remaining margin by week (job profit detail chart) ----------

/**
 * Week by week: what's left of the quote after labor at the shop rate and materials so far.
 * Returns { weeks: [{ week, minutes, laborCents, materialsCents, remainingCents, planned }], plannedEndCents }.
 * `planned` runs in a straight line from the quote to the margin planned at estimate.
 */
export function marginByWeek(job, { timeEntries = [], stockMoves = [], jobCosts = [], now = Date.now() }, settings = {}) {
  const shopRate = settings.shopRateCents ?? DEFAULT_SHOP_RATE_CENTS;
  const quote = job.quoteCents ?? 0;
  const events = [];
  for (const t of timeEntries) if (t.jobId === job.id && t.date && isBilled(t, job)) events.push({ day: t.date, minutes: entryMinutes(t, now), cents: 0 });
  for (const m of stockMoves) if (m.jobId === job.id && m.at) events.push({ day: m.at.slice(0, 10), minutes: 0, cents: Math.round(-(m.qty || 0) * (m.unitCostCents || 0)) });
  for (const c of jobCosts) if (c.jobId === job.id && c.date) events.push({ day: c.date.slice(0, 10), minutes: 0, cents: c.amountCents || 0 });
  const plannedEndCents = quote - Math.round((estimatedMinutes(job) / 60) * shopRate) - (job.materialsEstimateCents || 0);
  if (!events.length) return { weeks: [], plannedEndCents };
  events.sort((a, b) => a.day.localeCompare(b.day));
  const first = weekStart(events[0].day);
  const last = weekStart(events[events.length - 1].day);
  const weeks = [];
  for (let w = first; w <= last; w = addDays(w, 7)) weeks.push({ week: w, minutes: 0, weekMinutes: 0, weekCents: 0, materialsCents: 0 });
  const idx = new Map(weeks.map((w, i) => [w.week, i]));
  for (const e of events) {
    const w = weeks[idx.get(weekStart(e.day))];
    w.weekMinutes += e.minutes;
    w.weekCents += e.cents;
  }
  let mins = 0; let mat = 0;
  weeks.forEach((w, i) => {
    mins += w.weekMinutes; mat += w.weekCents;
    w.minutes = mins;
    w.materialsCents = mat;
    w.laborCents = Math.round((mins / 60) * shopRate);
    w.remainingCents = quote - w.laborCents - mat;
    w.weekCostCents = Math.round((w.weekMinutes / 60) * shopRate) + w.weekCents;
    w.planned = weeks.length === 1 ? plannedEndCents : Math.round(quote + (plannedEndCents - quote) * ((i + 1) / weeks.length));
  });
  return { weeks, plannedEndCents };
}

// ---------- Shop rate report ----------

/** Effective rate a finished job earned: (quote − materials) ÷ hours. Null without a quote or hours. */
export function effectiveRate(job, actuals) {
  if (job.quoteCents == null || !actuals?.minutes) return null;
  return (job.quoteCents - (actuals.materialsCents || 0)) / (actuals.minutes / 60);
}

/**
 * Everything the Shop rate screen shows, for closed jobs whose end date falls in [from, to]
 * and time entries dated in [from, to]. ISO dates; either bound may be null.
 *   jobs:      [{ job, actuals, phases: phaseActuals rows }]
 *   entries:   time entries (job and overhead)
 *   notShop:   overhead category ids that aren't shop work (e.g. app development), left out of the hours
 *   billed:    (entry) => does it count as job labor (lib/time.js isBilled)
 * Returns { jobs, missingQuote, average, status, byType, overrun, billed, overhead, perHourWorked }.
 */
export function shopRateReport({ jobs = [], entries = [], from = null, to = null, settings = {}, now = Date.now(), notShop = [], billed = (t) => !!t.jobId }) {
  const shopRate = settings.shopRateCents ?? DEFAULT_SHOP_RATE_CENTS;
  const band = settings.amberBand ?? DEFAULT_AMBER_BAND;
  const inRange = (d) => !!d && (!from || d >= from) && (!to || d <= to);

  const done = [];
  let missingQuote = 0;
  for (const r of jobs) {
    const end = (r.job.endDate || r.lastDate || '').slice(0, 10);
    if (r.job.status !== 'closed' || !inRange(end)) continue;
    const rate = effectiveRate(r.job, r.actuals);
    if (rate == null) { if (r.actuals?.minutes) missingQuote++; continue; }
    done.push({ ...r, rate, marginCents: r.job.quoteCents - (r.actuals.materialsCents || 0), minutes: r.actuals.minutes });
  }
  const pool = (list) => {
    const minutes = list.reduce((s, x) => s + x.minutes, 0);
    const margin = list.reduce((s, x) => s + x.marginCents, 0);
    return minutes ? margin / (minutes / 60) : null;
  };
  const average = pool(done);

  const types = new Map();
  for (const d of done) {
    const k = workTypeLabel(d.job.jobType, settings.workTypes);
    if (!types.has(k)) types.set(k, []);
    types.get(k).push(d);
  }
  const byType = [...types].map(([type, list]) => {
    const rate = pool(list);
    return { type, count: list.length, rate, status: classify(rate, shopRate, band) };
  }).sort((a, b) => (b.rate ?? -1e9) - (a.rate ?? -1e9));

  // Overrun by phase, only where the phase had an estimate.
  const ph = new Map();
  for (const d of done) {
    // Only jobs whose hours were clocked by phase (not imported totals) say anything about phases.
    if (!(d.phases || []).some((p) => p.minutes > 0)) continue;
    for (const p of d.phases || []) {
      if (!p.estMinutes || !p.billable || p.n == null) continue;
      const k = p.name;
      const v = ph.get(k) || { name: k, n: p.n, est: 0, actual: 0, jobs: 0 };
      v.est += p.estMinutes; v.actual += p.minutes; v.jobs++;
      ph.set(k, v);
    }
  }
  const overrun = [...ph.values()].map((v) => ({ ...v, ratio: (v.actual - v.est) / v.est })).sort((a, b) => b.ratio - a.ratio);

  // Billed vs all hours, and overhead share by category.
  let jobMin = 0; let ohMin = 0;
  const cats = new Map();
  const skip = new Set(notShop);
  for (const t of entries) {
    if (!inRange(t.date) || (!t.jobId && skip.has(t.overhead))) continue;
    const m = entryMinutes(t, now);
    if (billed(t)) jobMin += m;
    else { ohMin += m; const k = overheadOf(t); cats.set(k, (cats.get(k) || 0) + m); }
  }
  const all = jobMin + ohMin;
  const billedShare = all ? jobMin / all : null;
  const overhead = {
    minutes: ohMin,
    share: all ? ohMin / all : null,
    byCategory: [...cats].map(([id, minutes]) => ({ id, minutes, share: minutes / all })).sort((a, b) => b.minutes - a.minutes),
  };
  return {
    jobs: done.sort((a, b) => a.rate - b.rate),
    missingQuote,
    average,
    status: classify(average, shopRate, band),
    byType,
    overrun,
    billed: { jobMinutes: jobMin, allMinutes: all, share: billedShare },
    overhead,
    // What an hour of any kind earned: job hours at the effective rate, spread over all hours worked.
    perHourWorked: average != null && billedShare != null ? average * billedShare : null,
  };
}

/** Job-hour rate needed to earn `targetCents` for every hour worked, at a billed share of hours. */
export function rateForTarget(targetCents, billedShare) {
  if (!billedShare) return null;
  return targetCents / billedShare;
}
