// Schedule: the Gantt view (screen 25), replacing the old Gantt app. Built from the jobs themselves:
// one row per job, grouped by client, with a bar per phase (or one bar for the job until it's split).
//   drag a bar to move it (touch: long-press 400 ms first), drag either end to change its length,
//   hold Shift (touch: the "Push later" chip) while moving a phase to push the job's later phases,
//   jobs that start after the one you move follow it, right-click or long-press for the menu,
//   click for the dates sheet. Every change is undoable from the toast or Ctrl-Z.
// The timeline has no ends: it always reaches past every job, and grows whenever you scroll near an edge.
// Keyboard: Tab to a bar, arrows move one working day (Shift pushes later phases, Alt changes the end),
// Enter opens the dates sheet, the menu key opens the menu.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as sched from '../data/scheduler.js';
import * as planner from '../data/planner.js';
import { localDate, addDays, weekStart } from '../lib/time.js';
import { spreadPhases, jobSpan, scheduledDates, barPhases, phasesDated, barState, jobState, daysBetween, workdayDelta, onOrAfterWorkday, onOrBeforeWorkday, addWorkdays, workdaysBetween, timelineRange } from '../lib/schedule.js';
import { phaseActuals } from '../lib/profit.js';
import { hours } from '../lib/format.js';
import { openMenu } from '../ui/menu.js';
import { openSheet, confirmSheet } from '../ui/sheet.js';
import { openBlockSheet } from '../ui/plan-editors.js';
import { navigate, currentQuery } from '../lib/router.js';
import { openGanttImport } from './gantt-import.js';
import { isDone, statusRank } from '../lib/job-lists.js';

// px per day, days kept ready beyond the last job on each side, and days per press of the arrows.
const MODES = { day: { px: 40, pad: 120, step: 14 }, week: { px: 15, pad: 365, step: 56 }, month: { px: 4, pad: 1095, step: 182 } };
const pxFor = (mode) => (phone() && mode === 'day' ? 32 : MODES[mode].px);
const FILTERS = [
  { id: 'progress', label: 'In progress' },
  { id: 'notstarted', label: 'Not started' },
  { id: 'complete', label: 'Complete' },
];
const STATE_WORD = { progress: 'In progress', notstarted: 'Not started', complete: 'Complete' };
const saved = (() => { try { return JSON.parse(localStorage.getItem('hub-sched') || '{}'); } catch { return {}; } })();
const view = { mode: saved.mode || 'week', at: null, reach: null, top: 0, filters: new Set(saved.filters || ['progress', 'notstarted']), push: false };
// view.at = the day (counted from EPOCH, with fractions) at the left edge of the timeline, so the
// place on screen survives redraws and the timeline growing. view.reach = how far it has grown.
const EPOCH = '2000-01-01';
const dayNum = (d) => daysBetween(EPOCH, d);
const remember = () => localStorage.setItem('hub-sched', JSON.stringify({ mode: view.mode, filters: [...view.filters] }));
const phone = () => window.matchMedia('(max-width: 819px)').matches;
const fmtShort = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
const lastName = (name) => String(name || '').trim();

// Leaving the Schedule forgets which job a link asked for, so the same link works again later.
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/schedule')) { view.shown = null; view.top = 0; } });

let root = null;
const redraw = () => {
  if (!root) return;
  const row = document.activeElement?.closest?.('.gantt .g-bar') && document.activeElement.closest('.g-job-row');
  const idx = row ? [...row.querySelectorAll('.g-bar')].indexOf(document.activeElement) : -1;
  clear(root); renderSchedule(root);
  if (row) root.querySelectorAll(`.g-job-row[data-job="${CSS.escape(row.dataset.job)}"] .g-bar`)[idx]?.focus({ preventScroll: true });
};

// ---------- Endless scrolling ----------
// Growing the timeline waits until scrolling has settled and nothing holds the scroll bar or the
// screen: a held scroll bar would snap straight back to the edge and run away.
let held = false; let settle = null;
const growSoon = () => { clearTimeout(settle); settle = setTimeout(grow, 150); };
const release = () => { if (held) { held = false; growSoon(); } };
window.addEventListener('pointerup', release);
window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) release(); });
window.addEventListener('touchend', release);
window.addEventListener('touchcancel', release);
window.addEventListener('hub:dragend', growSoon);

