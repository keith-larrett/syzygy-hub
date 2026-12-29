// Purchase and job-use history for an inventory item, and the job side of the same history.
// Pure functions, no DOM, so they run under `node --test`.
//
// Two sources feed it:
//   hub moves      'receive' (a delivery on a PO), 'pull' and 'return' (stock to and from a job)
//   Airtable past  'history-buy' (a Purchase Orders row) and 'history-use' (a Job Orders row),
//                  brought in by scripts/airtable-history-to-import.mjs. They have no jobId and
//                  never count toward stock levels or job profit; jobLabel is the Airtable pick-list
//                  text (e.g. "Walter Katz - Pantry"), linked to a hub job by jobMatcher when possible.
//                  "Count in job cost" on a job copies its uses into jobCosts (historyId = the move's
//                  id), which count in profit like any other cost and leave the move and stock alone.
//                  Keith can correct an entry (ui/stock-entry-sheet.js); `editedAt` marks it so
//                  importing the file again leaves his correction alone.

import { qtyRound } from './inventory.js';

/** True for moves that are only a record of the past (never change counts or profit). */
export const isHistory = (m) => m?.kind === 'history-buy' || m?.kind === 'history-use';

const byAtDesc = (a, b) => (b.at || '').localeCompare(a.at || '');

/** Purchases of one item, newest first: { at, poNumber, supplier, qty, unitCostCents|null, note, source }. */
export function purchaseRows(moves) {
  return moves
    .filter((m) => m.kind === 'receive' || m.kind === 'history-buy')
    .map((m) => ({
      id: m.id, at: m.at, poNumber: m.poNumber || '', supplier: m.supplier || '', qty: m.qty || 0,
      unitCostCents: m.kind === 'receive' ? (m.unitCostCents ?? null) : null,
      note: m.note || '', source: m.kind === 'receive' ? 'hub' : 'airtable',
    }))
    .sort(byAtDesc);
}

/**
 * Uses of one item on jobs, newest first: { at, jobId|null, jobLabel, qty (positive), unitCostCents|null, note, source }.
 * A hub pull is shown net of anything returned from it; a pull returned in full drops out.
 * `matchJob(label, at)` links an Airtable label to a hub job id (or null).
 */
export function useRows(moves, matchJob = () => null) {
  const returned = new Map();
  for (const m of moves) if (m.kind === 'return' && m.returnOf) returned.set(m.returnOf, (returned.get(m.returnOf) || 0) + (m.qty || 0));
  const rows = [];
  for (const m of moves) {
    if (m.kind === 'pull') {
      const qty = -(m.qty || 0) - (returned.get(m.id) || 0);
      if (qty > 0) rows.push({ id: m.id, at: m.at, jobId: m.jobId || null, jobLabel: '', qty, unitCostCents: m.unitCostCents ?? null, note: m.note || '', source: 'hub' });
    } else if (m.kind === 'history-use') {
      const qty = -(m.qty || 0);
      if (!qty) continue;
      rows.push({ id: m.id, at: m.at, jobId: matchJob(m.jobLabel || '', m.at), jobLabel: m.jobLabel || m.platform || '', qty, unitCostCents: null, note: m.note || '', source: 'airtable' });
    }
  }
  return rows.sort(byAtDesc);
}

/**
 * Airtable uses to show on one job, oldest first: { move, cost|null }, where cost is the job cost
 * that counts it. A counted use stays with the job it was counted on, even if a rename changes the match.
 */
export function airtableUses(moves, jobId, { matchJob = () => null, costs = [] } = {}) {
  const counted = new Map(costs.filter((c) => c.historyId).map((c) => [c.historyId, c]));
  return moves
    .filter((m) => m.kind === 'history-use' && (counted.has(m.id) ? counted.get(m.id).jobId : matchJob(m.jobLabel || '', m.at)) === jobId)
    .map((move) => ({ move, cost: counted.get(move.id) || null }))
    .sort((a, b) => (a.move.at || '').localeCompare(b.move.at || ''));
}

/** What an Airtable use comes to at the item's average cost now, or null without a price. */
export function useCostCents(move, item) {
  const unit = item?.avgCostCents ?? item?.lastPriceCents;
  return unit == null ? null : Math.round(-(move.qty || 0) * unit);
}

/** The job cost that counts one Airtable use. With no price it starts at $0, to be typed in. */
export function useAsJobCost(move, item, jobId) {
  const unit = move.unit || item?.unit || '';
  return {
    jobId, historyId: move.id, source: 'airtable-use', vendor: 'Airtable inventory',
    description: `${item?.name || move.itemName || 'Material'}, ${-(move.qty || 0)}${unit ? ` ${unit}` : ''}`,
    amountCents: useCostCents(move, item) ?? 0, date: (move.at || '').slice(0, 10) || null, phase: null,
  };
}

/**
 * An edited entry: { patch, diff }. `patch` holds the changed fields of the move; `diff` is what the
 * change does to the stock count (a use of 14 corrected to 8 puts 6 back). `qty` is as shown on
 * screen, so uses are positive. Fields left out of `edit` stay as they are.
 */
