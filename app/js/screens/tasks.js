// Tasks (screens 16 and 17). To-Do is the standing list of tasks without a job (lib/todo.js); the other
// tabs show jobs' tasks too. Quick add understands "#mudroom p3 30m tomorrow".
// Right-click or ⋯ for the menu; T copies to tomorrow morning (the original stays, marked carried over);
// D duplicates; swipe left on a phone row copies to tomorrow too.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { localDate, addDays } from '../lib/time.js';
import { span, clockLabelAmPm } from '../lib/plan.js';
import { tasksByPhase } from '../lib/phases.js';
import { plural } from '../lib/format.js';
import { taskForm, taskMenu, openTaskSheet } from '../ui/plan-editors.js';
import { todoGroupsEl, todoRow, quickAdd, dueText } from '../ui/todo-list.js';

const view = { mode: 'todo', selected: null, showDone: false, draft: {} };
// Jobs (by id) and phases (by phaseKey) folded shut on By job, kept on this device.
const FOLD_KEY = 'hub-tasks-folded';
const folded = new Set((() => { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || []; } catch { return []; } })());
const phaseKey = (jobId, p) => `${jobId}/${p.n ?? 'loose'}`;
const rememberFolds = () => localStorage.setItem(FOLD_KEY, JSON.stringify([...folded]));
const wide = () => window.matchMedia('(min-width: 1100px)').matches;
const phone = () => window.matchMedia('(max-width: 819px)').matches;

/** Open tasks: not done and not carried over to another day. */
export const isOpen = (t) => !t.done && !t.carriedTo;