function grow() {
  const g = root?.isConnected && root.querySelector('.gantt');
  if (!g || held || !view.reach || document.body.classList.contains('dragging') || document.querySelector('dialog[open], .ctx-menu')) return;
  const room = g.clientWidth;
  const left = g.scrollLeft < room;
  const right = g.scrollWidth - g.scrollLeft - room < room;
  if (!left && !right) return;
  const { from, to, pad } = view.reach;
  view.reach = { from: left ? addDays(from, -pad) : from, to: right ? addDays(to, pad) : to, pad };
  redraw();
}

export function renderSchedule(r) {
  root = r;
  r.classList.add('wide', 'sched-content');
  const today = localDate();
  // Came from a job page: show that job's bar.
  const wanted = currentQuery().job;
  const target = wanted && wanted !== view.shown ? store.job(wanted) : null;
  view.shown = wanted || null;
  const px = pxFor(view.mode);
  if (target && scheduledDates(target)) {
    view.at = dayNum(jobSpan(target).start) - 40 / px;
    view.filters.add(jobState(target));
  }
  const nameW = phone() ? 140 : 230;

  // ---- Rows ----
  const all = store.jobs();
  const placed = []; const unplaced = [];
  const counts = { progress: 0, notstarted: 0, complete: 0 };
  for (const j of all) {
    const st = jobState(j);
    if (!st) continue; // estimates and unproductive bids
    const sp = jobSpan(j);
    // Complete jobs that were never on the schedule (Airtable history) have no dates: nothing to draw.
    if (!sp) { if (st !== 'complete') unplaced.push(j); continue; }
    counts[st]++;
    if (!view.filters.has(st)) continue;
    placed.push({ j, sp, st });
  }
  const pad = Math.max(MODES[view.mode].pad, Math.ceil((2 * innerWidth) / px));
  const { from, to } = timelineRange(placed.map((x) => x.sp), { today, at: view.at == null ? today : addDays(EPOCH, Math.floor(view.at)), pad, reach: view.reach });
  view.reach = { from, to, pad };
  const nDays = daysBetween(from, to) + 1;
  const xOf = (d) => daysBetween(from, d) * px;
  const groups = new Map();
  for (const x of placed.sort((a, b) => a.sp.start.localeCompare(b.sp.start) || (a.j.plan?.order ?? 0) - (b.j.plan?.order ?? 0))) {
    const c = store.client(x.j.clientId);
    const key = c?.id || 'none';
    if (!groups.has(key)) groups.set(key, { name: c?.name || 'No client', rows: [] });
    groups.get(key).rows.push(x);
  }

  // ---- Head ----
  const anyFromGantt = all.some((j) => j.plan?.ganttId != null);
  const head = h('div.page-head',
    h('div.grow',
      h('p.eyebrow', `${store.syncState().label} · ${phone() ? 'Long-press a bar to move it' : 'Drag bars to plan; jobs after them follow'}`),
      h('h1', 'Project Schedule')),
    h('div.seg', { role: 'tablist', 'aria-label': 'Zoom' }, Object.keys(MODES).map((m) => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(view.mode === m),
      onclick: () => { // keep the day a third of the way across where it is
        const third = ((r.querySelector('.gantt')?.clientWidth || innerWidth) - nameW) / 3;
        if (view.at != null) view.at += third / px - third / pxFor(m);
        view.mode = m; view.reach = null; remember(); redraw();
      },
    }, m[0].toUpperCase() + m.slice(1)))),
    anyFromGantt ? null : h('button.btn', { type: 'button', onclick: () => openGanttImport() }, icon('download', { size: 18 }), 'Import old Gantt'),
    h('a.btn.primary', { href: '#/jobs/new' }, icon('plus', { size: 18 }), 'Add Project'));

  const shift = (n) => { view.at = (view.at ?? dayNum(today)) + n; redraw(); };
  const { step } = MODES[view.mode];
  const tools = h('div.sched-tools',
    h('div.filters', { role: 'group', 'aria-label': 'Show' }, FILTERS.map((f) => h('button.filter', {
      type: 'button', 'aria-pressed': String(view.filters.has(f.id)),
      onclick: () => { if (view.filters.has(f.id)) view.filters.delete(f.id); else view.filters.add(f.id); remember(); redraw(); },
    }, f.label, h('span.num.muted-in', ` ${counts[f.id]}`)))),
    h('div.grow'),
    phone() ? h('button.filter', { type: 'button', 'aria-pressed': String(view.push), title: 'Moving a phase pushes the later phases', onclick: () => { view.push = !view.push; redraw(); } }, icon('switch', { size: 16 }), 'Push later') : null,
    h('span.legend.hide-phone', h('i.leg-new'), 'New, not yet placed'),
    h('div.cal-nav',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Earlier', onclick: () => shift(-step) }, icon('chevronLeft')),
      h('button.btn', { type: 'button', onclick: () => { view.at = null; view.reach = null; redraw(); } }, 'Today'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Later', onclick: () => shift(step) }, icon('chevronRight'))));

  // ---- Timeline header ----
  const width = nDays * px;
  const ticks = [];
  if (view.mode === 'day') {
    for (let i = 0; i < nDays; i++) {
      const d = addDays(from, i);
      const wk = [0, 6].includes(new Date(`${d}T12:00:00`).getDay());
      ticks.push(h(`span.g-tick${d === today ? '.now' : ''}${wk ? '.wkend' : ''}`, { style: { left: `${i * px}px`, width: `${px}px` } },
        new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'narrow' }), h('b', String(Number(d.slice(8))))));
    }
  } else if (view.mode === 'week') {
    for (let i = 0; i < nDays; i += 7) {
      const d = addDays(from, i);
      ticks.push(h(`span.g-tick${today >= d && today < addDays(d, 7) ? '.now' : ''}`, { style: { left: `${i * px}px`, width: `${7 * px}px` } }, fmtShort(d)));
    }
  } else {
    for (let d = from; d <= to;) {
      const x = new Date(`${d}T12:00:00`);
      const next = localDate(new Date(x.getFullYear(), x.getMonth() + 1, 1, 12));
      ticks.push(h(`span.g-tick${today >= d && today < next ? '.now' : ''}`, { style: { left: `${xOf(d)}px`, width: `${daysBetween(d, next) * px}px` } },
        x.toLocaleDateString('en-US', { month: 'short' })));
      d = next;
    }
  }
  // Above the ticks: the month (the year when zoomed out), staying in sight while you scroll through it.
  for (let d = from; d <= to;) {
    const x = new Date(`${d}T12:00:00`);
    const byYear = view.mode === 'month';
    const next = localDate(byYear ? new Date(x.getFullYear() + 1, 0, 1, 12) : new Date(x.getFullYear(), x.getMonth() + 1, 1, 12));
    ticks.push(h('span.g-band', { style: { left: `${xOf(d)}px`, width: `${Math.min(width - xOf(d), daysBetween(d, next) * px)}px` } },
      h('span', byYear ? String(x.getFullYear()) : x.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))));
    d = next;
  }
  const gridEvery = view.mode === 'day' ? px : view.mode === 'week' ? 7 * px : 0;
  const laneStyle = { width: `${width}px`, ...(gridEvery ? { backgroundSize: `${gridEvery}px 100%` } : {}) };
  const todayX = xOf(today) + px / 2;
  const lane = (cls = '', kids = []) => h(`div.g-lane${cls}`, { style: laneStyle },
    h('i.g-today', { style: { left: `${todayX}px` }, 'aria-hidden': 'true' }), kids);
  // Month lines and weekend shading, drawn once behind every row.
  const under = h('div.g-under', { 'aria-hidden': 'true' },
    view.mode === 'month' ? monthLines(from, to, xOf) : null,
    view.mode === 'day' ? weekendShade(from, nDays, px) : null);

  const rows = [h('div.g-row.g-headrow', h('div.g-name.eyebrow', 'Client · Job'), h('div.g-lane.g-ticks', { style: { width: `${width}px` } }, ticks))];
  for (const g of groups.values()) {
    rows.push(h('div.g-row.g-client', h('div.g-name.eyebrow', g.name), lane('.thin')));
    for (const x of g.rows) rows.push(jobRow(x, { from, to, px, xOf, lane, today }));
  }
  if (unplaced.length) {
    rows.push(h('div.g-row.g-client', h('div.g-name.eyebrow', 'Not yet placed'), lane('.thin')));
    for (const j of unplaced.sort((a, b) => statusRank(a.status) - statusRank(b.status) || (b.startDate || '').localeCompare(a.startDate || ''))) {
      rows.push(unplacedRow(j, { from, nDays, px, lane }));
    }
  }
  const empty = !groups.size && !unplaced.length;
  const grid = h('div.gantt.card', h('div.g-inner', { style: { width: `${nameW + width}px` } }, under, rows));

  grid.style.setProperty('--name-w', `${nameW}px`);
  r.append(head, tools, empty
    ? h('div.card.empty', h('div', { style: { color: 'var(--brass)', marginBottom: '12px' } }, icon('schedule', { size: 40 })), h('h2', 'Nothing on the schedule here'),
      h('p', anyFromGantt ? 'Try the filters above, or move along the timeline.' : 'Bring your projects across from the old Gantt app, or add a job, give it a Scheduled status, and place it.'),
      anyFromGantt ? null : h('button.btn.primary', { type: 'button', onclick: () => openGanttImport() }, icon('download', { size: 18 }), 'Import old Gantt'))
    : grid);
  if (empty) return;
  // Put back the same place on the timeline, or today about a quarter of the way across.
  if (view.at == null) view.at = dayNum(today) - Math.min(320, (grid.clientWidth - nameW) / 4) / px;
  grid.scrollLeft = (view.at - dayNum(from)) * px;
  grid.scrollTop = view.top;
  grid.addEventListener('scroll', () => { view.at = dayNum(from) + grid.scrollLeft / px; view.top = grid.scrollTop; growSoon(); }, { passive: true });
  grid.addEventListener('pointerdown', (e) => { if (e.target === grid) held = true; }); // the scroll bar itself
  grid.addEventListener('touchstart', () => { held = true; }, { passive: true });
  growSoon();
  if (target) {
    requestAnimationFrame(() => {
      const row = r.querySelector(`[data-job="${CSS.escape(target.id)}"]`);
      row?.classList.add('g-found');
      row?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  }
}

function monthLines(from, to, xOf) {
  const out = [];
  for (let d = from; d <= to;) {
    const x = new Date(`${d}T12:00:00`);
    const next = localDate(new Date(x.getFullYear(), x.getMonth() + 1, 1, 12));
    out.push(h('i.g-vline', { style: { left: `${xOf(next)}px` } }));
    d = next;
  }
  return out;
}
function weekendShade(from, days, px) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const dw = new Date(`${addDays(from, i)}T12:00:00`).getDay();
    if (dw === 6) out.push(h('i.g-wkend', { style: { left: `${i * px}px`, width: `${2 * px}px` } }));
  }
  return out;
}

