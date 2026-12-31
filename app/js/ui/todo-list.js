// The To-Do list and idea rows: used beside the calendar, on Tasks, on Today and on Idea lists.
// Drag a row to put it where you like; onto another priority to change it; onto the calendar to give it
// a time. The row's menu does all of that without dragging.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { draggable } from './drag.js';
import { localDate, addDays } from '../lib/time.js';
import { parseQuickAdd, span, clockLabelAmPm } from '../lib/plan.js';
import { priorityOf } from '../lib/todo.js';
import { taskMenu, openTaskSheet } from './plan-editors.js';

const inWords = (due) => dueText(due).replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());
export function dueText(due) {
  const today = localDate();
  if (due === today) return 'Today';
  if (due === addDays(today, 1)) return 'Tomorrow';
  if (due === addDays(today, -1)) return 'Yesterday';
  const d = new Date(`${due}T12:00:00`);
  const diff = (d - new Date(`${today}T12:00:00`)) / 86400000;
  if (diff > 0 && diff < 7) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The round tick box, ringed in the priority's color. */
export function prioTick(t) {
  const p = priorityOf(t);
  return h(`label.tick.prio-tick.p${p}`, { title: `Priority ${p}` },
    h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': `Done: ${t.title}, priority ${p}`, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) }));
}

/**
 * One task without a job. opts:
 *   list: the tasks shown around it, in order, and place: what being dropped among them changes on a
 *     task ({ priority } or { projectId }); without place nothing can be dropped on it
 *   showPriority, showList: say them on the row
 *   end: a control at the end, before the menu
 *   onOpen(t), selected
 *   extra: more places it can be dropped: { targets, onDrop(target, id, event) }
 */
export function todoRow(t, { list = [], place = null, showPriority = false, showList = true, end = null, onOpen = (x) => openTaskSheet({ id: x.id }), selected = false, extra = null, drag = true } = {}) {
  const today = localDate();
  const due = planner.deadline(t);
  const late = due && due < today && !t.done;
  const past = t.done ? null : planner.sittings(t).filter((x) => x.date <= today && !x.done).at(-1);
  const next = t.done ? null : planner.upcoming(t);
  const meta = [
    showPriority ? h('span', `P${priorityOf(t)}`) : null,
    due ? h(`span${late ? '.neg' : ''}`, `${late ? 'Late: due' : 'Due'} ${inWords(due)}`) : null,
    next ? h('span', `On the calendar ${inWords(next.date)} ${next.block.allDay ? '' : clockLabelAmPm(next.a)}`.trim()) : past ? h('span', `Not finished ${inWords(past.date)}`) : null,
    t.estMinutes ? h('span', span(t.estMinutes)) : null,
    showList && t.projectId ? h('span', planner.ownerLabel(t)) : null,
    t.repeat ? h('span', 'Repeats') : null,
    t.checklist?.length ? h('span', `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}`) : null,
  ].filter(Boolean);
  const el = h(`div.todo-row${selected ? '.selected' : ''}${t.done ? '.done' : ''}`, {
    'data-todo': t.id, oncontextmenu: (e) => { e.preventDefault(); taskMenu(t, { x: e.clientX, y: e.clientY }, { list, place }); },
    onclick: (e) => { if (!e.target.closest('input, label, button, a')) onOpen(t); },
  },
    prioTick(t),
    // Not a button, so the row can be dragged by its words.
    h('div.todo-main', { role: 'button', tabindex: '0', onkeydown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onOpen(t); }
      else if (e.key === ' ') { e.preventDefault(); planner.setTaskDone(t.id, !t.done); }
      else if (e.key === 'Delete') { e.preventDefault(); planner.deleteTask(t.id); }
      else if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); planner.setPriority(t.id, Number(e.key)); }
    } }, h('div.todo-title', t.title), meta.length ? h('div.todo-meta', meta) : null),
    end,
    h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${t.title}`, onclick: (e) => taskMenu(t, { from: e.currentTarget }, { list, place }) }, icon('more', { size: 20 })));
  if (place) el.placing = { list, place };
  if (drag && !t.done) {
    draggable(el, {
      data: t.id,
      targets: ['.todo-row', '.todo-group', extra?.targets].filter(Boolean).join(', '),
      canDrop: (target, id, e) => {
        if (extra && target.matches(extra.targets)) return true;
        if (!target.placing || target.dataset.todo === id) return false;
        if (target.dataset.todo) target.classList.toggle('drop-after', isLower(target, e));
        return true;
      },
      onDrop: (target, id, e) => {
        if (extra && target.matches(extra.targets)) { extra.onDrop(target, id, e); return; }
        const { list: l, place: p } = target.placing;
        const i = target.dataset.todo ? l.findIndex((x) => x.id === target.dataset.todo) + (isLower(target, e) ? 1 : 0) : l.length;
        planner.placeTask(id, l, i, p);
      },
    });
  }
  return el;
}
const isLower = (el, e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };

const GROUP = { due: ['Due soon', 'Late, or due in the next 7 days'], 1: ['Priority 1', 'P1'], 2: ['Priority 2', 'P2'], 3: ['Priority 3', 'P3'], 4: ['Priority 4', 'P4'] };

/** To-Do by priority. opts go to todoRow. */
export function todoGroupsEl({ groups, resting, count }, opts = {}) {
  const box = h('div.todo-groups', groups.map((g) => {
    const place = g.id === 'due' ? null : { priority: g.id };
    const el = h(`section.todo-group${g.id === 'due' ? '.due' : `.p${g.id}`}${g.list.length ? '' : '.none'}`, { 'aria-label': GROUP[g.id][0] },
      h('div.todo-head', { title: GROUP[g.id][1] }, g.id === 'due' ? icon('time', { size: 16 }) : h('i.prio-dot', { 'aria-hidden': 'true' }), h('h3', GROUP[g.id][0]), g.list.length ? h('span.num.muted', String(g.list.length)) : null),
      g.list.map((t) => todoRow(t, { ...opts, list: g.list, place, showPriority: g.id === 'due' })));
    if (place) el.placing = { list: g.list, place };
    return el;
  }));
  if (!count) box.prepend(h('p.muted', { style: { margin: '4px 0 12px' } }, 'Nothing on To-Do.'));
  if (resting) box.append(h('p.muted.todo-resting', `${resting} repeating ${resting === 1 ? 'task comes' : 'tasks come'} back nearer the date.`));
  return box;
}

/**
 * A box to type a task into; Enter adds it. `defaults()`: what the task gets when the words don't say,
 * and `where`: that in words. `draft`: an object that keeps what's typed over a redraw.
 */
export function quickAdd({ id, placeholder, label = 'Add a task', defaults = () => ({}), where = 'To-Do', draft, small = false }) {
  const targets = planner.quickAddTargets();
  const input = h('input.qa-input', { 'data-qa': id, value: draft[id] || '', placeholder, 'aria-label': label, autocomplete: 'off' });
  const preview = h('div.qa-preview', { 'aria-live': 'polite' });
  const show = () => {
    draft[id] = input.value;
    clear(preview);
    if (!input.value.trim()) return;
    const r = parseQuickAdd(input.value, targets);
    const chips = [
      r.jobId ? planner.jobName(r.jobId) : r.projectId ? planner.project(r.projectId)?.name : where,
      r.phase != null ? `Ph ${r.phase}` : null, r.estMinutes ? span(r.estMinutes) : null, r.due ? `Due ${dueText(r.due)}` : null, r.priority < 4 ? `P${r.priority}` : null,
    ].filter(Boolean);
    preview.append(...chips.map((c) => h('span.chip.status-chip', c)), h('span.muted', { style: { fontSize: '12.5px' } }, 'Enter to add'));
  };
  const add = () => {
    const { matched, ...r } = parseQuickAdd(input.value, targets);
    if (!r.title.trim()) return;
    const d = defaults();
    input.value = ''; show();
    input.blur(); // the screen only redraws while nothing is being typed in it
    planner.createTask({ ...r, projectId: r.projectId ?? (r.jobId ? null : d.projectId ?? null), due: r.due ?? d.due ?? null, ...(r.jobId ? {} : { todo: d.todo ?? true }) });
    setTimeout(() => document.querySelector(`[data-qa="${id}"]`)?.focus({ preventScroll: true }), 30);
  };
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { input.value = ''; show(); } });
  show();
  return h(`div.qa${small ? '.small' : ''}`, h('label.qa-row', icon('plus', { size: small ? 18 : 20 }), input), preview);
}
