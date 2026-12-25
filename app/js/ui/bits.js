// Small shared pieces: status chips, profit chips, money cells, progress bars.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, rate, hours } from '../lib/format.js';
import { STATUS_WORD } from '../lib/profit.js';
import * as store from '../data/store.js';
import { statusLabel, workTypeLabel } from '../lib/job-lists.js';

const STATUS_ICON = { good: 'check', warn: 'warn', bad: 'down' };

/** Profit status chip: never colour alone (icon + word for screen readers). */
export function rateChip(p, { word = false } = {}) {
  if (!p || p.projectedRate == null) return h('span.muted', '—');
  if (p.noMaterials) return h('span.chip.st-warn.num', { title: 'No materials entered, so this rate reads too high' }, icon('warn'), rate(p.projectedRate), h('span.sr-only', ' no materials entered'));
  const st = p.status;
  return h(`span.chip.st-${st}.num`, { title: `Projected rate · ${STATUS_WORD[st]}` },
    icon(STATUS_ICON[st]),
    word ? STATUS_WORD[st] : rate(p.projectedRate),
    word ? null : h('span.sr-only', ` ${STATUS_WORD[st]}`));
}

export function statusWordChip(status) {
  if (!status) return null;
  return h(`span.chip.st-${status}`, icon(STATUS_ICON[status]), STATUS_WORD[status]);
}

/** How a job did: its rate against the shop rate, unless a complete job has no materials entered to judge it by. */
export function profitChip(p) {
  return p.noMaterials ? h('span.chip.st-warn', { title: 'No materials entered, so profit and rate read too high' }, icon('warn'), 'No materials entered') : statusWordChip(p.status);
}

export function jobStatusChip(status) {
  return h(`span.chip.status-chip.s-${status}`, statusLabel(status));
}

/** The job's type as a word or symbol, with its full name for screen readers and on hover. */
export function jobTypeText(job) {
  const types = store.settings().workTypes;
  const t = types.find((x) => x.id === job.jobType);
  if (!t) return h('span.muted', workTypeLabel(job.jobType, types));
  return h('span.job-type', { title: t.name }, h('span', { 'aria-hidden': 'true' }, workTypeLabel(t.id, types)), h('span.sr-only', t.name));
}

/** Running profit: red with a down arrow whenever below $0 (addendum A.1). */
export function profitText(cents) {
  if (cents == null) return h('span.muted', '—');
  if (cents < 0) return h('span.num.neg', { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } }, icon('down', { size: 16 }), money(cents), h('span.sr-only', ' losing money'));
  return h('span.num', money(cents));
}

export function hoursBar(p) {
  if (!p.estMinutes && !p.minutes) return h('span.muted', 'Not started');
  const pct = p.estMinutes ? Math.min(1, p.minutes / p.estMinutes) : 1;
  const over = p.overEstimate;
  const bar = h('div.bar', h('i', { style: { width: `${(over ? p.estMinutes / p.minutes : pct) * 100}%` } }));
  if (over) bar.append(h('b', { style: { left: `${(p.estMinutes / p.minutes) * 100}%`, right: 0 } }));
  return h('div', { style: { display: 'grid', gap: '6px' } },
    h(`span.num${over ? '.neg' : ''}`, { style: { fontSize: '13px' } }, `${hours(p.minutes)} / ${p.estMinutes ? hours(p.estMinutes) : '—'} h`, over ? h('span.sr-only', ' over estimate') : null),
    bar);
}