// ---------- A job's row ----------
function jobRow({ j, sp, st }, ctx) {
  const { from, to, px, xOf, lane, today } = ctx;
  const parent = j.plan?.after ? store.job(j.plan.after) : null;
  const name = h('div.g-name',
    h('a.g-job', { href: `#/jobs/${j.id}`, title: `Open ${j.name}` }, j.name),
    parent ? h('span.g-after', `${j.plan.afterType === 'start' ? 'with start of' : 'after finish of'}: ${parent.name}`) : null);
  const bars = [];
  const entries = store.entriesForJob(j.id);
  const act = new Map(phaseActuals(j, entries).map((p) => [p.n, p]));
  const dated = phasesDated(j);
  const items = dated
    ? barPhases(j).filter((p) => p.start && p.end).map((p) => ({ phase: p, start: p.start, end: p.end, label: p.name, est: act.get(p.n)?.estMinutes || 0, min: act.get(p.n)?.minutes || 0 }))
    : [{ phase: null, start: sp.start, end: sp.end, label: currentPhaseLabel(j) || j.name, est: store.profitFor(j).estMinutes, min: store.profitFor(j).minutes }];
  for (const it of items) {
    if (it.end < from || it.start > to) continue;
    bars.push(bar(j, it, { ...ctx, state: barState(j, it.phase, today) }));
  }
  // Calendar blocks for this job: small dots under the bars (click to open that day).
  const days = new Map();
  for (const b of store.blocks()) if (b.jobId === j.id && b.date >= from && b.date <= to) days.set(b.date, (days.get(b.date) || 0) + 1);
  for (const [d, n] of days) {
    bars.push(h('a.g-blk', { href: `#/calendar?d=${d}`, style: { left: `${xOf(d) + px / 2 - 3}px` }, title: `${n} ${n === 1 ? 'block' : 'blocks'} on the calendar ${sched.dayLabel(d)}`, 'aria-label': `${n} calendar ${n === 1 ? 'block' : 'blocks'} ${sched.dayLabel(d)}` }));
  }
  void st;
  return h('div.g-row.g-job-row', { 'data-job': j.id }, name, lane('', bars));
}

