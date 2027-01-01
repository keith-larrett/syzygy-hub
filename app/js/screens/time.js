// Time clock and timesheets (screens/18-TimeLaptop.png). Replaces TSheets.
// Week grid: drag an entry's edges to change its times, drag the middle to move it (15-minute snap),
// right-click or long-press for split, duplicate, edit and delete. The day list below does the same
// with buttons, for keyboard and phone.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money } from '../lib/format.js';
import * as store from '../data/store.js';
import * as clock from '../data/clock.js';
import {
  localDate, addDays, weekStart, summarise, entryMinutes, isRunning, minuteOfDay, duration, hm, stopwatch,
  snap, retime, atMinute,
} from '../lib/time.js';
import { openClockSheet, openRunningSheet, quarterRow, openEntrySheet, askRoom } from '../ui/time-sheets.js';
import { openMenu, menuFrom } from '../ui/menu.js';
import { confirmSheet } from '../ui/sheet.js';

const view = { week: null, day: null, selected: null };

const dayName = (iso, style = 'long') => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: style });
const dayLong = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const dayShort = (iso) => `${dayName(iso, 'short')} ${Number(iso.slice(8))}`;
const clockText = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/, '');

export function catOf(t) {
  if (t.jobId) return 'job';
  return store.settings().overheadCategories.find((c) => c.id === t.overhead)?.cat || 'admin';
}
function shortLabel(t) {
  if (!t.jobId) return clock.overheadName(t.overhead, t.partId);
  const j = store.job(t.jobId);
  return `${j?.name || 'Deleted job'}${t.phase != null ? ` · Ph ${t.phase}` : ''}`;
}

export function entryMenu(t, { x, y, from } = {}) {
  const running = isRunning(t);
  const mid = t.start && t.end ? snap((minuteOfDay(t.start) + minuteOfDay(t.end)) / 2) : null;
  const items = [
    { label: running ? 'Change start time or job' : 'Edit', icon: 'edit', onClick: () => (running ? openRunningSheet() : openEntrySheet({ id: t.id })) },
    !running && mid != null ? { label: `Split at ${hm(mid)}`, icon: 'switch', onClick: () => clock.split(t.id, atMinute(t.date, mid)) } : null,
    !running ? { label: 'Duplicate', icon: 'duplicate', onClick: () => clock.duplicateEntry(t.id) } : null,
    t.jobId ? { label: 'Open job', icon: 'jobs', onClick: () => { location.hash = `#/jobs/${t.jobId}`; } } : null,
    !running ? { label: 'Delete', icon: 'trash', danger: true, onClick: async () => { if (await confirmSheet({ title: 'Delete this time?', message: 'You can undo for a few seconds afterwards.' })) clock.deleteEntry(t.id); } } : null,
  ];
  return from ? menuFrom(from, items) : openMenu(x, y, items);
}

