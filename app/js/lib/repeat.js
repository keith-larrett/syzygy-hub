// Repeating time blocks. Pure, tested in tests/repeat.test.js.
//
// Every day of a repeating block is a block of its own, made when the repeat is entered (they always
// have an end date). They share `repeatId`, and `repeat` { kind, days, from } says the pattern. So any
// one day can be moved, given tasks or deleted without touching the others.
import { addDays } from './time.js';

export const REPEAT_KINDS = [
  { id: '', label: 'Does not repeat' },
  { id: 'weekdays', label: 'Monday to Friday' },
  { id: 'daily', label: 'Every day' },
  { id: 'weekly', label: 'Every week' },
  { id: 'biweekly', label: 'Every 2 weeks' },
  { id: 'days', label: 'Days I choose' },
];
/** The longest a repeat can run, in days. */
export const MAX_DAYS = 366;

const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = (date) => new Date(`${date}T12:00:00`).getDay();

/** The days a repeat falls on, from `r.from` up to and including `until`. */
export function repeatDates(r, until) {
  const out = [];
  const days = { weekdays: [1, 2, 3, 4, 5], daily: [0, 1, 2, 3, 4, 5, 6], days: r.days || [] }[r.kind] || [dow(r.from)];
  for (let i = 0, d = r.from; i <= MAX_DAYS && d <= until; i++, d = addDays(d, 1)) {
    if (days.includes(dow(d)) && (r.kind !== 'biweekly' || i % 14 === 0)) out.push(d);
  }
  return out;
}
/** "Monday to Friday", "Every week on Tue", "Mon, Wed, Fri" */
export function repeatText(r) {
  if (r.kind === 'weekly' || r.kind === 'biweekly') return `${REPEAT_KINDS.find((k) => k.id === r.kind).label} on ${NAMES[dow(r.from)]}`;
  if (r.kind === 'days') return [1, 2, 3, 4, 5, 6, 0].filter((d) => r.days?.includes(d)).map((d) => NAMES[d]).join(', ');
  return REPEAT_KINDS.find((k) => k.id === r.kind)?.label || '';
}
/** The last day of the quarter a date is in. */
export function quarterEnd(date) {
  const m = Math.ceil(Number(date.slice(5, 7)) / 3) * 3;
  return `${date.slice(0, 4)}-${String(m).padStart(2, '0')}-${m === 3 || m === 12 ? 31 : 30}`;
}