/** What a single job bar says: the phase last clocked on it, or the job's name. */
function currentPhaseLabel(j) {
  const last = store.entriesForJob(j.id).find((t) => t.phase != null);
  const p = last && (j.phases || []).find((x) => x.n === last.phase);
  return p ? `Ph ${p.n} ${p.name}` : '';
}

function bar(j, it, ctx) {
  const { px, xOf, state } = ctx;
  const left = xOf(it.start);
  const w = Math.max(px, (daysBetween(it.start, it.end) + 1) * px);
  const pct = it.est ? Math.min(1, it.min / it.est) : 0;
  const days = sched.barDays(it.start, it.end);
  const label = it.label;
  const tip = `${it.phase ? `${j.name} · ${it.phase.name}` : j.name}\n${sched.dayLabel(it.start)} to ${sched.dayLabel(it.end)} · ${days} working ${days === 1 ? 'day' : 'days'}${it.est ? `\n${hours(it.min)} of ${hours(it.est)} h estimated` : it.min ? `\n${hours(it.min)} h so far` : ''}\n${STATE_WORD[state]}`;
  const el = h(`div.g-bar.b-${state}`, {
    style: { left: `${left}px`, width: `${w}px` }, tabindex: '0', role: 'button',
    'aria-label': `${j.name}${it.phase ? `, ${it.phase.name}` : ''}: ${sched.dayLabel(it.start)} to ${sched.dayLabel(it.end)}, ${STATE_WORD[state]}`,
    title: tip,
  },
  h('i.g-h.l', { 'aria-hidden': 'true' }),
  state === 'complete' ? icon('check', { size: 14 }) : null,
  h('span.g-label', label),
  it.est && state !== 'complete' ? h('i.g-prog', { style: { width: `${pct * 100}%` }, 'aria-hidden': 'true' }) : null,
  h('i.g-h.r', { 'aria-hidden': 'true' }));
  wireBar(el, j, it, ctx);
  return el;
}