export function renderTime(root) {
  root.classList.add('wide');
  const today = localDate();
  view.week ||= weekStart(today);
  view.day ||= today;
  if (weekStart(view.day) !== view.week) view.day = view.week === weekStart(today) ? today : addDays(view.week, 4);
  const s = store.settings();
  const days = Array.from({ length: 7 }, (_, i) => addDays(view.week, i)).filter((d) => d <= today || store.entriesOn(d).length);
  const weekEntries = days.flatMap((d) => store.entriesOn(d));
  const sum = summarise(weekEntries, Date.now(), store.billedTime);
  const notShop = new Set(s.overheadCategories.filter((c) => c.notShop).map((c) => c.id));
  const shopOverhead = weekEntries.filter((t) => !store.billedTime(t) && !notShop.has(t.overhead)).reduce((a, t) => a + entryMinutes(t), 0);
  const shopAll = sum.jobMinutes + shopOverhead;
  const r = store.running();

  // ---- Head ----
  const weekLabel = new Date(`${view.week}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  root.append(h('div.page-head',
    h('div.grow', h('p.eyebrow', `Week of ${weekLabel} · ${duration(sum.minutes)} clocked`), h('h1', 'Time')),
    h('button.btn', { type: 'button', onclick: () => openEntrySheet({ date: view.day }) }, icon('plus', { size: 18 }), 'Add time'),
    h('div', { style: { display: 'flex', gap: '6px' } },
      h('button.btn', { type: 'button', 'aria-label': 'Previous week', onclick: () => go(-7) }, icon('chevronLeft', { size: 18 })),
      view.week !== weekStart(today) ? h('button.btn', { type: 'button', onclick: () => { view.week = weekStart(today); view.day = today; redraw(); } }, 'This week') : null,
      h('button.btn', { type: 'button', 'aria-label': 'Next week', disabled: view.week >= weekStart(today), onclick: () => go(7) }, icon('chevronRight', { size: 18 })))));
  function go(n) { view.week = addDays(view.week, n); view.day = null; view.selected = null; redraw(); }
  function redraw() { clear(root); renderTime(root); }

  // ---- Stat cards ----
  const stat = (label, value, note, extra = {}) => h('div.card.pad.stat', extra, h('p.eyebrow', label), h('div.val', value), note ? h('div.note', note) : null);
  const [lo, hi] = s.overheadTarget || [0.3, 0.4];
  const ohShare = shopAll ? shopOverhead / shopAll : null;
  const unapproved = days.filter((d) => d < today && store.entriesOn(d).some((t) => !t.approved && !isRunning(t)));
  root.append(h('div.time-stats',
    r ? h('div.card.pad.stat.running-card',
      h('p.eyebrow', 'Running'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } },
        h('div.val.big.num', { 'data-start': r.start, style: { color: 'var(--cherry)' } }, stopwatch(Date.now() - Date.parse(r.start))),
        h('button.btn.primary.clock-stop', { type: 'button', onclick: () => clock.stop() }, icon('stop', { size: 16 }), 'Stop')),
      h('button.linkish', { type: 'button', onclick: openRunningSheet }, `${clock.targetLabel(r)}${r.phase != null ? ` · Ph ${r.phase}` : ''}`),
      h('button.linkish', { type: 'button', onclick: openRunningSheet }, `Started ${clockText(r.start)} · change`),
      quarterRow(r, { label: false }))
      : h('div.card.pad.stat', h('p.eyebrow', 'Clock'),
        h('button.btn.primary.lg.clock-go', { type: 'button', style: { width: '100%' }, onclick: () => openClockSheet() }, icon('play', { size: 20 }), 'Start clock'),
        h('div.note', 'Job and phase, or an activity')),
    stat('Job hours', `${(sum.jobMinutes / 60).toFixed(2)} h`, sum.minutes ? `${Math.round((sum.jobMinutes / sum.minutes) * 100)}% of clocked` : 'Nothing yet'),
    stat('Overhead', `${(sum.overheadMinutes / 60).toFixed(2)} h`, ohShare == null ? `Target ${Math.round(lo * 100)}–${Math.round(hi * 100)}%`
      : `${Math.round(ohShare * 100)}% of shop hours · target ${Math.round(lo * 100)}–${Math.round(hi * 100)}%`),
    stat(`Labor value`, money(Math.round((sum.jobMinutes / 60) * s.shopRateCents)), `Job hours at ${money(s.shopRateCents, { whole: true })}`),
    h('div.card.pad.stat', h('p.eyebrow', 'Review'),
      unapproved.length
        ? [h('button.btn.primary', { type: 'button', style: { width: '100%' }, onclick: () => clock.approveDay(unapproved[0]) }, icon('check', { size: 18 }), `Approve ${dayName(unapproved[0])}`),
          h('div.note', unapproved.length > 1 ? `${unapproved.length} days to approve this week` : 'Check the day, then approve')]
        : [h('div.val', { style: { fontSize: '17px' } }, 'All approved'), h('div.note', 'Past days this week')])));

  // ---- Week grid ----
  const timed = weekEntries.filter((t) => t.start);
  let from = 7 * 60; let to = 18 * 60;
  for (const t of timed) {
    from = Math.min(from, minuteOfDay(t.start));
    to = Math.max(to, t.end ? minuteOfDay(t.end) || 24 * 60 : minuteOfDay(new Date().toISOString()));
  }
  from = Math.floor(from / 60) * 60; to = Math.min(24 * 60, Math.ceil(to / 60) * 60);
  const span = to - from;
  const pct = (m) => `${((m - from) / span) * 100}%`;
  const ticks = [];
  for (let m = from; m <= to; m += 60) ticks.push(m);
  const hourLabel = (m) => { const hr = Math.floor(m / 60) % 24; return `${hr % 12 || 12}${hr < 12 ? 'a' : 'p'}`; };

  const grid = h('div.card.week-grid', { role: 'grid', 'aria-label': 'Week of time entries' },
    h('div.wg-row.wg-head', h('div'), h('div.wg-track', ticks.map((m) => h('span.wg-tick', { style: { left: pct(m) } }, hourLabel(m)))), h('div.eyebrow.r', 'Total'), h('div.eyebrow', 'Review')),
    [...days].reverse().map((d) => dayRow(d)));
  root.append(grid);

  function dayRow(d) {
    const list = store.entriesOn(d);
    const total = list.reduce((a, t) => a + entryMinutes(t), 0);
    const untimed = list.filter((t) => !t.start).reduce((a, t) => a + entryMinutes(t), 0);
    const anyRunning = list.some(isRunning);
    const allOk = list.length && list.every((t) => t.approved || isRunning(t));
    const track = h('div.wg-track', { 'data-day': d, ondblclick: (e) => {
      if (e.target !== track) return;
      const rect = track.getBoundingClientRect();
      const m = snap(from + ((e.clientX - rect.left) / rect.width) * span);
      openEntrySheet({ date: d, startMin: m, endMin: m + 60 });
    } }, ticks.map((m) => h('i.wg-line', { style: { left: pct(m) } })));
    for (const t of list.filter((x) => x.start)) track.append(bar(t));
    return h(`div.wg-row${d === view.day ? '.on' : ''}`,
      h('button.wg-day.num', { type: 'button', onclick: () => { view.day = d; view.selected = null; redraw(); } }, dayShort(d)),
      track,
      h('div.r.num', duration(total), untimed ? h('span.sub', `${hm(untimed)} untimed`) : null),
      h('div', anyRunning ? h('span.chip.st-warn', icon('time'), 'Running')
        : !list.length ? null
          : allOk ? h('span.chip.st-good', icon('check'), 'Approved')
            : d < today ? h('button.btn.small', { type: 'button', onclick: () => clock.approveDay(d) }, 'Approve') : h('span.chip.status-chip', 'Today')));
  }

  function bar(t) {
    const running = isRunning(t);
    const a = minuteOfDay(t.start);
    const b = running ? minuteOfDay(new Date().toISOString()) : (t.end ? (minuteOfDay(t.end) || 24 * 60) : a + entryMinutes(t));
    const el = h(`div.wg-bar.cat-${catOf(t)}${t.id === view.selected ? '.sel' : ''}${running ? '.running' : ''}`, {
      style: { left: pct(a), width: `${(Math.max(b - a, 5) / span) * 100}%` },
      title: `${clock.targetLabel(t)}${t.phase != null ? ` · ${clock.phaseLabel(t)}` : ''}\n${clockText(t.start)}–${running ? 'now' : clockText(t.end)} · ${hm(entryMinutes(t))}${t.note ? `\n${t.note}` : ''}`,
      tabindex: '0', role: 'button', 'aria-label': `${clock.targetLabel(t)}, ${hm(entryMinutes(t))}`,
      onclick: () => { if (el.dataset.moved) return; view.day = t.date; view.selected = t.id; redraw(); },
      oncontextmenu: (e) => { e.preventDefault(); entryMenu(t, { x: e.clientX, y: e.clientY }); },
      onkeydown: (e) => { if (e.key === 'Enter') openEntrySheet({ id: t.id }); if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); entryMenu(t, { from: el }); } },
    }, running ? null : h('span.wg-edge.l'), h('span.wg-label', shortLabel(t)), running ? null : h('span.wg-edge.r'));
    if (!running) dragBar(el, t, a, b);
    return el;
  }

  // Drag to move or stretch, 15-minute snap. Touch needs a 400 ms press first so the page still scrolls.
  function dragBar(el, t, a, b) {
    el.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      const track = el.parentElement;
      const pxPerMin = track.getBoundingClientRect().width / span;
      const mode = down.target.classList.contains('l') ? 'l' : down.target.classList.contains('r') ? 'r' : 'move';
      const step = s.snapMinutes || 15;
      let active = false; let na = a; let nb = b; let timer = null;
      const startDrag = () => { active = true; el.classList.add('dragging-bar'); try { el.setPointerCapture(down.pointerId); } catch { /* ignore */ } if (down.pointerType === 'touch') navigator.vibrate?.(10); };
      if (down.pointerType === 'touch') timer = setTimeout(startDrag, 400);
      const move = (e) => {
        const dx = e.clientX - down.clientX;
        if (!active) { if (down.pointerType === 'touch') { if (Math.abs(dx) > 8 || Math.abs(e.clientY - down.clientY) > 8) done(); return; } if (Math.abs(dx) < 4) return; startDrag(); }
        e.preventDefault();
        const dm = Math.round(dx / pxPerMin / step) * step;
        if (mode === 'l') { na = Math.min(a + dm, b - step); nb = b; }
        else if (mode === 'r') { na = a; nb = Math.max(b + dm, a + step); }
        else { na = a + dm; nb = b + dm; }
        na = Math.max(0, na); nb = Math.min(24 * 60, nb);
        el.style.left = pct(na);
        el.style.width = `${((nb - na) / span) * 100}%`;
        el.querySelector('.wg-label').textContent = `${hm(na)}–${hm(nb)}`;
      };
      const up = async () => {
        const was = active;
        done();
        if (was && (na !== a || nb !== b)) {
          el.dataset.moved = '1';
          const next = retime(t, na, nb);
          const room = await askRoom(next.start, next.end, [t.id]);
          if (room) clock.saveEntry(t.id, next, room); else redraw();
        }
      };
      const done = () => {
        clearTimeout(timer); active = false; el.classList.remove('dragging-bar');
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', done);
      };
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', done);
    });
  }

  // ---- The selected day ----
  const list = store.entriesOn(view.day);
  const sel = view.selected && store.timeEntry(view.selected);
  const rows = list.map((t) => {
    const running = isRunning(t);
    return h(`tr.link${t.id === view.selected ? '.selected' : ''}`, {
      onclick: () => { view.selected = t.id; redraw(); },
      ondblclick: () => openEntrySheet({ id: t.id }),
      oncontextmenu: (e) => { e.preventDefault(); entryMenu(t, { x: e.clientX, y: e.clientY }); },
    },
      h('td.num', { style: { whiteSpace: 'nowrap' } }, t.start ? `${clockText(t.start)}–${running ? 'now' : t.end ? clockText(t.end) : ''}` : h('span.muted', 'No times')),
      h('td', h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, h(`span.cat-dot.cat-${catOf(t)}`),
        h('span', t.jobId ? `${clock.targetLabel(t)}${t.phase != null ? ` · Ph ${t.phase}` : ''}` : clock.overheadName(t.overhead, t.partId))),
        t.phaseGuessed ? h('span.sub', 'Phase guessed from the note') : null,
        t.jobId && !store.billedTime(t) ? h('span.sub', 'Not billed, counts as overhead') : null,
        !t.jobId && t.aboutJobId ? h('span.sub', `Lead and design: ${store.job(t.aboutJobId)?.name || ''}`) : null),
      h('td', { style: { maxWidth: '340px' } }, h('span.clip2', t.note || '')),
      h('td.r.num', hm(entryMinutes(t))),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': 'Entry actions', onclick: (e) => { e.stopPropagation(); entryMenu(t, { from: e.currentTarget }); } }, icon('more'))));
  });
  const dayTotal = list.reduce((a, t) => a + entryMinutes(t), 0);
  root.append(h('div.time-day',
    h('div',
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '14px', flexWrap: 'wrap', margin: '28px 0 12px' } },
        h('h2.section-title', dayLong(view.day)),
        h('span.muted', { style: { fontSize: '13.5px' } }, 'Drag an entry\'s edges in the week to change it. Right-click for split and duplicate.')),
      list.length
        ? h('div', { style: { overflowX: 'auto' } }, h('table.table',
          h('thead', h('tr', h('th', 'Time'), h('th', 'Job, phase or activity'), h('th', 'Note'), h('th.r', 'Hours'), h('th', h('span.sr-only', 'Actions')))),
          h('tbody', rows),
          h('tfoot', h('tr', h('th', { colspan: 3 }, 'Day total'), h('th.r.num', hm(dayTotal)), h('th')))))
        : h('div.card.empty', h('p', 'Nothing clocked this day.'), h('button.btn', { type: 'button', onclick: () => openEntrySheet({ date: view.day }) }, icon('plus', { size: 18 }), 'Add time'))),
    sel ? selectedPanel(sel) : null));

  function selectedPanel(t) {
    const running = isRunning(t);
    const mid = t.start && t.end ? snap((minuteOfDay(t.start) + minuteOfDay(t.end)) / 2) : null;
    return h('aside.card.pad.sel-panel',
      h('p.eyebrow', 'Selected entry'),
      h('div', { style: { fontWeight: 600, color: 'var(--heading)', fontSize: '16px', margin: '6px 0' } }, `${clock.targetLabel(t)}${t.phase != null ? ` · Ph ${t.phase}` : ''}`),
      h('div.num.muted', { style: { marginBottom: '14px' } }, `${t.start ? `${clockText(t.start)}–${running ? 'now' : clockText(t.end)} · ` : ''}${hm(entryMinutes(t))}`),
      h('div', { style: { display: 'grid', gap: '8px' } },
        running ? h('button.btn', { type: 'button', onclick: openRunningSheet }, icon('edit', { size: 18 }), 'Change start time or job') : null,
        !running && mid != null ? h('button.btn', { type: 'button', onclick: () => clock.split(t.id, atMinute(t.date, mid)) }, icon('switch', { size: 18 }), `Split at ${hm(mid)}`) : null,
        !running ? h('button.btn', { type: 'button', onclick: () => clock.duplicateEntry(t.id) }, icon('duplicate', { size: 18 }), 'Duplicate') : null,
        !running ? h('button.btn', { type: 'button', onclick: () => openEntrySheet({ id: t.id }) }, icon('edit', { size: 18 }), 'Change job, phase or times') : null,
        !running ? h('button.btn.danger', { type: 'button', onclick: async () => { if (await confirmSheet({ title: 'Delete this time?', message: 'You can undo for a few seconds afterwards.' })) { clock.deleteEntry(t.id); view.selected = null; } } }, icon('trash', { size: 18 }), 'Delete') : null));
  }
}
