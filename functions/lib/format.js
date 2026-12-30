// Money is stored in integer cents. Time in minutes. Dates as ISO strings (YYYY-MM-DD or full ISO).

const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const moneyFmt0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** 123456 -> "$1,234.56"; negative -> "-$1,234.56"; null -> "—" */
export function money(cents, { whole = false } = {}) {
  if (cents == null || Number.isNaN(cents)) return '—';
  const f = whole ? moneyFmt0 : moneyFmt;
  return f.format(cents / 100);
}

/** dollars per hour from cents per hour: 8167 -> "$81.67/h" */
export function rate(centsPerHour) {
  if (centsPerHour == null || !Number.isFinite(centsPerHour)) return '—';
  return `${money(Math.round(centsPerHour))}/h`;
}

/** Parse "$8,400.00", "8400", "8,400.5" -> cents. Empty -> null. Invalid -> NaN. */
export function parseMoney(text) {
  if (text == null) return null;
  const s = String(text).replace(/[$,\s]/g, '');
  if (s === '') return null;
  if (!/^-?\d*(\.\d{0,2})?$/.test(s) || s === '-' || s === '.') return NaN;
  const neg = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  return neg ? -cents : cents;
}

/** cents -> "8400.00" for an input field (no symbol), null -> "" */
export function moneyInput(cents) {
  if (cents == null) return '';
  return (cents / 100).toFixed(2);
}

/** minutes -> "41.25" hours (trims trailing zeros) */
export function hours(minutes) {
  if (minutes == null) return '—';
  const h = Math.round((minutes / 60) * 100) / 100;
  return String(h);
}

/** "2026-03-01" -> "March 2026" */
export function monthYear(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** "2026-03-01" -> "1 Mar 2026" */
export function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function clockTime(date = new Date()) {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter((p) => /[A-Za-z]/.test(p[0]));
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const LEGAL = /[\s,]+(corporation|corp|incorporated|inc|llc|l\.l\.c|ltd|limited|company|co)\.?$/i;
const BUSINESS = /\b(woodwork\w*|construction|builders?|building|homes|interiors?|designs?|cabinet\w*|studios?|services|group|partners|properties|realty|refinishing|contract\w*|millwork|industries|associates|church|school)\b/i;
/**
 * A client in one or two words, for labels: a person's last name ("Amandio Araujo" -> "Araujo"), a
 * business's whole name without its ending ("Adona Corporation" -> "Adona").
 */
export function clientShort(client) {
  const name = (client?.name || '').trim();
  const bare = name.replace(LEGAL, '').trim();
  const contact = (client?.contactName || '').trim();
  if (bare !== name || BUSINESS.test(name) || (contact && contact.toLowerCase() !== name.toLowerCase())) return bare;
  return name.split(/\s+/).at(-1);
}

export function plural(n, one, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}

/** Google Maps search link for an address */
export function mapsUrl(address) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/**
 * How a length of time is typed, everywhere in the hub: "1h45m", "3h", "30m" (spaces are fine) or
 * decimal hours, "1.75". A plain number is always hours. Returns minutes, 0 for blank and NaN for
 * anything else ("1:45"), which every field shows as an error and never saves.
 */
export function parseHours(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/^\d{1,3}(,\d{3})+(?!\d)/, (n) => n.replace(/,/g, ''));
  if (!t) return 0;
  const H = '(?:h|hrs?|hours?)'; const M = '(?:m|mins?|minutes?)';
  let m = t.match(new RegExp(`^(\\d+)\\s*${H}\\s*(\\d+)\\s*${M}?$`));
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(new RegExp(`^(\\d+)\\s*${M}$`));
  if (m) return Number(m[1]);
  m = t.match(new RegExp(`^(\\d+\\.?\\d*|\\.\\d+)\\s*${H}?$`));
  return m ? Math.round(Number(m[1]) * 60) : NaN;
}
/** For messages about a length that can't be read. */
export const HOURS_LIKE = 'like 1h45m, 30m or 1.75';
/** Minutes as hours for an input: 1950 -> "32.5". Blank for none. */
export function hoursInput(minutes) {
  return minutes ? String(Math.round((minutes / 60) * 100) / 100) : '';
}