// ---------- Drag, resize, menu, keys ----------
function wireBar(el, j, it, { px }) {
  const phaseN = it.phase?.n ?? null;
  const wdays = sched.workDays();
  const apply = (kind, dDays, push) => {
    if (!dDays) return;
    if (kind === 'move') {
      const ns = onOrAfterWorkday(addDays(it.start, dDays), wdays);
      const n = workdayDelta(onOrAfterWorkday(it.start, wdays), ns, wdays);
      if (!n) return;
      if (phaseN == null) sched.moveJob(j.id, n);
      else sched.setPhase(j.id, phaseN, addWorkdays(onOrAfterWorkday(it.start, wdays), n, wdays), addWorkdays(onOrBeforeWorkday(it.end, wdays), n, wdays), { push });
    } else {
      let s = it.start; let e = it.end;
      if (kind === 'left') s = addDays(it.start, dDays); else e = addDays(it.end, dDays);
      if (e < s) { if (kind === 'left') s = e; else e = s; }
      if (phaseN == null) sched.setDates(j.id, s, e);
      else sched.setPhase(j.id, phaseN, s, e, { push: push || kind === 'right' && view.push });
    }
  };
  el.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    const kind = down.target.closest('.g-h.l') ? 'left' : down.target.closest('.g-h.r') ? 'right' : 'move';
    const touch = down.pointerType === 'touch';
    const x0 = down.clientX; const y0 = down.clientY;
    const left0 = parseFloat(el.style.left); const w0 = parseFloat(el.style.width);
    let active = false; let dDays = 0; let timer = null; let ghost = null; let tip = null;
    const sc = el.closest('.gantt'); const scroll0 = sc.scrollLeft; let last = down; let edge = null;
    const begin = () => {
      active = true;
      try { el.setPointerCapture(down.pointerId); } catch { /* ignore */ }
      if (touch && navigator.vibrate) navigator.vibrate(10);
      ghost = el.cloneNode(false); ghost.className = 'g-bar g-ghost'; ghost.removeAttribute('tabindex'); ghost.removeAttribute('role'); ghost.removeAttribute('aria-label'); ghost.removeAttribute('title');
      el.before(ghost);
      el.classList.add('g-lifted');
      document.body.classList.add('dragging');
      tip = h('div.g-tip'); document.body.append(tip);
      // Held near an edge, the timeline keeps scrolling under the bar.
      edge = setInterval(() => { if (edgeScroll(sc, last.clientX, x0)) track(last); }, 16);
    };
    const move = (e) => {
      const dx = e.clientX - x0;
      if (!active) {
        if (touch) { if (Math.hypot(dx, e.clientY - y0) > 8) cleanup(); return; }
        if (Math.abs(dx) < 5) return;
        begin();
      }
      e.preventDefault();
      last = e;
      track(e);
    };
    const track = (e) => {
      dDays = Math.round((e.clientX - x0 + sc.scrollLeft - scroll0) / px);
      if (kind === 'move') el.style.left = `${left0 + dDays * px}px`;
      else if (kind === 'left') { const d = Math.min(dDays, Math.round(w0 / px) - 1); dDays = d; el.style.left = `${left0 + d * px}px`; el.style.width = `${w0 - d * px}px`; }
      else { const d = Math.max(dDays, -(Math.round(w0 / px) - 1)); dDays = d; el.style.width = `${w0 + d * px}px`; }
      const s = kind === 'right' ? it.start : onOrAfterWorkday(addDays(it.start, dDays), wdays);
      const en = kind === 'left' ? it.end : kind === 'right' ? addDays(it.end, dDays) : addWorkdays(onOrBeforeWorkday(it.end, wdays), workdayDelta(onOrAfterWorkday(it.start, wdays), s, wdays), wdays);
      const followers = store.jobs().filter((f) => f.plan?.after === j.id && !isDone(f)).length;
      const push = phaseN != null && (e.shiftKey || view.push);
      tip.textContent = `Starts ${sched.dayLabel(s)} · ends ${sched.dayLabel(en)} · ${workdaysBetween(s, en, wdays)} working days${push ? ' · later phases pushed' : ''}${followers && (phaseN == null || push || kind !== 'left') ? ` · ${followers} after it follow` : ''}`;
      tip.style.left = `${Math.min(innerWidth - 340, e.clientX + 12)}px`; tip.style.top = `${e.clientY + 18}px`;
    };
    const up = (e) => {
      const was = active; const push = phaseN != null && (e.shiftKey || view.push);
      cleanup();
      if (!was) return;
      if (touch && !dDays) { el.dataset.justDragged = '1'; setTimeout(() => delete el.dataset.justDragged, 400); barMenu(j, it, x0, y0); return; }
      el.dataset.justDragged = '1'; setTimeout(() => delete el.dataset.justDragged, 60);
      apply(kind, dDays, push);
      window.dispatchEvent(new Event('hub:dragend'));
    };
    const key = (e) => { if (e.key === 'Escape') { el.style.left = `${left0}px`; el.style.width = `${w0}px`; cleanup(); } };
    const noScroll = (e) => { if (active) e.preventDefault(); };
    function cleanup() {
      clearTimeout(timer); clearInterval(edge);
      ghost?.remove(); tip?.remove();
      el.classList.remove('g-lifted');
      document.body.classList.remove('dragging');
      if (!active) { el.style.left = `${left0}px`; el.style.width = `${w0}px`; }
      active = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
      el.removeEventListener('touchmove', noScroll);
    }
    const cancel = () => { el.style.left = `${left0}px`; el.style.width = `${w0}px`; cleanup(); window.dispatchEvent(new Event('hub:dragend')); };
    if (touch) timer = setTimeout(begin, 400);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    el.addEventListener('touchmove', noScroll, { passive: false });
  });
  el.addEventListener('click', (e) => {
    if (el.dataset.justDragged) { e.preventDefault(); return; }
    openScheduleSheet(j.id);
  });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); barMenu(j, it, e.clientX, e.clientY); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openScheduleSheet(j.id); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const rc = el.getBoundingClientRect(); barMenu(j, it, rc.left, rc.bottom); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const d = e.key === 'ArrowLeft' ? -1 : 1;
      if (e.altKey) {
        const ne = d > 0 ? addWorkdays(onOrBeforeWorkday(it.end, wdays), 1, wdays) : addWorkdays(onOrBeforeWorkday(it.end, wdays), -1, wdays);
        if (ne < it.start) return;
        if (phaseN == null) sched.setDates(j.id, it.start, ne); else sched.setPhase(j.id, phaseN, it.start, ne, { push: e.shiftKey });
      } else if (phaseN == null) sched.moveJob(j.id, d);
      else sched.setPhase(j.id, phaseN, addWorkdays(onOrAfterWorkday(it.start, wdays), d, wdays), addWorkdays(onOrBeforeWorkday(it.end, wdays), d, wdays), { push: e.shiftKey });
      refocus(j.id, phaseN);
    }
  });
}
function refocus(jobId, n) {
  setTimeout(() => {
    const row = document.querySelector(`.g-job-row[data-job="${jobId}"]`);
    const bars = row ? [...row.querySelectorAll('.g-bar:not(.g-ghost)')] : [];
    const j = store.job(jobId);
    const idx = n == null ? 0 : barPhases(j).filter((p) => p.start && p.end).findIndex((p) => p.n === n);
    (bars[idx] || bars[0])?.focus();
  }, 60);
}
/** Scroll while a bar is held near an edge (faster the closer it is), once it has moved that way. */
function edgeScroll(sc, x, x0) {
  const zone = 48;
  const r = sc.getBoundingClientRect();
  const left = r.left + parseFloat(getComputedStyle(sc).getPropertyValue('--name-w') || '0');
  const speed = (past) => Math.ceil((Math.min(zone, past) / zone) * (view.mode === 'day' ? 12 : view.mode === 'week' ? 8 : 4));
  const was = sc.scrollLeft;
  if (x > r.right - zone && x > x0) sc.scrollLeft += speed(x - r.right + zone);
  else if (x < left + zone && x < x0) sc.scrollLeft -= speed(left + zone - x);
  return sc.scrollLeft !== was;
}

