// Job profit maths. Pure functions, no DOM, so they run under `node --test`.
// Source: design/HANDOFF-SPEC.md section 3, overridden by design/HANDOFF-ADDENDUM.md section A.
//
// All money in integer cents, all time in minutes, rates in cents per hour.
//
//   materials so far = stock pulls + job costs (outsourcing, one-offs) + legacy (Airtable) costs
//   rate so far      = (quote − materials so far) ÷ hours so far
//   projected rate   = (quote − projected materials) ÷ (hours so far + remaining estimated hours)
//   running profit   = quote − hours × shop rate − materials so far
//
// Colour (good / warn / bad) comes from the PROJECTED rate:
//   good ≥ shop rate, warn ≥ shop rate × (1 − amber band), bad below that.
// Running profit below $0 is always flagged separately (addendum A.1).

export const DEFAULT_SHOP_RATE_CENTS = 7500;
export const DEFAULT_AMBER_BAND = 0.1;

/** Billable estimated minutes: phases switched on, excluding non-billable (overhead) phases. */
export function estimatedMinutes(job) {
  if (!job?.phases?.length) return job?.estMinutes ?? 0;
  return job.phases
    .filter((p) => p.on !== false && p.billable !== false)
    .reduce((sum, p) => sum + (p.estMinutes || 0), 0);
}

/**
 * Collect actuals for one job from the hub's records.
 * Later phases add timeEntries, stockMoves and jobCosts; Phase 1 has legacy totals only.
 */
export function jobActuals(job, { timeEntries = [], stockMoves = [], jobCosts = [] } = {}) {
  const legacy = job.legacy || {};
  let minutes = legacy.ownerMinutes || 0;
  let stockCents = 0;
  let otherCents = (legacy.materialsCents || 0) + (legacy.hiredLaborCents || 0);

  for (const t of timeEntries) {
    if (t.jobId !== job.id || !t.start || !t.end) continue;
    minutes += Math.max(0, (Date.parse(t.end) - Date.parse(t.start)) / 60000);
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
  return { minutes: Math.round(minutes), stockCents, otherCents, materialsCents: stockCents + otherCents };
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
 * @param {object} job  { quoteCents, materialsEstimateCents, phases[] }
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
  const projectedRate = quote == null || projHours === 0 ? null : (quote - projMaterials) / projHours;

  return {
    quoteCents: quote,
    minutes,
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
  };
}

/**
 * Quote check on the New job screen (spec 10.8): the rate the quote earns at the estimate.
 * Returns { estMinutes, laborCents, marginCents, rate, status }.
 */
export function quoteCheck({ quoteCents, materialsEstimateCents = 0, phases }, settings = {}) {
  const shopRate = settings.shopRateCents ?? DEFAULT_SHOP_RATE_CENTS;
  const estMin = estimatedMinutes({ phases });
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
