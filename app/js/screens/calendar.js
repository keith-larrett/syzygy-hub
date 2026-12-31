// Calendar: day and week time blocking (screens 07, 08, 09). Replaces Google Calendar time blocking
// and the Todoist calendar. Spec section 7:
//   drag to move (touch: long-press 400 ms first), drag the top or bottom edge to change the duration,
//   hold Shift (touch: the "Push later items" chip) to push later items, Ctrl or Alt to duplicate,
//   right-click or long-press for the menu, 15-minute snap, a dashed ghost at the origin,
//   a live "11:00–2:00 · 3 h" label, and every change undoable from the toast or Ctrl-Z.
// Keyboard: Tab to a block, arrows nudge 15 m (Shift pushes), D duplicate, T copy to tomorrow,
// Enter open, Delete delete.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as gcal from '../data/gcal.js';
import { draggable } from '../ui/drag.js';
import { localDate, addDays, weekStart } from '../lib/time.js';
import { currentQuery } from '../lib/router.js';
import { blockSpan, layoutColumns, clockLabel, span, isWorkDay, DAY, taskSlot, doneIn } from '../lib/plan.js';
import { tasksByPhase } from '../lib/phases.js';
import { plural } from '../lib/format.js';
import { jobFolds } from '../ui/job-folds.js';
import { todoGroupsEl, quickAdd, dueText } from '../ui/todo-list.js';
import { snap as snapTo } from '../lib/time.js';
import {
  blockForm, openBlockSheet, blockMenu, taskMenu, openTaskSheet, isWide, askDeleteBlock,
} from '../ui/plan-editors.js';

const PX = 1; // pixels per minute (60 px an hour)
const view = { mode: null, date: null, selected: null, tray: 'todo', draft: {}, draftPanel: null, weekends: localStorage.getItem('hub-cal-weekends') === '1', scrolled: false };
const foldsFor = jobFolds('hub-cal-folded'); // jobs and phases in the sidebar
const phone = () => window.matchMedia('(max-width: 819px)').matches;
const dayWord = (d, style = 'short') => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: style });
const dayNum = (d) => Number(d.slice(8));
const monthName = (d, style = 'long') => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: style });

// A block being added stays open, as filled in, when the calendar redraws (a sync, another day).
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/calendar')) view.draftPanel = null; });