function barMenu(j, it, x, y) {
  const p = it.phase;
  const dStart = planner.dayStartMin();
  const blockDay = onOrAfterWorkday(it.start > localDate() ? it.start : localDate(), sched.workDays());
  openMenu(x, y, [
    { label: 'Dates…', icon: 'calendar', onClick: () => openScheduleSheet(j.id) },
    { label: 'Open job', icon: 'jobs', onClick: () => navigate(`/jobs/${j.id}`) },
    p ? { label: p.done ? 'Mark phase not done' : 'Mark phase done', icon: 'check', onClick: () => sched.setPhaseDone(j.id, p.n, !p.done) } : null,
    { label: p ? `Plan a block for ${p.name}` : 'Plan a block for this job', icon: 'plus', onClick: () => openBlockSheet({ date: blockDay, a: dStart, b: dStart + 120, cat: 'job', jobId: j.id, phase: p?.n ?? null, title: `${j.name}${p ? `: ${p.name}` : ''}` }) },
    { label: 'Show in calendar', icon: 'calendar', onClick: () => navigate(`/calendar?d=${blockDay}`) },
    phasesDated(j) ? { label: 'Show as one bar', icon: 'schedule', onClick: () => sched.joinIntoOne(j.id) } : { label: 'Split into phases', icon: 'schedule', onClick: () => sched.splitIntoPhases(j.id) },
    j.plan?.after ? { label: `Stop following ${store.job(j.plan.after)?.name || 'the job before'}`, icon: 'close', onClick: () => sched.unfollow(j.id) } : { label: 'Start after another job…', icon: 'switch', onClick: () => openScheduleSheet(j.id, { focusAfter: true }) },
    { label: 'Take off the schedule', icon: 'trash', danger: true, onClick: () => sched.unplace(j.id) },
  ]);
}