export function renderTasks(root) {
  root.classList.add('wide');
  const today = localDate();
  const all = store.tasks();
  const open = all.filter(isOpen);
  const due = planner.deadline;
  const dueToday = open.filter((t) => due(t) === today).length;
  const overdue = open.filter((t) => due(t) && due(t) < today).length;

  root.append(h('div.page-head',
    h('div.grow', h('p.eyebrow.num', `${planner.todoList().count} on To-Do · ${open.filter((t) => t.jobId).length} on jobs · ${dueToday} due today · ${overdue} overdue`), h('h1', 'Tasks')),
    h('div.seg', { role: 'tablist', 'aria-label': 'Group tasks' }, [['todo', 'To-Do'], ['job', 'By job'], ['today', 'Today'], ['upcoming', 'Upcoming']].map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.mode === k), onclick: () => { view.mode = k; redraw(); } }, l))),
    h('a.btn', { href: '#/lists' }, icon('lists', { size: 18 }), 'Idea lists'),
    h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', minHeight: '44px' } },
      h('span.switch', h('input', { type: 'checkbox', checked: view.showDone, onchange: (e) => { view.showDone = e.target.checked; redraw(); } }), h('span')), 'Show done')));

  root.append(quickAdd({ id: 'tasks', draft: view.draft, where: view.mode === 'today' ? 'To-Do, due today' : 'To-Do', defaults: () => (view.mode === 'today' ? { due: today } : {}),
    placeholder: phone() ? 'Add a task' : 'Add a task. Type p1 for its priority, #mudroom for a job or list, 30m or a day like fri.' }));

  // ---- Groups ----
  const shown = all.filter((t) => view.showDone || isOpen(t) || (t.carriedTo && t.due >= addDays(today, -1)));
  const groups = [];
  const byDue = (a, b) => (due(a) || '9999').localeCompare(due(b) || '9999') || (a.priority || 4) - (b.priority || 4);
  if (view.mode === 'job') {
    const jobIds = new Set(shown.filter((t) => t.jobId).map((t) => t.jobId));
    const order = [...planner.openJobs().map((j) => j.id), ...[...jobIds].filter((id) => !planner.openJobs().some((j) => j.id === id))];
    for (const id of order) {
      const phases = tasksByPhase(store.job(id)?.phases, all.filter((t) => t.jobId === id), (t) => shown.includes(t));
      if (phases.length) groups.push({ label: planner.jobName(id), jobId: id, phases, list: phases.flatMap((p) => p.list) });
    }
  } else if (view.mode === 'today') {
    const od = shown.filter((t) => due(t) && due(t) < today && !t.carriedTo);
    const td = shown.filter((t) => !od.includes(t) && (due(t) === today || (!t.jobId && planner.sittings(t).some((x) => x.date === today))));
    if (od.length) groups.push({ label: 'Overdue', list: od.sort(byDue) });
    groups.push({ label: `Today · ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`, list: td.sort((a, b) => (a.priority || 4) - (b.priority || 4)) });
  } else if (view.mode === 'upcoming') {
    for (let i = 1; i <= 14; i++) {
      const d = addDays(today, i);
      const list = shown.filter((t) => due(t) === d);
      if (list.length) groups.push({ label: new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), list });
    }
    const later = shown.filter((t) => due(t) && due(t) > addDays(today, 14));
    if (later.length) groups.push({ label: 'Later', list: later.sort(byDue) });
  }

  const sel = view.selected && store.task(view.selected);
  const listEl = view.mode === 'todo' ? todoCard() : groups.some((g) => g.list.length)
    ? (phone() ? phoneList(groups) : table(groups))
    : h('div.card.empty', h('h2', view.mode === 'today' ? 'Nothing due today' : 'No tasks here'),
      h('p', 'Add one above. Type # and a job or list name, 30m for an estimate and a day like tomorrow or fri. After a job, p3 is the phase; otherwise it\'s the priority.'));
  if (view.mode === 'job' && groups.length) root.append(foldAllButtons());
  root.append(h(`div.tasks-split${sel && wide() ? '.with-panel' : ''}`, listEl,
    sel && wide() ? h('aside.card.pad.task-panel', taskForm(sel, { onClose: () => { view.selected = null; redraw(); } })) : null));

  function redraw() { clear(root); renderTasks(root); }

  // ---- Folding jobs ----
  function isFolded(g) { return !!g.jobId && folded.has(g.jobId); }
  function refold(focus) { rememberFolds(); redraw(); root.querySelector(focus)?.focus({ preventScroll: true }); }
  function foldAllButtons() {
    // Collapsing folds the phases too, so a job opened afterwards shows its phases first.
    const ids = groups.map((g) => g.jobId);
    const keys = groups.flatMap((g) => [g.jobId, ...g.phases.map((p) => phaseKey(g.jobId, p))]);
    return h('div.fold-all',
      h('button.btn.small#fold-expand', { type: 'button', disabled: !keys.some((k) => folded.has(k)), onclick: () => { keys.forEach((k) => folded.delete(k)); refold('#fold-collapse'); } }, icon('chevronDown', { size: 18 }), 'Expand all'),
      h('button.btn.small#fold-collapse', { type: 'button', disabled: ids.every((id) => folded.has(id)), onclick: () => { keys.forEach((k) => folded.add(k)); refold('#fold-expand'); } }, icon('chevronRight', { size: 18 }), 'Collapse all'));
  }
  function foldToggle(key, cls, ...content) {
    const shut = folded.has(key);
    return h(`button.fold-btn${cls}`, { type: 'button', 'data-fold': key, 'aria-expanded': String(!shut),
      onclick: () => { if (shut) folded.delete(key); else folded.add(key); refold(`[data-fold="${CSS.escape(key)}"]`); } },
      icon(shut ? 'chevronRight' : 'chevronDown', { size: 20 }), content);
  }
  function foldButton(g) {
    const n = g.list.filter(isOpen).length;
    return foldToggle(g.jobId, '', h('span.fold-name', g.label), h('span.fold-count', n ? `${n} open` : 'All done'));
  }
  function phaseButton(g, p) {
    return foldToggle(phaseKey(g.jobId, p), '.phase', h('span.fold-name', p.name || 'Phase'),
      p.billable ? null : h('span.fold-count', 'not billed'),
      folded.has(phaseKey(g.jobId, p)) ? h('span.fold-count', plural(p.list.length, 'task')) : null);
  }
  /** A group's rows. A job's go under its phases, as on the job page, unless it has none. */
  function groupRows(g, phaseHead, taskRow) {
    if (isFolded(g)) return null;
    if (!g.phases || g.phases.every((p) => p.loose)) return g.list.map(taskRow);
    return g.phases.map((p) => [phaseHead(g, p), folded.has(phaseKey(g.jobId, p)) ? null : p.list.map(taskRow)]);
  }

  // ---- To-Do ----
  function todoCard() {
    const done = view.showDone ? all.filter((t) => t.done && !t.jobId && t.todo !== false).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 30) : [];
    return h('div.card.todo-card', todoGroupsEl(planner.todoList(), { onOpen: select, selected: false }),
      done.length ? h('section.todo-group', h('div.todo-head', h('h3', 'Done')), done.map((t) => todoRow(t, { onOpen: select }))) : null);
  }

  // ---- Laptop and tablet: table ----
  function table(gs) {
    const byJob = view.mode === 'job'; // phases are headings there, not a column
    const phaseHead = (g, p) => h('tr.phase-row', h('th', { colspan: 2, scope: 'rowgroup' }, phaseButton(g, p)),
      h('td.r.num', p.estMinutes ? h('span', { title: 'Estimate for the phase' }, span(p.estMinutes)) : ''), h('td', { colspan: 4 }));
    return h('div', { style: { overflowX: 'auto' } }, h(`table.table.task-table${byJob ? '.by-job' : ''}`,
      h('thead', h('tr', h('th', { style: { width: byJob ? '92px' : '44px' } }, h('span.sr-only', 'Done')), h('th', 'Task'), byJob ? null : h('th', 'Phase'), h('th.r', 'Estimate'), h('th', 'Due'), h('th', 'Priority'), h('th', 'Scheduled'), h('th', h('span.sr-only', 'Actions')))),
      gs.map((g) => h('tbody',
        h(`tr.group-row${g.jobId ? '.foldable' : ''}`, h('th', { colspan: byJob ? 7 : 8 }, g.jobId
          ? h('div.fold-head', foldButton(g), h('a', { href: `#/jobs/${g.jobId}` }, 'Open job'))
          : g.label)),
        groupRows(g, phaseHead, row)))));
  }
  function row(t) {
    const list = planner.sittings(t);
    const next = list.find((x) => x.date >= today) || list.at(-1);
    const worked = planner.workedMinutes(t);
    const late = due(t) && due(t) < today && isOpen(t);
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
      view.mode === 'job' ? null : h('td.num', t.phase != null ? `Ph ${t.phase}` : h('span.muted', '—')),
      h('td.r.num', t.estMinutes ? span(t.estMinutes) : ''),
      h(`td.num${late ? '.neg' : ''}`, due(t) ? dueText(due(t)) : ''),
      h(`td.num${t.priority === 1 ? '.neg' : ''}`, t.priority && t.priority < 4 ? `P${t.priority}` : h('span.muted', 'P4')),
      h('td', next ? h('a.chip.sched-chip', { href: `#/calendar?d=${next.date}&b=${next.block.id}` }, icon('calendar'), `${new Date(`${next.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })} ${clockLabelAmPm(next.a)}`) : worked ? null : h('span.muted', 'Not scheduled'),
        list.length > 1 ? h('span.sub', `${list.length} times`) : null, worked ? h('span.sub.num', `${span(worked)} worked`) : null),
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
      g.jobId ? h('div.group-row.foldable', foldButton(g)) : h('div.group-row', g.label),
      groupRows(g, (_, p) => h('div.phase-row', phaseButton(g, p)), phoneRow))));
  }
  function phoneRow(t) {
    const late = due(t) && due(t) < today && isOpen(t);
    const meta = [t.phase != null && view.mode !== 'job' ? `Ph ${t.phase}` : null, t.estMinutes ? span(t.estMinutes) : null, due(t) ? dueText(due(t)) : null, t.priority < 4 ? `P${t.priority}` : null].filter(Boolean).join(' · ');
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