export function renderCalendar(root) {
  root.classList.add('wide', 'cal-content');
  const q = currentQuery();
  const today = localDate();
  if (q.d && /^\d{4}-\d{2}-\d{2}$/.test(q.d) && view.qd !== q.d) { view.date = q.d; view.qd = q.d; view.scrolled = false; }
  if (q.b && view.qb !== q.b) { view.selected = q.b; view.qb = q.b; }
  view.date ||= today;
  view.mode ||= phone() ? 'day' : 'week';
  if (phone()) view.mode = 'day';
  const s = store.settings();
  const step = s.snapMinutes || 15;

  // ---- Which days ----
  let days;
  if (view.mode === 'day') days = [view.date];
  else {
    const mon = weekStart(view.date);
    days = Array.from({ length: 7 }, (_, i) => addDays(mon, i))
      .filter((d) => view.weekends || isWorkDay(d, s.workDays) || store.blocksOn(d).some((b) => !b.readOnly));
  }

  // ---- Hours shown ----
  const dayStart = planner.dayStartMin(); const dayEnd = planner.dayEndMin();
  let from = Math.min(dayStart, 7 * 60); let to = Math.max(dayEnd, 18 * 60);
  for (const d of days) for (const b of store.blocksOn(d)) {
    if (b.allDay) continue;
    const sp = blockSpan(b);
    from = Math.min(from, sp.a); to = Math.max(to, Math.min(DAY, sp.b));
  }
  from = Math.max(0, Math.floor(from / 60) * 60); to = Math.min(DAY, Math.ceil(to / 60) * 60);
  const yOf = (m) => (m - from) * PX;

  // ---- Head ----
  const title = view.mode === 'day'
    ? new Date(`${view.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    : rangeTitle(days[0] || view.date, days.at(-1) || view.date);
  const go = (n) => { view.date = addDays(view.date, n); view.selected = null; view.scrolled = false; redraw(); };
  const gs = gcal.getStatus();
  const head = h('div.cal-head',
    h('h1.disp.cal-title', title),
    h('div.cal-nav',
      h('button.icon-btn', { type: 'button', 'aria-label': view.mode === 'day' ? 'Previous day' : 'Previous week', onclick: () => go(view.mode === 'day' ? -1 : -7) }, icon('chevronLeft')),
      h('button.icon-btn', { type: 'button', 'aria-label': view.mode === 'day' ? 'Next day' : 'Next week', onclick: () => go(view.mode === 'day' ? 1 : 7) }, icon('chevronRight')),
      h('button.btn', { type: 'button', disabled: days.includes(today) && (view.mode === 'week' || view.date === today), onclick: () => { view.date = today; view.scrolled = false; redraw(); } }, 'Today')),
    h('div.grow'),
    gcal.isConfigured() ? h('button.btn.ghost.small', { type: 'button', title: gs.message || 'Sync with Google Calendar now', onclick: () => gcal.syncNow() },
      icon(gs.kind === 'syncing' ? 'sync' : gs.kind === 'error' || gs.kind === 'needs-setup' ? 'warn' : 'cloudOk', { size: 18 }),
      h('span.hide-phone', gs.kind === 'syncing' ? 'Syncing…' : gs.kind === 'error' ? 'Google sync error · Retry' : gs.kind === 'needs-setup' ? 'Google not set up' : gs.lastSync ? `Google ${gs.lastSync.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Google'))
      : h('a.btn.ghost.small.hide-phone', { href: '#/settings', title: 'Connect Google Calendar in Settings' }, icon('cloudOff', { size: 18 }), 'Google not connected'),
    phone() ? null : h('label.cal-weekends', h('input', { type: 'checkbox', checked: view.weekends, onchange: (e) => { view.weekends = e.target.checked; localStorage.setItem('hub-cal-weekends', e.target.checked ? '1' : '0'); redraw(); } }), 'Weekends'),
    phone() ? null : h('div.seg', { role: 'tablist', 'aria-label': 'View' },
      ['day', 'week'].map((m) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.mode === m), onclick: () => { view.mode = m; view.scrolled = false; redraw(); } }, m === 'day' ? 'Day' : 'Week'))),
    h('button.btn.primary', { type: 'button', onclick: () => newBlockAt(view.mode === 'day' ? view.date : (days.includes(today) ? today : days[0]), Math.max(from, snapTo(nowMin(), step))) }, icon('plus', { size: 18 }), h('span.hide-phone', 'Block')));

  // Phone: a strip of the week's days; swipe the grid to change day.
  const strip = view.mode === 'day' ? h('div.day-strip', { role: 'tablist', 'aria-label': 'Days' }, Array.from({ length: 7 }, (_, i) => addDays(weekStart(view.date), i)).map((d) =>
    h(`button${d === view.date ? '.on' : ''}${d === today ? '.today' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(d === view.date), 'aria-current': d === today ? 'date' : null, onclick: () => { view.date = d; view.selected = null; redraw(); } },
      h('span', dayWord(d, 'narrow')), h('b.num', dayNum(d)), store.blocksOn(d).some((b) => !b.readOnly) ? h('i', { 'aria-hidden': 'true' }) : null))) : null;

  // ---- Grid ----
  const cols = days.map((d) => dayColumn(d));
  const allDay = days.some((d) => store.blocksOn(d).some((b) => b.allDay));
  const grid = h('div.cal-grid', { style: `--days:${days.length}` },
    h('div.cal-colhead.cal-gutter'),
    days.map((d) => {
      const planned = store.blocksOn(d).filter((b) => !b.allDay && !b.readOnly && !b.carriedTo).reduce((a, b) => a + (blockSpan(b).b - blockSpan(b).a), 0);
      return h(`button.cal-colhead${d === today ? '.today' : ''}`, { type: 'button', title: 'Open this day', 'aria-current': d === today ? 'date' : null, onclick: () => { view.mode = 'day'; view.date = d; redraw(); } },
        h('span.eyebrow', dayWord(d)), h('span.cal-daynum.disp', dayNum(d)), planned ? h('span.num.muted', { style: { marginLeft: 'auto', fontSize: '12px' } }, `${Math.round(planned / 6) / 10} h`) : null);
    }),
    allDay ? [h('div.cal-allday-label.eyebrow', 'All day'), days.map((d) => h('div.cal-allday', store.blocksOn(d).filter((b) => b.allDay).map((b) => allDayChip(b))))] : null);
  const body = h('div.cal-body', { style: `--days:${days.length};height:${(to - from) * PX}px` },
    h('div.cal-gutter', hoursRange(from, to).map((m) => h('span.cal-hour.num', { style: { top: `${yOf(m)}px` } }, m === from ? '' : clockLabel(m)))),
    cols);
  const scroll = h('div.cal-scroll', grid, body);

  // ---- Tray (tablet and laptop week view) ----
  const showTray = !phone() && window.matchMedia('(min-width: 1000px)').matches;
  const tray = showTray ? taskTray() : null;

  // ---- Details panel (laptop) ----
  const sel = view.selected && store.rawBlock(view.selected);
  const panel = sel && !sel.deleted && isWide() ? h('aside.cal-panel.card', blockForm(sel, { onDone: () => { view.selected = null; redraw(); }, onClose: () => { view.selected = null; redraw(); } })) : view.draftPanel;
  if (sel) view.draftPanel = null;

  root.append(...[head, strip].filter(Boolean), h(`div.cal-layout${tray ? '.with-tray' : ''}${panel ? '.with-panel' : ''}`, tray, h('div.cal-main.card', scroll), panel));
  if (view.mode === 'day') swipeDays(body);

  // Scroll to now (or the start of the working day) the first time.
  scroll.addEventListener('scroll', () => { view.scrollTop = scroll.scrollTop; }, { passive: true });
  if (tray) { tray.scrollTop = view.trayTop || 0; tray.addEventListener('scroll', () => { view.trayTop = tray.scrollTop; }, { passive: true }); }
  requestAnimationFrame(() => {
    if (view.scrolled) { scroll.scrollTop = view.scrollTop || 0; if (tray) tray.scrollTop = view.trayTop || 0; return; }
    view.scrolled = true;
    const target = days.includes(today) ? nowMin() - 90 : dayStart - 30;
    scroll.scrollTop = Math.max(0, yOf(target));
  });

  function redraw() { clear(root); renderCalendar(root); }

  // ---------- A day column ----------
  function dayColumn(d) {
    const list = store.blocksOn(d).filter((b) => !b.allDay);
    const lay = layoutColumns(list.map((b) => ({ id: b.id, ...blockSpan(b) })));
    const col = h(`div.cal-day${d === today ? '.today' : ''}`, { 'data-day': d, 'data-drop': 'day' });
    for (let m = from; m < to; m += 60) col.append(h('i.cal-line', { style: { top: `${yOf(m)}px` } }));
    // Outside the working day is shaded.
    if (dayStart > from) col.append(h('i.cal-off', { style: { top: 0, height: `${yOf(dayStart)}px` } }));
    if (dayEnd < to) col.append(h('i.cal-off', { style: { top: `${yOf(dayEnd)}px`, bottom: 0 } }));
    for (const b of list) col.append(blockEl(b, d, lay.get(b.id)));
    if (d === today) col.append(h('i.cal-now', { style: { top: `${yOf(nowMin())}px` }, 'aria-hidden': 'true' }));
    emptyGestures(col, d);
    return col;
  }

  function blockEl(b, d, pos) {
    const sp = blockSpan(b);
    const height = Math.max(15, (Math.min(sp.b, to) - sp.a) * PX);
    const allTasks = store.tasksInBlock(b.id);
    const timed = b.allDay ? [] : allTasks.map((t) => ({ t, s: taskSlot(t, sp) })).filter((x) => x.s);
    const tasks = allTasks.filter((t) => !timed.some((x) => x.t === t));
    const pending = gcal.isConfigured() && !b.readOnly && (!b.gSyncedAt || (b.updatedAt || '') > b.gSyncedAt);
    const sub = b.jobId ? [b.phase != null ? `Ph ${b.phase}${planner.phaseName(b.jobId, b.phase) ? ` ${planner.phaseName(b.jobId, b.phase)}` : ''}` : planner.jobName(b.jobId, { short: true })]
      : b.projectId ? [planner.project(b.projectId)?.name || ''] : b.title === planner.blockKind(b) ? [] : [planner.blockKind(b)];
    if (b.address && height >= 60) sub.push(b.address.split('\n')[0]);
    const cls = [`cat-${b.cat || 'job'}`, timed.length ? 'has-slots' : '', b.readOnly ? 'ro' : '', b.done ? 'done' : '', b.carriedTo ? 'carried' : '', b.id === view.selected ? 'sel' : '', b.fixed ? 'fixed' : '', height < 34 ? 'tiny' : ''].filter(Boolean).join('.');
    const el = h(`div.cal-block.${cls}`, {
      'data-id': b.id, 'data-drop': b.readOnly ? null : 'block', tabindex: '0', role: 'button',
      'aria-label': `${b.title || 'Block'}, ${clockLabel(sp.a)} to ${clockLabel(sp.b)}${b.repeatId ? ', repeats' : ''}${b.readOnly ? ', read only' : ''}`,
      style: { top: `${yOf(sp.a)}px`, height: `${height}px`, left: `calc(${(pos.col / pos.cols) * 100}% + 2px)`, width: `calc(${100 / pos.cols}% - 5px)` },
    },
      b.readOnly ? null : h('span.edge.t', { 'aria-hidden': 'true' }),
      h('div.cb-time.num', `${clockLabel(sp.a)}–${clockLabel(sp.b)}`, b.carriedTo ? ` ↪ ${dayWord(b.carriedTo)}` : ''),
      h('div.cb-title', b.done ? h('span.sr-only', 'Done: ') : null, b.title || planner.categoryLabel(b.cat)),
      height >= 48 ? h('div.cb-sub', sub.join(' · ')) : null,
      height >= 90 && tasks.length ? h('div.cb-tasks', tasks.slice(0, Math.max(1, Math.floor((height - 70) / 26))).map((t) => h('label.cb-task', { onclick: (e) => e.stopPropagation() },
        h('input', { type: 'checkbox', checked: doneIn(t, b), 'aria-label': t.title, onchange: tick(t, b) }), h('span', t.title)))) : null,
      height < 56 ? null : h('div.cb-badges',
        b.fixed ? h('span.cb-badge', icon('pin', { size: 12 }), 'Fixed') : null,
        b.readOnly ? h('span.cb-badge', icon('lock', { size: 12 }), b.gCal && b.gCal !== store.settings().google?.calendarId ? 'Google · read-only' : 'Read-only') : null,
        b.done ? h('span.cb-badge.ok', icon('check', { size: 12 }), 'Done') : null,
        b.carriedTo ? h('span.cb-badge', 'Carried over') : null,
        b.repeatId ? h('span.cb-badge', icon('repeat', { size: 12 }), 'Repeats') : null,
        b.seriesId ? h('span.cb-badge', `Step ${(b.seriesStep ?? 0) + 1}`) : null,
        pending ? h('span.cb-sync', { title: 'Waiting to reach Google Calendar' }, icon('sync', { size: 12 })) : null),
      timed.length ? h('div.cb-slots', timed.map(({ t, s: ts }) => slotEl(b, sp, t, ts))) : null,
      b.readOnly ? null : h('span.edge.b', { 'aria-hidden': 'true' }));
    el.addEventListener('click', (e) => {
      if (el.dataset.justDragged) return;
      if (e.target.closest('.cb-task')) return;
      select(b.id);
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); blockMenu(b, { x: e.clientX, y: e.clientY }); });
    el.addEventListener('keydown', (e) => blockKeys(e, b, d));
    if (!b.readOnly) dragBlock(el, b, d);
    else longPressMenu(el, b);
    return el;
  }

  // The screen isn't redrawn while a box has the focus, so let go of it: an undo then shows straight away.
  function tick(t, b) { return (e) => { const on = e.target.checked; e.target.blur(); planner.setDoneIn(t.id, b.id, on); }; }

  // ---------- Timed tasks inside a block ----------
  // Each sits at its own time in the right-hand part of the block. Drag to move it, drag its bottom
  // edge to change its length, click to open it, right-click for the task menu.
  function slotEl(b, sp, t, ts) {
    const hgt = Math.max(14, (Math.min(ts.b, to) - ts.a) * PX - 2);
    // In a block that isn't for one job, say whose task it is.
    const whose = !b.jobId && t.jobId ? planner.jobName(t.jobId, { short: true }) : '';
    const done = doneIn(t, b);
    const el = h(`div.cb-slot${done ? '.done' : ''}${hgt < 30 ? '.thin' : ''}`, {
      title: [t.title, whose].filter(Boolean).join(' · '), 'data-task': t.id, tabindex: '0', role: 'button',
      'aria-label': `${t.title}, ${clockLabel(ts.a)} to ${clockLabel(ts.b)}${done ? ', done' : ''}`,
      style: { top: `${(ts.a - sp.a) * PX}px`, height: `${hgt}px` },
    },
      h('label.cbs-check', { onclick: (e) => e.stopPropagation() },
        h('input', { type: 'checkbox', checked: done, 'aria-label': `Done: ${t.title}`, onchange: tick(t, b) })),
      h('div.cbs-body', h('div.cbs-title', whose ? `${whose}: ${t.title}` : t.title), hgt >= 40 ? h('div.cbs-time.num', `${clockLabel(ts.a)}–${clockLabel(ts.b)}`) : null),
      b.readOnly ? null : h('span.sedge', { 'aria-hidden': 'true' }));
    el.addEventListener('click', (e) => { e.stopPropagation(); if (el.dataset.justDragged) return; openTaskSheet({ id: t.id }); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); taskMenu(t, { x: e.clientX, y: e.clientY }, { blk: b }); });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); openTaskSheet({ id: t.id }); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        const dm = e.key === 'ArrowUp' ? -step : step;
        if (e.shiftKey) planner.setTaskSlot(t.id, ts.a, ts.b + dm, b.id);
        else if (ts.a + dm >= sp.a && ts.b + dm <= sp.b) planner.setTaskSlot(t.id, ts.a + dm, ts.b + dm, b.id);
        setTimeout(() => document.querySelector(`.cb-slot[data-task="${t.id}"]`)?.focus({ preventScroll: true }), 30);
      }
    });
    el.addEventListener('pointerdown', (down) => {
      if (down.button !== 0 || b.readOnly || down.pointerType === 'touch' || down.target.closest('input, label')) return;
      down.stopPropagation();
      const resize = down.target.classList.contains('sedge');
      const y0 = down.clientY; const len = ts.b - ts.a;
      let cur = { a: ts.a, b: ts.b }; let active = false;
      const move = (e) => {
        const dm = Math.round((e.clientY - y0) / PX / step) * step;
        if (!active && Math.abs(e.clientY - y0) < 4) return;
        if (!active) { active = true; try { el.setPointerCapture(down.pointerId); } catch { /* ignore */ } document.body.classList.add('dragging'); el.classList.add('moving'); }
        if (resize) cur = { a: ts.a, b: Math.max(ts.a + step, Math.min(sp.b, ts.b + dm)) };
        else { const a = Math.max(sp.a, Math.min(sp.b - len, ts.a + dm)); cur = { a, b: a + len }; }
        el.style.top = `${(cur.a - sp.a) * PX}px`;
        el.style.height = `${Math.max(14, (cur.b - cur.a) * PX - 2)}px`;
        const tm = el.querySelector('.cbs-time'); if (tm) tm.textContent = `${clockLabel(cur.a)}–${clockLabel(cur.b)}`;
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        if (!active) return;
        document.body.classList.remove('dragging');
        el.dataset.justDragged = '1'; setTimeout(() => { delete el.dataset.justDragged; }, 50);
        if (cur.a !== ts.a || cur.b !== ts.b) planner.setTaskSlot(t.id, cur.a, cur.b, b.id);
        else el.classList.remove('moving');
        window.dispatchEvent(new Event('hub:dragend'));
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    return el;
  }

  function allDayChip(b) {
    return h(`button.cal-allday-chip.cat-${b.cat || 'pers'}${b.readOnly ? '.ro' : ''}`, { type: 'button', onclick: () => (isWide() ? select(b.id) : openBlockSheet(b)), oncontextmenu: (e) => { e.preventDefault(); blockMenu(b, { x: e.clientX, y: e.clientY }); } }, b.title);
  }

  function select(id) {
    const b = store.block(id);
    if (!b) return;
    if (isWide()) { view.selected = id; redraw(); root.querySelector(`.cal-block[data-id="${id}"]`)?.focus({ preventScroll: true }); }
    else { view.selected = id; openBlockSheet(b); }
  }

  function blockKeys(e, b, d) {
    if (e.target !== e.currentTarget) return;
    const sp = blockSpan(b);
    const key = e.key.toLowerCase();
    if (e.key === 'Enter') { e.preventDefault(); isWide() ? select(b.id) : openBlockSheet(b); return; }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); blockMenu(b, { from: e.currentTarget }); return; }
    if (b.readOnly) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const dm = e.key === 'ArrowUp' ? -step : step;
      planner.moveBlock(b.id, d, sp.a + dm, sp.b + dm, { push: e.shiftKey });
      refocus(b.id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const nd = addDays(d, e.key === 'ArrowLeft' ? -1 : 1);
      planner.moveBlock(b.id, nd, sp.a, sp.b, { push: e.shiftKey });
      if (view.mode === 'day') view.date = nd;
      refocus(b.id);
    } else if (key === 'd' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); planner.duplicateBlock(b.id); }
    else if (key === 't' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); planner.copyBlockToTomorrow(b.id); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); askDeleteBlock(b); }
    else if (e.key === 'Escape') { view.selected = null; redraw(); }
  }
  function refocus(id) { setTimeout(() => document.querySelector(`.cal-block[data-id="${id}"]`)?.focus({ preventScroll: true }), 30); }

  // ---------- Dragging a block ----------
  function dragBlock(el, b, d) {
    el.addEventListener('pointerdown', (down) => {
      if (down.button !== 0 || down.target.closest('input, button, a, label')) return;
      const touch = down.pointerType === 'touch';
      const edge = down.target.classList.contains('t') ? 'top' : down.target.classList.contains('b') ? 'bottom' : 'move';
      const sp = blockSpan(b);
      const len = sp.b - sp.a;
      const grabMin = minuteAt(el.parentElement, down.clientY);
      let active = false; let timer = null; let lifted = null; let banner = null; let chip = null;
      let cur = { d, a: sp.a, b: sp.b };
      let pushTouch = false; let lastE = down; let pushed = [];

      const begin = () => {
        active = true;
        try { el.setPointerCapture(down.pointerId); } catch { /* ignore */ }
        if (touch) navigator.vibrate?.(10);
        document.body.classList.add('dragging');
        el.classList.add('drag-origin');
        lifted = el.cloneNode(true);
        lifted.classList.add('lifted');
        lifted.classList.remove('sel');
        lifted.removeAttribute('tabindex');
        lifted.style.left = '2px'; lifted.style.width = 'calc(100% - 5px)';
        el.parentElement.append(lifted);
        banner = h('div.drag-banner', { role: 'status' });
        if (touch && edge !== 'top') {
          chip = h('button.push-chip', { type: 'button', 'aria-pressed': 'false', onpointerdown: (e) => { e.stopPropagation(); pushTouch = !pushTouch; chip.setAttribute('aria-pressed', String(pushTouch)); update(lastE); } }, icon('switch', { size: 16 }), 'Push later items');
        }
        document.body.append(banner, chip || '');
      };
      const move = (e) => {
        if (e.pointerId !== down.pointerId) return;
        if (!active) {
          const dist = Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY);
          if (touch) { if (dist > 8) done(); return; }
          if (dist < 4) return;
          begin();
        }
        e.preventDefault();
        lastE = e;
        update(e);
        edgeScroll(e.clientY);
      };
      function update(e) {
        const colEl = edge === 'move' ? dayUnder(e.clientX) || el.parentElement : el.parentElement;
        const m = minuteAt(colEl, e.clientY);
        if (edge === 'move') { const a = clamp(snapTo(sp.a + (m - grabMin), step), 0, DAY - len); cur = { d: colEl.dataset.day, a, b: a + len }; }
        else if (edge === 'top') cur = { d, a: clamp(snapTo(m, step), 0, sp.b - step), b: sp.b };
        else cur = { d, a: sp.a, b: clamp(snapTo(m, step), sp.a + step, DAY) };
        if (lifted.parentElement !== colEl) colEl.append(lifted);
        lifted.style.top = `${yOf(cur.a)}px`;
        lifted.style.height = `${Math.max(15, (cur.b - cur.a) * PX)}px`;
        const dup = edge === 'move' && (e.ctrlKey || e.altKey);
        lifted.classList.toggle('dup', dup);
        lifted.querySelector('.cb-time').textContent = `${clockLabel(cur.a)}–${clockLabel(cur.b)} · ${span(cur.b - cur.a)}${dup ? ' · copy' : ''}`;
        // Push preview: later blocks slide live.
        for (const p of pushed) { p.el.style.top = p.top; p.el.classList.remove('pushed'); }
        pushed = [];
        const push = (e.shiftKey || pushTouch) && !dup && edge !== 'top';
        let msg = '';
        if (push) {
          const r = b.seriesId ? null : planner.pushPreview(b, cur.d, cur.a, cur.b);
          if (r) {
            const colNow = root.querySelector(`.cal-day[data-day="${cur.d}"]`);
            for (const c of r.changes) {
              const other = colNow?.querySelector(`.cal-block[data-id="${c.id}"]:not(.lifted)`);
              if (!other) continue;
              pushed.push({ el: other, top: other.style.top });
              other.style.top = `${yOf(c.a)}px`; other.classList.add('pushed');
            }
            const delta = r.changes.length ? r.delta : 0;
            msg = `Pushing ${r.changes.length} later ${r.changes.length === 1 ? 'item' : 'items'}${delta ? ` ${delta > 0 ? '+' : '−'}${span(Math.abs(delta))}` : ''}`;
            if (r.stoppedAt) msg += ` · stops at ${store.block(r.stoppedAt)?.title || 'a fixed appointment'} (fixed)`;
            if (r.pastDayEnd) msg += ' · runs past the end of your day';
          } else msg = 'Moving the rest of this finishing schedule with it';
        }
        banner.replaceChildren(push ? h('span.kbd-chip', touch ? 'PUSH' : 'SHIFT') : null, h('span', msg || (touch ? 'Drag to move. Lift to drop.' : 'Hold Shift to push later items, Ctrl or Alt to copy')));
        banner.classList.toggle('warn', /past the end|fixed/.test(msg));
      }
      const up = (e) => {
        if (e.pointerId !== down.pointerId) return;
        const was = active;
        const dup = edge === 'move' && (e.ctrlKey || e.altKey);
        const push = (e.shiftKey || pushTouch) && !dup && edge !== 'top';
        done();
        if (!was) return;
        el.dataset.justDragged = '1'; setTimeout(() => delete el.dataset.justDragged, 60);
        const changed = cur.d !== d || cur.a !== sp.a || cur.b !== sp.b;
        if (!changed) { if (touch) blockMenu(b, { x: down.clientX, y: down.clientY }); return; }
        if (dup) planner.duplicateBlock(b.id, { date: cur.d, a: cur.a });
        else if (push && b.seriesId) planner.moveSeriesFrom(b.id, cur.d, cur.a, cur.b);
        else planner.moveBlock(b.id, cur.d, cur.a, cur.b, { push });
        if (view.mode === 'day' && cur.d !== view.date) view.date = cur.d;
        window.dispatchEvent(new Event('hub:dragend'));
      };
      const key = (e) => { if (e.key === 'Escape') { done(); window.dispatchEvent(new Event('hub:dragend')); } else if (active && (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt')) update({ clientX: lastE.clientX, clientY: lastE.clientY, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey }); };
      const blockScroll = (e) => { if (active) e.preventDefault(); };
      function done() {
        clearTimeout(timer);
        for (const p of pushed) { p.el.style.top = p.top; p.el.classList.remove('pushed'); }
        pushed = [];
        lifted?.remove(); banner?.remove(); chip?.remove();
        el.classList.remove('drag-origin');
        document.body.classList.remove('dragging');
        active = false;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', key);
        window.removeEventListener('keyup', key);
        el.removeEventListener('touchmove', blockScroll);
      }
      const cancel = (e) => { if (e.pointerId === down.pointerId) done(); };
      if (touch) timer = setTimeout(begin, 400);
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key);
      window.addEventListener('keyup', key);
      el.addEventListener('touchmove', blockScroll, { passive: false });
    });
  }

  function longPressMenu(el, b) {
    el.addEventListener('pointerdown', (down) => {
      if (down.pointerType !== 'touch') return;
      const t = setTimeout(() => { navigator.vibrate?.(10); blockMenu(b, { x: down.clientX, y: down.clientY }); }, 450);
      const off = () => { clearTimeout(t); window.removeEventListener('pointerup', off); window.removeEventListener('pointermove', mv); };
      const mv = (e) => { if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8) off(); };
      window.addEventListener('pointerup', off); window.addEventListener('pointermove', mv);
    });
  }

  // ---------- Empty time: drag to make a block (mouse), double-click, or long-press (touch) ----------
  function emptyGestures(col, d) {
    col.addEventListener('dblclick', (e) => {
      if (e.target !== col && !e.target.classList.contains('cal-line') && !e.target.classList.contains('cal-off')) return;
      const m = snapTo(minuteAt(col, e.clientY) - 30, step);
      newBlockAt(d, clamp(m, 0, DAY - 60));
    });
    col.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      if (down.target !== col && !down.target.classList.contains('cal-line') && !down.target.classList.contains('cal-off')) return;
      const startM = Math.floor(minuteAt(col, down.clientY) / step) * step;
      if (down.pointerType === 'touch') {
        const t = setTimeout(() => { navigator.vibrate?.(10); off(); newBlockAt(d, clamp(startM, 0, DAY - 60)); }, 450);
        const mv = (e) => { if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8) off(); };
        const off = () => { clearTimeout(t); window.removeEventListener('pointerup', off); window.removeEventListener('pointermove', mv); };
        window.addEventListener('pointerup', off); window.addEventListener('pointermove', mv);
        return;
      }
      let ghost = null; let endM = startM + step;
      const move = (e) => {
        const m = Math.ceil(minuteAt(col, e.clientY) / step) * step;
        if (!ghost && Math.abs(e.clientY - down.clientY) < 6) return;
        if (!ghost) { ghost = h('div.cal-block.cat-job.lifted.new-ghost', h('div.cb-time.num')); col.append(ghost); document.body.classList.add('dragging'); }
        endM = Math.max(startM + step, m);
        ghost.style.top = `${yOf(startM)}px`; ghost.style.height = `${(endM - startM) * PX}px`; ghost.style.left = '2px'; ghost.style.width = 'calc(100% - 5px)';
        ghost.firstChild.textContent = `${clockLabel(startM)}–${clockLabel(endM)} · ${span(endM - startM)}`;
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (!ghost) return;
        ghost.remove(); document.body.classList.remove('dragging');
        newBlockAt(d, startM, endM);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
  }

  // `b`: the end, when it was dragged out. Without one, an activity's usual length can set it.
  function newBlockAt(d, a, b = null) {
    const draft = { date: d, a, b: b ?? a + 60, sized: b != null, cat: 'job' };
    if (isWide()) {
      view.selected = null;
      const host = root.querySelector('.cal-layout');
      host.querySelector('.cal-panel')?.remove();
      host.classList.add('with-panel');
      const close = () => { view.draftPanel = null; const l = root.querySelector('.cal-layout'); l?.querySelector('.cal-panel')?.remove(); l?.classList.remove('with-panel'); };
      const p = h('aside.cal-panel.card', blockForm(draft, { onDone: close, onClose: close }));
      view.draftPanel = p;
      host.append(p);
      p.querySelector('select, input')?.focus();
    } else openBlockSheet(draft);
  }

  // ---------- Task tray ----------
  // What a task can be dropped on: empty time, or a block.
  function calDrop() { return {
    targets: '[data-drop="block"], [data-drop="day"]',
    onDrop: (target, id, e) => {
      if (target.dataset.drop === 'block') planner.addTaskToBlock(id, target.dataset.id, { atMin: minuteAt(target.parentElement, e.clientY) - 15 });
      else planner.scheduleTask(id, target.dataset.day, clamp(snapTo(minuteAt(target, e.clientY) - 15, step), 0, DAY - 15));
    },
  }; }
  function taskTray() {
    const todo = planner.todoList();
    const tabs = h('div.seg.kind-seg', { role: 'tablist', 'aria-label': 'Tasks', style: { marginBottom: '12px' } }, [['todo', `To-Do${todo.count ? ` ${todo.count}` : ''}`], ['job', 'Job tasks']].map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.tray === k), onclick: () => { view.tray = k; view.trayTop = 0; redraw(); } }, l)));
    if (view.tray === 'todo') {
      return h('aside.cal-tray', tabs,
        quickAdd({ id: 'tray', small: true, draft: view.draft, placeholder: 'Add to To-Do', label: 'Add to To-Do' }),
        todoGroupsEl(todo, { extra: calDrop() }),
        h('a.linkish', { href: '#/lists' }, 'Idea lists'));
    }
    const all = store.tasks().filter((t) => t.jobId && !t.done && !t.carriedTo && !t.blockId);
    const groups = [];
    const overdue = all.filter((t) => t.due && t.due < today);
    if (overdue.length) groups.push({ label: 'From earlier days', key: 'earlier', list: overdue });
    for (const j of planner.openJobs()) {
      const phases = tasksByPhase(j.phases, store.tasksForJob(j.id), (t) => all.includes(t) && !overdue.includes(t));
      if (phases.length) groups.push({ label: planner.jobName(j.id), key: j.id, phases, list: phases.flatMap((p) => p.list) });
    }
    const folds = foldsFor({ root, redraw });
    return h('aside.cal-tray', tabs,
      h('p.muted', { style: { fontSize: '12.5px', margin: '0 0 8px' } }, 'Drag a task onto empty time to make a block, or onto a block to give it a time inside that block.'),
      groups.length ? [folds.allButtons(groups), groups.map((g) => h('section.tray-job', h('div.tray-group', folds.groupButton(g, plural(g.list.length, 'task'))),
        folds.rows(g, (button) => h('div.tray-phase', button), (t) => trayTask(t, !g.phases))))] : h('p.muted', 'Nothing unscheduled here.'));
  }
  /** `alone`: not under its job and phase, so the card says which they are. */
  function trayTask(t, alone) {
    const el = h('div.tray-task', { tabindex: '0', role: 'button', 'aria-label': `${t.title}. Enter to schedule.`, ondblclick: () => openTaskSheet({ id: t.id }),
      oncontextmenu: (e) => { e.preventDefault(); taskMenu(t, { x: e.clientX, y: e.clientY }); },
      onkeydown: (e) => { if (e.key === 'Enter') openTaskSheet({ id: t.id }); else if (e.key.toLowerCase() === 't') planner.copyTaskToTomorrow(t.id); } },
      h('input', { type: 'checkbox', 'aria-label': `Done: ${t.title}`, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) }),
      h('div', { style: { minWidth: 0, flex: 1 } }, h('div.tt-title', t.title),
        h('div.tt-meta.num', [...(alone ? [planner.ownerLabel(t), planner.phaseName(t.jobId, t.phase)] : []), t.estMinutes ? span(t.estMinutes) : null, t.due ? dueText(t.due) : null].filter(Boolean).join(' · '))),
      h('span.tt-grip', { 'aria-hidden': 'true' }, icon('grip', { size: 18 })));
    draggable(el, { data: t.id, ...calDrop() });
    return el;
  }

  // ---------- Helpers ----------
  function minuteAt(colEl, clientY) { return from + (clientY - colEl.getBoundingClientRect().top) / PX; }
  function dayUnder(x) {
    for (const c of root.querySelectorAll('.cal-day')) { const r = c.getBoundingClientRect(); if (x >= r.left && x < r.right) return c; }
    return null;
  }
  function edgeScroll(y) {
    const r = scroll.getBoundingClientRect();
    if (y < r.top + 70) scroll.scrollBy(0, -10); else if (y > r.bottom - 50) scroll.scrollBy(0, 10);
  }
  function swipeDays(el) {
    let sx = null; let sy = null; let id = null;
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { sx = e.clientX; sy = e.clientY; id = e.pointerId; } });
    el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== id || sx == null || document.body.classList.contains('dragging')) return;
      const dx = e.clientX - sx; const dy = e.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    });
  }
}

function hoursRange(a, b) { const out = []; for (let m = a; m <= b; m += 60) out.push(m); return out; }
function nowMin() { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function rangeTitle(a, b) {
  const ma = monthName(a); const mb = monthName(b);
  return ma === mb ? `${ma} ${dayNum(a)}–${dayNum(b)}` : `${monthName(a, 'short')} ${dayNum(a)} – ${monthName(b, 'short')} ${dayNum(b)}`;
}