export function editEntryMove(move, edit) {
  const patch = {};
  if (edit.qty != null) {
    const qty = move.kind === 'history-buy' ? edit.qty : -edit.qty;
    if (qty !== (move.qty || 0)) patch.qty = qty;
  }
  for (const k of ['at', 'note', 'poNumber', 'supplier']) if (edit[k] != null && edit[k] !== (move[k] || '')) patch[k] = edit[k];
  return { patch, diff: 'qty' in patch ? qtyRound(patch.qty - (move.qty || 0)) : 0 };
}

/** True when the item was counted after this entry, so the count on hand is already right without it. */
export function countedSince(move, moves) {
  // Airtable entries are all older than the hub, so any count made here came after them.
  return moves.some((m) => m.kind === 'count' && (isHistory(move) || (m.at || '') > (move.at || '')));
}

/** Number of different jobs (hub job or Airtable label) an item was used on. */
export function jobCount(rows) {
  return new Set(rows.map((r) => r.jobId || `label:${r.jobLabel.toLowerCase()}`)).size;
}

// ---------- Linking Airtable Job Order labels to hub jobs ----------
const STOP = new Set(['and', 'the', 'job', 'of', 'a', 'an', 'etc', 'order', 'materials', 'material', 'inc', 'corporation', 'corp', 'llc', 'co', 'mr', 'mrs', 'in']);

/** Lower-case words without punctuation, stop words or a plural s. */
export function words(s) {
  return String(s || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** One letter dropped or added (Gardener/Gardner, Kimberley/Kimberly), for words of 5+ letters. */
function oneApart(a, b) {
  if (a.length < b.length) [a, b] = [b, a];
  if (a.length - b.length !== 1 || b.length < 5) return false;
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i);
}
/** Words match when equal or one letter apart. */
const same = (a, b) => a === b || oneApart(a, b);
const hasWord = (set, w) => { for (const x of set) if (same(x, w)) return true; return false; };

/** "Walter Katz - Pantry" -> { who: 'Walter Katz', what: 'Pantry' }. */
export function splitLabel(label) {
  const parts = String(label || '').split(/\s+[-–›]\s+|\s+›\s*|\s*›\s+/);
  return { who: (parts[0] || '').trim(), what: parts.slice(1).join(' ').trim() };
}

/**
 * Build a function (label, at) -> jobId|null that links Airtable Job Order labels to hub jobs.
 * Needs the label's surname (its last client word) and at least half its client words in the
 * client's name or contact, then either the same
 * "Job NN" number (and batch), or at least half the job words in the job's name. Ties go to the
 * job that started nearest before the date. Unsure means null: the label still shows as written.
 */
export function jobMatcher(jobs, clients) {
  const byClient = new Map(clients.map((c) => [c.id, c]));
  // A job also answers to the names it had, or took over, in a merge.
  const cands = jobs.flatMap((j) => [j, ...(j.formerNames || []).map((name) => ({ ...j, name })), ...(j.mergedFrom || []).map((m) => ({ ...m, id: j.id }))].map((as) => {
    const c = byClient.get(j.clientId);
    return { j: as, who: new Set(words(`${c?.name || ''} ${c?.contactName || ''}`)), what: new Set(words(as.name)), clientId: j.clientId };
  }));
  const jobsPerClient = new Map();
  for (const j of jobs) jobsPerClient.set(j.clientId, (jobsPerClient.get(j.clientId) || 0) + 1);
  const cache = new Map();

  return (label, at = '') => {
    const key = `${label}|${String(at).slice(0, 10)}`;
    if (cache.has(key)) return cache.get(key);
    const { who, what } = splitLabel(label);
    const W = words(who).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
    const num = what.match(/\bjob\s*0*(\d+)/i)?.[1];
    const batch = what.match(/\bbatch\s*(\d+)/i)?.[1];
    const T = words(what.replace(/\bjob\s*\d+/i, '').replace(/\bbatch\s*\d+/i, '')).filter((w) => !/^\d+$/.test(w));
    let best = null;
    if (W.length) {
      for (const c of cands) {
        if (!hasWord(c.who, W[W.length - 1])) continue;
        const hits = W.filter((w) => hasWord(c.who, w)).length;
        if (hits / W.length < 0.5) continue;
        let score;
        if (num != null) {
          if (Number(c.j.number) !== Number(num)) continue;
          if (batch && !new RegExp(`batch\\s*${batch}\\b`, 'i').test(c.j.name || '')) continue;
          score = 10;
        } else if (T.length) {
          const overlap = T.filter((w) => hasWord(c.what, w)).length / T.length;
          if (overlap < 0.5) continue;
          score = overlap;
        } else {
          if (jobsPerClient.get(c.clientId) !== 1) continue;
          score = 0.5;
        }
        score += hits / W.length / 10;
        const start = c.j.startDate || '';
        const gap = at && start ? Math.abs(Date.parse(at.slice(0, 10)) - Date.parse(start)) / 864e5 : 1e6;
        const after = at && start && start.slice(0, 10) <= at.slice(0, 10);
        if (!best || score > best.score || (score === best.score && (after && !best.after || (after === best.after && gap < best.gap)))) {
          best = { score, gap, after, id: c.j.id };
        }
      }
    }
    const id = best?.id || null;
    cache.set(key, id);
    return id;
  };
}
