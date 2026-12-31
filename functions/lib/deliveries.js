// Deliveries on their way: carriers, tracking links and which ones to show when. Pure, no DOM.
//
// A delivery is { what, date (expected day), carrier (an id below, or ''), merchant (who it's from or
// brought by), tracking, window ("8 to 10 am"), notes, jobId, poId, blockId, done, deliveredOn }.
// blockId is the time set aside to unload it. While it has one, that block's day is the expected day,
// so moving the block (here or in Google) moves the delivery: read the day with `store.deliveryDay`.
import { addDays } from './time.js';
import { firstFreeSlot } from './plan.js';

export const CARRIERS = [
  { id: 'ups', name: 'UPS' },
  { id: 'usps', name: 'USPS' },
  { id: 'fedex', name: 'FedEx' },
  { id: 'amazon', name: 'Amazon' },
  { id: 'local', name: 'Local merchant' },
  { id: 'other', name: 'Other carrier' },
];
const bare = (tracking) => String(tracking || '').replace(/[\s-]/g, '').toUpperCase();

/** The carrier a tracking number belongs to, or null when the number doesn't say. */
export function detectCarrier(tracking) {
  const n = bare(tracking);
  if (/^1Z[A-Z0-9]{16}$/.test(n)) return 'ups';
  if (/^TB[ACM]\d{9,}$/.test(n)) return 'amazon';
  if (/^96\d{20}$/.test(n) || /^\d{12}$/.test(n) || /^\d{15}$/.test(n)) return 'fedex';
  if (/^(420\d{5}(\d{4})?)?9[1-5]\d{20}$/.test(n) || /^[A-Z]{2}\d{9}US$/.test(n)) return 'usps';
  return null;
}

/**
 * Where a tracking number can be followed: { url, orders }, or null. Amazon has no public page for its
 * own (TBA) numbers, so those open your Amazon orders (`orders`). An Amazon parcel sent by UPS, USPS or
 * FedEx opens that carrier's page.
 */
export function trackLink({ carrier, tracking }) {
  const n = bare(tracking);
  if (!n) return null;
  const by = !carrier || carrier === 'amazon' ? detectCarrier(n) || carrier : carrier;
  const q = encodeURIComponent(n);
  if (by === 'ups') return { url: `https://www.ups.com/track?tracknum=${q}`, orders: false };
  if (by === 'usps') return { url: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${q}`, orders: false };
  if (by === 'fedex') return { url: `https://www.fedex.com/fedextrack/?trknbr=${q}`, orders: false };
  if (by === 'amazon') return { url: 'https://www.amazon.com/gp/css/order-history', orders: true };
  return null;
}

/** Who's bringing it: "UPS", "Florida Southern Plywood", "UPS · Hafele". */
export function carrierText(d) {
  const named = d.carrier === 'local' || d.carrier === 'other';
  const c = CARRIERS.find((x) => x.id === d.carrier);
  return named ? d.merchant || c.name : [c?.name, d.merchant].filter(Boolean).join(' · ');
}

/**
 * Deliveries still to come, oldest first: { late, soon, later }. `soon` is today and the next `days`
 * days. dayOf(d) gives the expected day.
 */
export function upcoming(list, today, { days = 7, dayOf = (d) => d.date } = {}) {
  const open = list.filter((d) => !d.done).sort((a, b) => dayOf(a).localeCompare(dayOf(b)) || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const end = addDays(today, days);
  return {
    late: open.filter((d) => dayOf(d) < today),
    soon: open.filter((d) => dayOf(d) >= today && dayOf(d) <= end),
    later: open.filter((d) => dayOf(d) > end),
  };
}
/**
 * The first time to suggest for unloading: trucks don't come before 8, nor earlier today.
 * busy: [{ a, b }] that day. today and minute: now.
 */
export function unloadStart(busy, date, minutes, { dayStart, dayEnd, today, minute }) {
  const from = Math.max(dayStart, 8 * 60, date === today ? Math.ceil(minute / 15) * 15 : 0);
  return Math.min(1425, firstFreeSlot(busy, from, minutes, dayEnd));
}
/** Delivered ones, latest first. */
export const delivered = (list) => list.filter((d) => d.done).sort((a, b) => (b.deliveredOn || '').localeCompare(a.deliveredOn || '') || (b.updatedAt || '').localeCompare(a.updatedAt || ''));

/** Does a delivery match what's typed? Every word has to be somewhere on it. `extra`: its job, its order. */
export function matches(d, text, extra = []) {
  const on = [d.what, carrierText(d), d.merchant, d.tracking, bare(d.tracking), d.notes, d.window, ...extra].filter(Boolean).join(' ').toLowerCase();
  return String(text || '').toLowerCase().split(/\s+/).every((w) => on.includes(w));
}
