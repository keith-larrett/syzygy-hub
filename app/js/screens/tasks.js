// Tasks (screens 16 and 17). Replaces Todoist: every task belongs to a job (and phase), a project
// (Personal, CNC, Workshop…) or the Inbox. Quick add understands "#mudroom p3 30m tomorrow".
// Right-click or ⋯ for the menu; T copies to tomorrow morning (the original stays, marked carried over);
// D duplicates; swipe left on a phone row copies to tomorrow too.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { localDate, addDays } from '../lib/time.js';
import { parseQuickAdd, span, blockSpan, clockLabelAmPm } from '../lib/plan.js';
import { taskForm, taskMenu, openTaskSheet } from '../ui/plan-editors.js';
import { dueText } from './calendar.js';

const view = { mode: 'job', selected: null, showDone: false, draft: '' };
const wide = () => window.matchMedia('(min-width: 1100px)').matches;
const phone = () => window.matchMedia('(max-width: 819px)').matches;

/** Open tasks: not done and not carried over to another day. */
export const isOpen = (t) => !t.done && !t.carriedTo;

export function renderTasks(root) {
  root.classList.add('wide');
  const today = localDate();
  const all = store.tasks();
  const open = all.filter(isOpen);
  const dueToday = open.filter((t) => t.due === today).length;
  const overdue = open.filter((t) => t.due && t.due < today).length;

  root.append(h('div.page-head',
    h('div.grow', h('p.eyebrow.num', `${open.length} open · ${dueToday} due today · ${overdue} overdue`), h('h1', 'Tasks')),
    h('div.seg', { role: 'tablist', 'aria-label': 'Group tasks' }, [['job', 'By job'], ['project', 'By project'], ['inbox', 'Inbox'], ['today', 'Today'], ['upcoming', 'Upcoming']].map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.mode === k), onclick: () => { view.mode = k; redraw(); } }, l))),
    h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', minHeight: '44px' } },
      h('span.switch', h('input', { type: 'checkbox', checked: view.showDone, onchange: (e) => { view.showDone = e.target.checked; redraw(); } }), h('span')), 'Show done')));

  root.append(quickAdd());

  // ---- Groups ----
  const shown = all.filter((t) => view.showDone || isOpen(t) || (t.carriedTo && t.due >= addDays(today, -1)));
  const groups = [];
  const byPhase = (a, b) => (a.phase ?? 99) - (b.phase ?? 99) || (a.order ?? 0) - (b.order ?? 0);
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.priority || 4) - (b.priority || 4);
  const inbox = shown.filter((t) => !t.jobId && !t.projectId);
  if (view.mode === 'job') {
    if (inbox.length) groups.push({ label: 'Inbox', list: inbox.sort(byDue) });
    const jobIds = new Set(shown.filter((t) => t.jobId).map((t) => t.jobId));
    const order = [...planner.openJobs().map((j) => j.id), ...[...jobIds].filter((id) => !planner.openJobs().some((j) => j.id === id))];
    for (const id of order) {
      const list = shown.filter((t) => t.jobId === id);
      if (list.length) groups.push({ label: planner.jobName(id), jobId: id, list: list.sort(byPhase) });
    }
  } else if (view.mode === 'project') {
    for (const p of store.settings().projects) {
      const list = shown.filter((t) => t.projectId === p.id);
      if (list.length) groups.push({ label: p.name, projectId: p.id, list: list.sort(byDue) });
    }
    const orphans = shown.filter((t) => t.projectId && !planner.project(t.projectId));
    if (orphans.length) groups.push({ label: 'Other projects', list: orphans });
  } else if (view.mode === 'inbox') {
    groups.push({ label: 'Inbox', list: inbox.sort(byDue) });
  } else if (view.mode === 'today') {
    const od = shown.filter((t) => t.due && t.due < today && !t.carriedTo);
    const td = shown.filter((t) => t.due === today);
    if (od.length) groups.push({ label: 'Overdue', list: od.sort(byDue) });
    groups.push({ label: `Today · ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`, list: td.sort((a, b) => (a.priority || 4) - (b.priority || 4)) });
  } else {
    for (let i = 1; i <= 14; i++) {
      const d = addDays(today, i);
      const list = shown.filter((t) => t.due === d);
      if (list.length) groups.push({ label: new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), list });
    }
    const later = shown.filter((t) => t.due && t.due > addDays(today, 14));
    if (later.length) groups.push({ label: 'Later', list: later.sort(byDue) });
  }

  const sel = view.selected && store.task(view.selected);
  const listEl = groups.some((g) => g.list.length)
    ? (phone() ? phoneList(groups) : table(groups))
    : h('div.card.empty', h('h2', view.mode === 'today' ? 'Nothing due today' : 'No tasks here'),
      h('p', 'Add one above. Type # and a job or project name, p3 for a phase, 30m for an estimate and a day like tomorrow or fri.'));
  root.append(h(`div.tasks-split${sel && wide() ? '.with-panel' : ''}`, listEl,
    sel && wide() ? h('aside.card.pad.task-panel', taskForm(sel, { onClose: () => { view.selected = null; redraw(); } })) : null));

  function redraw() { clear(root); renderTasks(root); }

  // ---- Quick add ----
  function quickAdd() {
    const targets = planner.quickAddTargets();
    const input = h('input.qa-input', { value: view.draft, placeholder: 'Add a task. Type "#mudroom p3 30m tomorrow" to fill job, phase, estimate and date.', 'aria-label': 'Add a task', autocomplete: 'off' });
    const preview = h('div.qa-preview', { 'aria-live': 'polite' });
    const show = () => {
      view.draft = input.value;
      const r = parseQuickAdd(input.value, targets);
      clear(preview);
      if (!input.value.trim()) return;
      const chips = [
        r.jobId ? planner.jobName(r.jobId) : r.projectId ? planner.project(r.projectId)?.name : modeDefault().label,
        r.phase != null ? `Ph ${r.phase}` : null, r.estMinutes ? span(r.estMinutes) : null, r.due ? dueText(r.due) : null, r.priority < 4 ? `P${r.priority}` : null,
      ].filter(Boolean);
      preview.append(...chips.map((c) => h('span.chip.status-chip', c)), h('span.muted', { style: { fontSize: '12.5px' } }, 'Enter to add'));
    };
    const add = () => {
      const r = parseQuickAdd(input.value, targets);
      if (!r.title.trim()) return;
      const d = modeDefault();
      planner.createTask({ title: r.title, jobId: r.jobId ?? (r.projectId ? null : d.jobId), projectId: r.projectId ?? (r.jobId ? null : d.projectId), phase: r.phase, estMinutes: r.estMinutes, due: r.due ?? d.due, priority: r.priority });
      input.value = ''; view.draft = '';
      show();
      setTimeout(() => document.querySelector('.qa-input')?.focus(), 30);
    };
    input.addEventListener('input', show);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { input.value = ''; show(); } });
    show();
    return h('div.qa', h('label.qa-row', icon('plus', { size: 20 }), input), preview);
  }
  function modeDefault() {
    if (view.mode === 'today') return { due: today, label: 'Inbox · today' };
    return { label: 'Inbox' };
  }

  // ---- Laptop and tablet: table ----
  function table(gs) {
    return h('div', { style: { overflowX: 'auto' } }, h('table.table.task-table',
      h('thead', h('tr', h('th', { style: { width: '44px' } }, h('span.sr-only', 'Done')), h('th', 'Task'), h('th', 'Phase'), h('th.r', 'Estimate'), h('th', 'Due'), h('th', 'Priority'), h('th', 'Scheduled'), h('th', h('span.sr-only', 'Actions')))),
      gs.map((g) => h('tbody',
        h('tr.group-row', h('th', { colspan: 8 }, g.label, g.jobId ? h('a', { href: `#/jobs/${g.jobId}`, style: { marginLeft: '10px', textTransform: 'none', letterSpacing: 0 } }, 'Open job') : null)),
        g.list.map((t) => row(t))))));
  }
  function row(t) {
    const blk = t.blockId && store.block(t.blockId);
    const late = t.due && t.due < today && isOpen(t);
    const tr = h(`tr.link.task-row${t.id === view.selected ? '.selected' : ''}${t.carriedTo || t.done ? '.muted-row' : ''}`, {
      tabindex: '0',
      onclick: (e) => { if (e.target.closest('input, button, a')) return; select(t); },
      oncontextmenu: (e) => { e.preventDefault(); taskMenu(t, { x: e.clientX, y: e.clientY }); },
      onkeydown: (e) => rowKeys(e, t),
    },
      h('td', h('label.tick', h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': `Done: ${t.title}`, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) }))),
      h('td', h('span.title', { style: { textDecoration: t.done ? 'line-through' : 'none' } }, t.title),
        t.carriedTo ? h('span.chip.status-chip', { style: { marginLeft: '8px' } }, icon('undo'), `Carried over to ${dueText(t.carriedTo)}`) : null,
        t.repeat ? h('span.muted', { title: 'Repeats', style: { marginLeft: '6px' } }, '↻') : null,
        t.checklist?.length ? h('span.num.muted', { style: { marginLeft: '8px', fontSize: '12.5px' } }, `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`) : null,
        view.mode !== 'job' && (t.jobId || t.projectId) ? h('span.sub', planner.ownerLabel(t)) : null),
      h('td.num', t.phase != null ? `Ph ${t.phase}` : h('span.muted', '—')),
      h('td.r.num', t.estMinutes ? span(t.estMinutes) : ''),
      h(`td.num${late ? '.neg' : ''}`, t.due ? dueText(t.due) : ''),
      h(`td.num${t.priority === 1 ? '.neg' : ''}`, t.priority && t.priority < 4 ? `P${t.priority}` : h('span.muted', 'P4')),
      h('td', blk ? h('a.chip.sched-chip', { href: `#/calendar?d=${blk.date}&b=${blk.id}` }, icon('calendar'), `${new Date(`${blk.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })} ${clockLabelAmPm(blockSpan(blk).a)}`) : h('span.muted', 'Not scheduled')),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${t.title}`, onclick: (e) => taskMenu(t, { from: e.currentTarget }) }, icon('more'))));
    return tr;
  }
  function rowKeys(e, t) {
    if (e.target !== e.currentTarget) return;
    const k = e.key.toLowerCase();
    if (e.key === 'Enter') { e.preventDefault(); select(t); }
    else if (e.key === ' ') { e.preventDefault(); planner.setTaskDone(t.id, !t.done); }
    else if (k === 't' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); planner.copyTaskToTomorrow(t.id); }
    else if (k === 'd' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); planner.duplicateTask(t.id); }
    else if (e.key === 'Delete') { e.preventDefault(); planner.deleteTask(t.id); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); taskMenu(t, { from: e.currentTarget }); }
  }
  function select(t) {
    if (wide()) { view.selected = t.id; redraw(); }
    else openTaskSheet({ id: t.id });
  }

  // ---- Phone: 56 px rows, swipe left to copy to tomorrow ----
  function phoneList(gs) {
    return h('div', gs.map((g) => h('div.card', { style: { marginBottom: '14px', overflow: 'hidden' } },
      h('div.group-row', g.label),
      g.list.map((t) => phoneRow(t)))));
  }
  function phoneRow(t) {
    const late = t.due && t.due < today && isOpen(t);
    const meta = [t.phase != null ? `Ph ${t.phase}` : null, t.estMinutes ? span(t.estMinutes) : null, t.due ? dueText(t.due) : null, t.priority < 4 ? `P${t.priority}` : null].filter(Boolean).join(' · ');
    const inner = h(`div.task-prow${t.carriedTo || t.done ? '.muted-row' : ''}`,
      h('label.tick', h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': `Done: ${t.title}`, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) })),
      h('button.tp-main', { type: 'button', onclick: () => openTaskSheet({ id: t.id }) },
        h('span.tp-title', { style: { textDecoration: t.done ? 'line-through' : 'none' } }, t.title),
        h(`span.tp-meta.num${late ? '.neg' : ''}`, t.carriedTo ? `Carried over to ${dueText(t.carriedTo)}` : meta || (view.mode !== 'job' ? planner.ownerLabel(t) : ''))),
      h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${t.title}`, onclick: (e) => taskMenu(t, { from: e.currentTarget }) }, icon('more')));
    const wrap = h('div.swipe', h('div.swipe-under', icon('undo', { size: 18 }), 'Tomorrow'), inner);
    if (!t.carriedTo && !t.done) swipeLeft(inner, () => planner.copyTaskToTomorrow(t.id));
    return wrap;
  }
}

/** Swipe a row left past 90 px to act (touch). The row slides back either way. */
function swipeLeft(el, act) {
  let sx = null; let sy = null; let dx = 0; let locked = null;
  el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; sx = e.clientX; sy = e.clientY; dx = 0; locked = null; });
  el.addEventListener('pointermove', (e) => {
    if (sx == null) return;
    const mx = e.clientX - sx; const my = e.clientY - sy;
    if (locked == null && Math.hypot(mx, my) > 10) locked = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
    if (locked !== 'x') return;
    dx = Math.min(0, Math.max(-140, mx));
    el.style.transform = `translateX(${dx}px)`;
  });
  const end = () => {
    if (sx == null) return;
    sx = null;
    el.style.transition = 'transform .18s'; el.style.transform = '';
    setTimeout(() => { el.style.transition = ''; }, 200);
    if (dx < -90) act();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.style.touchAction = 'pan-y';
}

/** The job's tasks by phase, for the Job detail Tasks tab. */
export function jobTasksPanel(job) {
  const list = store.tasksForJob(job.id);
  const phases = (job.phases || []).filter((p) => p.on !== false);
  const known = new Set(phases.map((p) => p.n));
  const groups = phases.map((p) => ({ p, list: list.filter((t) => t.phase === p.n) }));
  const other = list.filter((t) => t.phase == null || !known.has(t.phase));
  const today = localDate();
  const row = (t) => {
    const blk = t.blockId && store.block(t.blockId);
    return h(`div.jt-row${t.carriedTo || t.done ? '.muted-row' : ''}`, { oncontextmenu: (e) => { e.preventDefault(); taskMenu(t, { x: e.clientX, y: e.clientY }); } },
      h('label.tick', h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': `Done: ${t.title}`, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) })),
      h('button.tp-main', { type: 'button', onclick: () => openTaskSheet({ id: t.id }) },
        h('span.tp-title', { style: { textDecoration: t.done ? 'line-through' : 'none' } }, t.title),
        h(`span.tp-meta.num${t.due && t.due < today && isOpen(t) ? '.neg' : ''}`, [t.estMinutes ? span(t.estMinutes) : null, t.due ? dueText(t.due) : null, t.carriedTo ? `carried over to ${dueText(t.carriedTo)}` : null].filter(Boolean).join(' · '))),
      blk ? h('a.chip.sched-chip', { href: `#/calendar?d=${blk.date}&b=${blk.id}` }, icon('calendar'), `${new Date(`${blk.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })} ${clockLabelAmPm(blockSpan(blk).a)}`) : null,
      h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${t.title}`, onclick: (e) => taskMenu(t, { from: e.currentTarget }) }, icon('more')));
  };
  const openCount = list.filter(isOpen).length;
  return h('div', { style: { display: 'grid', gap: '14px' } },
    h('p.muted', { style: { margin: 0 } }, list.length ? `${openCount} open, ${list.filter((t) => t.done).length} done.` : 'No tasks yet. Add the starter tasks from this job\'s phases, or add your own.'),
    [...groups, ...(other.length ? [{ p: { n: '', name: 'No phase' }, list: other }] : [])].filter((g) => g.list.length).map((g) =>
      h('div.card', { style: { overflow: 'hidden' } },
        h('div.group-row', g.p.n === '' ? g.p.name : `Ph ${g.p.n} · ${g.p.name}`),
        g.list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(row))));
}