// ---------- Unplaced jobs ----------
function unplacedRow(j, { from, nDays, px, lane }) {
  const name = h('div.g-name', h('a.g-job', { href: `#/jobs/${j.id}` }, j.name), h('span.g-after', `${store.client(j.clientId)?.name || ''}`));
  const pick = (e) => {
    if (e.target.closest('button')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(nDays - 1, Math.floor((e.clientX - r.left) / px)));
    sched.place(j.id, addDays(from, i));
  };
  const ln = lane('.g-place', [h('span.g-place-hint', h('button.btn.small', { type: 'button', onclick: () => sched.place(j.id) }, 'Place after the last job'), h('span.muted', ' or click a day'))]);
  ln.addEventListener('click', pick);
  ln.title = `Click a day to start ${j.name} there`;
  return h('div.g-row.g-job-row.g-new', { 'data-job': j.id }, name, ln);
}

// ---------- Dates sheet ----------
export function openScheduleSheet(jobId, { focusAfter = false } = {}) {
  const j = store.job(jobId);
  if (!j) return;
  const sp = jobSpan(j) || { start: sched.nextFreeDay(), end: '' };
  const phases = structuredClone(j.phases || []);
  const dated = phasesDated(j);
  const start = h('input.input', { type: 'date', value: sp.start, 'aria-label': 'Start' });
  const end = h('input.input', { type: 'date', value: sp.end || '', 'aria-label': 'End' });
  const others = store.jobs().filter((x) => x.id !== jobId && !isDone(x) && (scheduledDates(x) || (x.id === j.plan?.after && jobSpan(x)))).sort((a, b) => jobSpan(a).start.localeCompare(jobSpan(b).start));
  const after = h('select.input', { 'aria-label': 'Starts after' },
    h('option', { value: '' }, 'Nothing (its own dates)'),
    others.map((x) => h('option', { value: x.id, selected: j.plan?.after === x.id }, `${x.name} · ${store.client(x.clientId)?.name || ''} (ends ${fmtShort(jobSpan(x).end)})`)));
  const type = h('select.input', { 'aria-label': 'How' },
    h('option', { value: 'finish', selected: j.plan?.afterType !== 'start' }, 'after it finishes'),
    h('option', { value: 'start', selected: j.plan?.afterType === 'start' }, 'when it starts'));
  const act = new Map(phaseActuals(j, store.entriesForJob(j.id)).map((p) => [p.n, p]));
  const phaseRows = dated ? h('table.table.dense', h('thead', h('tr', h('th', 'Phase'), h('th', 'Start'), h('th', 'End'), h('th.num', 'Hours'), h('th', 'Done'))),
    h('tbody', barPhases({ phases }).map((p) => h('tr',
      h('td', p.name),
      h('td', h('input.input', { type: 'date', value: p.start || '', 'aria-label': `${p.name} start`, onchange: (e) => { p.start = e.target.value || null; } })),
      h('td', h('input.input', { type: 'date', value: p.end || '', 'aria-label': `${p.name} end`, onchange: (e) => { p.end = e.target.value || null; } })),
      h('td.num', `${hours(act.get(p.n)?.minutes || 0)}${act.get(p.n)?.estMinutes ? ` / ${hours(act.get(p.n).estMinutes)}` : ''}`),
      h('td', h('input', { type: 'checkbox', checked: !!p.done, 'aria-label': `${p.name} done`, onchange: (e) => { p.done = e.target.checked; } })))))) : null;
  const { close } = openSheet({
    title: `Schedule · ${j.name}`,
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p.muted', { style: { margin: 0 } }, `${store.client(j.clientId)?.name || ''} · estimate ${hours(store.profitFor(j).estMinutes)} h · ${sched.hoursPerDay()} shop hours a day is ${Math.max(1, Math.ceil(store.profitFor(j).estMinutes / 60 / sched.hoursPerDay()))} working days`),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: '12px' } }, h('label.field', 'Start', start), h('label.field', dated ? 'End (moves the phases to fit)' : 'End', end)),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', gap: '12px' } }, h('label.field', 'Starts after', after), h('label.field', 'How', type)),
      h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'A job that starts after another moves whenever that one moves, like the old Gantt.'),
      phaseRows),
    actions: [
      jobSpan(j) ? h('button.btn.ghost.danger', { type: 'button', onclick: async () => { close(); if (await confirmSheet({ title: 'Take off the schedule?', message: `${j.name} keeps its phases and estimates, and goes back to "Not yet placed".`, confirmLabel: 'Take off' })) sched.unplace(j.id); } }, 'Take off') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        if (!start.value) return;
        const spNow = jobSpan(j);
        const e1 = end.value && end.value >= start.value ? end.value : start.value;
        const datesChanged = !spNow || start.value !== spNow.start || e1 !== spNow.end;
        const use = dated && datesChanged ? spreadPhases({ ...j, phases }, start.value, e1, sched.workDays()) : phases;
        sched.saveSchedule(j.id, { start: start.value, end: e1, phases: use, after: after.value || null, afterType: type.value });
        close();
      } }, 'Save'),
    ].filter(Boolean),
  });
  if (focusAfter) setTimeout(() => after.focus(), 50);
}

export { lastName };
