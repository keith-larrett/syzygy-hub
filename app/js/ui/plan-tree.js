// Phases and tasks as folders and subfolders, edited in place on the job form.
// Nothing here is saved: it edits the form's draft (lib/phases.js toDraft), and Save job writes it.
//
// Type to rename. Enter adds a task below, Backspace on an empty task deletes it, Alt+Up/Down moves
// a phase or task. The grip drags (touch: hold it, then drag), also from one phase to another.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';
import { movePhase, moveItem } from '../lib/phases.js';
import { draggable } from './drag.js';
import { confirmSheet } from './sheet.js';
import { toast } from './toast.js';

/**
 * planTree({ phases, newNumber, clockedHours, starter }) -> { el, badPhase }
 *   phases: () => the draft phases array (read again on every draw)
 *   newNumber: () => number for a new phase
 *   clockedHours: (n) => text like "12 h" when time is recorded on the phase, else ''
 *   starter: () => draft phases to offer when the job has none
 *   badPhase(): the first phase with no name (marked and focused), or null
 */
export function planTree({ phases, newNumber, clockedHours, starter, onChange }) {
  const el = h('div.plan-tree');
  const closed = new Set();
  let badge = null;

  const shown = () => phases().filter((p) => p.on !== false);
  const changed = () => { onChange?.(); draw(); };
  const focusOn = (obj, end = true) => {
    const input = [...el.querySelectorAll('input')].find((i) => i.planRef === obj);
    input?.focus();
    if (input && end) input.setSelectionRange(input.value.length, input.value.length);
  };

  function addTask(p, at = p.items.length) {
    const item = { title: '', from: null };
    p.items.splice(at, 0, item);
    closed.delete(p);
    changed();
    focusOn(item);
  }

  function addPhase() {
    const p = { n: newNumber(), name: '', on: true, optional: false, billable: true, estMinutes: 0, items: [] };
    phases().push(p);
    changed();
    focusOn(p);
  }

  /** Take something out of a list, with an Undo that puts it back where it was. */
  function removeFrom(list, obj, label) {
    const at = list.indexOf(obj);
    if (at < 0) return;
    list.splice(at, 1);
    changed();
    if (label) {
      toast(label, { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => {
        if (list.includes(obj)) return;
        list.splice(Math.min(at, list.length), 0, obj);
        changed();
        toast('Put back');
      } }, 'Undo') });
    }
  }

  function removeTask(p, item) {
    removeFrom(p.items, item, item.title.trim() ? `Deleted "${item.title.trim()}"` : '');
  }

  async function removePhase(p) {
    const time = clockedHours(p.n);
    if (time && !(await confirmSheet({ title: `Delete ${p.name || 'this phase'}?`, message: `${time} clocked on it stays on the job, but will show under "No phase".` }))) return;
    removeFrom(phases(), p, p.name.trim() || p.items.length ? `Deleted ${p.name.trim() || 'phase'}${p.items.length ? ` and ${plural(p.items.length, 'task')}` : ''}` : '');
  }

  function stepPhase(p, dir) {
    const vis = shown();
    const other = vis[vis.indexOf(p) + dir];
    if (!other) return;
    movePhase(phases(), phases().indexOf(p), phases().indexOf(other));
    changed();
    focusOn(p);
  }

  function stepTask(p, item, dir) {
    const i = p.items.indexOf(item) + dir;
    if (i >= 0 && i < p.items.length) moveItem(p, item, p, i);
    else {
      const vis = shown();
      const next = vis[vis.indexOf(p) + dir];
      if (!next) return;
      moveItem(p, item, next, dir > 0 ? 0 : null);
      closed.delete(next);
    }
    changed();
    focusOn(item);
  }

  function keys(e, { move, enter, empty }) {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(e.key === 'ArrowUp' ? -1 : 1); }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); enter(); }
    else if (e.key === 'Backspace' && !e.target.value && empty) { e.preventDefault(); empty(); }
  }

  const grip = () => h('span.pt-grip', { title: 'Drag to move (or Alt+Up / Alt+Down)', 'aria-hidden': 'true' }, icon('grip', { size: 18 }));

  function taskRow(p, item) {
    const input = h('input.pt-input', { value: item.title, placeholder: 'Task', 'aria-label': `Task in ${p.name || 'new phase'}`,
      oninput: (e) => { item.title = e.target.value; onChange?.(); },
      onkeydown: (e) => keys(e, {
        move: (d) => stepTask(p, item, d),
        enter: () => addTask(p, p.items.indexOf(item) + 1),
        empty: () => {
          const before = p.items[p.items.indexOf(item) - 1] || p;
          removeTask(p, item);
          focusOn(before);
        },
      }) });
    input.planRef = item;
    const row = h('div.pt-task', grip(), h('span.pt-dash', { 'aria-hidden': 'true' }, '–'), input,
      h('button.icon-btn.pt-del', { type: 'button', 'aria-label': `Delete task ${item.title}`, title: 'Delete task', onclick: () => removeTask(p, item) }, icon('trash', { size: 18 })));
    row.planDrop = { p, item };
    draggable(row, { data: item, targets: '.plan-tree .pt-task, .plan-tree .pt-head', canDrop: (t) => t !== row, onDrop: (t) => {
      const to = t.planDrop;
      if (to.item) moveItem(p, item, to.p, to.p.items.indexOf(to.item));
      else { moveItem(p, item, to.p, 0); closed.delete(to.p); }
      changed();
    } });
    return row;
  }

  function phaseSection(p) {
    const isClosed = closed.has(p);
    const input = h('input.pt-input', { value: p.name, placeholder: 'Phase name', 'aria-label': 'Phase name', 'aria-invalid': badge === p && !p.name.trim() ? 'true' : null,
      oninput: (e) => { p.name = e.target.value; if (p.name.trim()) e.target.removeAttribute('aria-invalid'); onChange?.(); },
      onkeydown: (e) => keys(e, { move: (d) => stepPhase(p, d), enter: () => addTask(p, 0) }) });
    input.planRef = p;
    const head = h('div.pt-head', grip(),
      h('button.icon-btn.pt-fold', { type: 'button', 'aria-expanded': String(!isClosed), 'aria-label': `${isClosed ? 'Show' : 'Hide'} tasks in ${p.name || 'phase'}`,
        onclick: () => { if (isClosed) closed.delete(p); else closed.add(p); draw(); } }, icon(isClosed ? 'chevronRight' : 'chevronDown', { size: 20 })),
      input,
      p.billable === false ? h('span.pt-note', 'not billed') : null,
      isClosed ? h('span.pt-note', plural(p.items.length, 'task')) : null,
      h('button.icon-btn.pt-del', { type: 'button', 'aria-label': `Delete phase ${p.name}`, title: 'Delete phase', onclick: () => removePhase(p) }, icon('trash', { size: 18 })));
    head.planDrop = { p };
    draggable(head, { data: p, targets: '.plan-tree .pt-head', canDrop: (t) => t !== head, onDrop: (t) => {
      movePhase(phases(), phases().indexOf(p), phases().indexOf(t.planDrop.p));
      changed();
    } });
    return h('div.pt-phase', head, isClosed ? null : h('div.pt-tasks',
      p.items.map((i) => taskRow(p, i)),
      h('button.btn.ghost.small.pt-add', { type: 'button', onclick: () => addTask(p) }, icon('plus', { size: 16 }), 'Add task')));
  }

  function draw() {
    const vis = shown();
    const off = phases().filter((p) => p.on === false);
    const allClosed = vis.length > 0 && vis.every((p) => closed.has(p));
    clear(el).append(
      h('div.pt-top',
        h('h2.section-title', 'Phases and tasks'),
        vis.length ? h('button.btn.ghost.small', { type: 'button', onclick: () => { if (allClosed) closed.clear(); else vis.forEach((p) => closed.add(p)); draw(); } }, allClosed ? 'Expand all' : 'Collapse all') : ''),
      ...(vis.length ? vis.map(phaseSection) : [h('p.muted', { style: { margin: '4px 0 12px' } }, 'No phases yet.')]),
      h('div.pt-foot',
        h('button.btn', { type: 'button', onclick: addPhase }, icon('plus', { size: 18 }), 'Add phase'),
        phases().length ? null : h('button.btn', { type: 'button', onclick: () => { phases().push(...starter()); changed(); } }, 'Add the starter phases')));
    // Phases switched off before the switches went away stay out of the list, but aren't lost.
    if (off.length) {
      el.append(h('div.pt-off', h('span.muted', 'Switched off earlier. Click to use on this job:'),
        off.map((p) => h('button.btn.small', { type: 'button', onclick: () => { p.on = true; changed(); } }, icon('plus', { size: 16 }), p.name))));
    }
  }

  draw();
  return {
    el,
    draw,
    badPhase() {
      badge = shown().find((p) => !p.name.trim()) || null;
      if (badge) { draw(); focusOn(badge); }
      return badge;
    },
  };
}
