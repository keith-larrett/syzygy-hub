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
  { id: 'monthly', label: 'Every month' }, // the same date
  { id: 'monthweek', label: 'Every month' }, // the same weekday: the first Friday
  { id: 'monthlast', label: 'Every month' }, // the last Friday
  { id: 'days', label: 'Days I choose' },
];
/** The longest a repeat can run, in days. */
export const MAX_DAYS = 366;

const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dow = (date) => new Date(`${date}T12:00:00`).getDay();
const dom = (date) => Number(date.slice(8, 10));
const monthDays = (date) => new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
const nth = (date) => Math.ceil(dom(date) / 7);
const inLastWeek = (date) => dom(date) + 7 > monthDays(date);
export const isMonthly = (kind) => ['monthly', 'monthweek', 'monthlast'].includes(kind);

/** Does a day fall on a monthly pattern? The 31st falls on the last day of a shorter month. */
function monthlyHit(r, d) {
  if (r.kind === 'monthly') return dom(d) === Math.min(dom(r.from), monthDays(d));
  return dow(d) === dow(r.from) && (r.kind === 'monthlast' ? inLastWeek(d) : nth(d) === nth(r.from));
}
/** The choices for a repeat starting on a day. A fifth Friday can only be "the last Friday". */
export function repeatChoices(from) {
  return REPEAT_KINDS.filter((k) => (k.id !== 'monthweek' || nth(from) < 5) && (k.id !== 'monthlast' || inLastWeek(from)))
    .map((k) => ({ id: k.id, label: isMonthly(k.id) ? repeatText({ kind: k.id, from }) : k.label }));
}
/** Where a new repeat ends unless he says otherwise: the end of the quarter, or after 12 times for a monthly one. */
export const repeatEnd = (kind, from) => (isMonthly(kind) ? addDays(from, 363) : quarterEnd(from));

/** The days a repeat falls on, from `r.from` up to and including `until`. */
export function repeatDates(r, until) {
  const out = [];
  const days = { weekdays: [1, 2, 3, 4, 5], daily: [0, 1, 2, 3, 4, 5, 6], days: r.days || [] }[r.kind] || [dow(r.from)];
  for (let i = 0, d = r.from; i <= MAX_DAYS && d <= until; i++, d = addDays(d, 1)) {
    if (isMonthly(r.kind)) { if (monthlyHit(r, d)) out.push(d); } else if (days.includes(dow(d)) && (r.kind !== 'biweekly' || i % 14 === 0)) out.push(d);
  }
  return out;
}
/** "Monday to Friday", "Every week on Tue", "Mon, Wed, Fri", "Every month on the 1st", "Every month on the first Friday" */
export function repeatText(r) {
  if (r.kind === 'monthly') {
    const n = dom(r.from);
    return `Every month on the ${n}${[11, 12, 13].includes(n) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  }
  if (isMonthly(r.kind)) return `Every month on the ${r.kind === 'monthlast' ? 'last' : ['first', 'second', 'third', 'fourth'][nth(r.from) - 1]} ${LONG[dow(r.from)]}`;
  if (r.kind === 'weekly' || r.kind === 'biweekly') return `${REPEAT_KINDS.find((k) => k.id === r.kind).label} on ${NAMES[dow(r.from)]}`;
  if (r.kind === 'days') return [1, 2, 3, 4, 5, 6, 0].filter((d) => r.days?.includes(d)).map((d) => NAMES[d]).join(', ');
  return REPEAT_KINDS.find((k) => k.id === r.kind)?.label || '';
}
/** The last day of the quarter a date is in. */
export function quarterEnd(date) {
  const m = Math.ceil(Number(date.slice(5, 7)) / 3) * 3;
  return `${date.slice(0, 4)}-${String(m).padStart(2, '0')}-${m === 3 || m === 12 ? 31 : 30}`;
}
