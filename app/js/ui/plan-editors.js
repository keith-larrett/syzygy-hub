// Block and task editors (screens 09 and 17), context menus, and small scheduling sheets.
// On laptop the editors sit in a side panel; on phone and tablet the same form opens as a bottom sheet
// (addendum D: phone editors use the laptop fields in the phone sheet style).
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as gcal from '../data/gcal.js';
import { localDate, entryMinutes, isRunning } from '../lib/time.js';
import {
  blockSpan, taskSlot, hhmm, toHHMM, span, parseDuration, REPEATS, mapsUrl, clockLabelAmPm, nextWorkDay,
} from '../lib/plan.js';
import { openSheet, confirmSheet } from './sheet.js';
import { openMenu, menuFrom } from './menu.js';
import { toast } from './toast.js';
import { openPullSheet } from './stock-sheets.js';
import { openEntrySheet } from './time-sheets.js';
import * as clock from '../data/clock.js';

export const isWide = () => window.matchMedia('(min-width: 1280px)').matches;
const dayLabel = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

// ---------- Shared pieces ----------
/** Job / project / Inbox select. Value "job:ID", "proj:ID" or "". */
export function ownerSelect(x, { inbox = true, onchange } = {}) {
  const cur = x.jobId ? `job:${x.jobId}` : x.projectId ? `proj:${x.projectId}` : '';
  const jobs = planner.openJobs();
  if (x.jobId && !jobs.some((j) => j.id === x.jobId) && store.job(x.jobId)) jobs.unshift(store.job(x.jobId));
  return h('select.input', { onchange },
    inbox ? h('option', { value: '', selected: !cur }, 'Inbox (no job or project)') : h('option', { value: '', selected: !cur }, 'Nothing linked'),
    h('optgroup', { label: 'Jobs' }, jobs.map((j) => h('option', { value: `job:${j.id}`, selected: cur === `job:${j.id}` }, planner.jobName(j.id)))),
    h('optgroup', { label: 'Projects' }, store.settings().projects.map((p) => h('option', { value: `proj:${p.id}`, selected: cur === `proj:${p.id}` }, p.name))));
}
export function readOwner(value) {
  if (value.startsWith('job:')) return { jobId: value.slice(4), projectId: null };
  if (value.startsWith('proj:')) return { jobId: null, projectId: value.slice(5) };
  return { jobId: null, projectId: null };
}
function phaseSelect(jobId, phase) {
  const phases = (store.job(jobId)?.phases || []).filter((p) => p.on !== false || p.n === phase);
  return h('select.input', { disabled: !jobId || !phases.length },
    h('option', { value: '', selected: phase == null }, jobId ? 'No phase' : '—'),
    phases.map((p) => h('option', { value: p.n, selected: p.n === phase }, `${p.n} · ${p.name}`)));
}
const timeInput = (min) => h('input.input.num', { type: 'time', step: 900, value: min == null ? '' : toHHMM(min), style: { textAlign: 'left' } });
const toggleRow = (label, checked, hint) => {
  const input = h('input', { type: 'checkbox', checked });
  return { input, el: h('label', { style: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '44px', justifyContent: 'space-between', borderTop: '1px solid var(--line)' } },
    h('span', label, hint ? h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, hint) : null), h('span.switch', input, h('span'))) };
};
const gStatusChip = (b) => {
  if (!gcal.isConfigured() || b.readOnly) return null;
  const pending = !b.gSyncedAt || (b.updatedAt || '') > b.gSyncedAt;
  return pending ? h('span.chip.status-chip', { title: 'Waiting to reach Google Calendar' }, icon('sync'), 'Saving') : h('span.chip.status-chip', { title: 'In Google Calendar' }, icon('cloudOk'), 'In Google');
};

// ---------- Block editor ----------
/**
 * The block form. `b` is a block, or a draft { date, a, b, ... } for a new one.
 * onDone() after save, delete or close.
 */
export function blockForm(b, { onDone = () => {}, onClose } = {}) {
  const isNew = !b.id;
  const sp = isNew ? { a: b.a, b: b.b } : blockSpan(b);
  const ro = !!b.readOnly;
  const st = { jobId: b.jobId || null, projectId: b.projectId || null };
  const title = h('input.input', { value: b.title || '', placeholder: 'What is this block for?', 'aria-label': 'Title', disabled: ro });
  const date = h('input.input.num', { type: 'date', value: b.date, style: { textAlign: 'left' }, disabled: ro });
  const start = timeInput(sp.a); const end = timeInput(sp.b >= 1440 ? 1439 : sp.b);
  if (ro) { start.disabled = true; end.disabled = true; }
  const cat = h('select.input', { disabled: ro }, store.settings().categories.map((c) => h('option', { value: c.id, selected: c.id === (b.cat || 'job') }, c.label)));
  const catDot = h(`span.cat-dot.cat-${b.cat || 'job'}`);
  cat.addEventListener('change', () => { catDot.className = `cat-dot cat-${cat.value}`; });
  let phaseEl = phaseSelect(st.jobId, b.phase ?? null);
  const phaseWrap = h('label.field', 'Phase', phaseEl);
  const owner = ownerSelect(st, { inbox: false, onchange: (e) => {
    Object.assign(st, readOwner(e.target.value));
    const np = phaseSelect(st.jobId, null); phaseWrap.replaceChild(np, phaseEl); phaseEl = np;
    cat.value = planner.catFor(st); cat.dispatchEvent(new Event('change'));
    if (st.jobId && !address.value) address.value = planner.jobAddress(st.jobId);
  } });
  owner.disabled = ro;
  const address = h('input.input', { value: b.address || '', placeholder: 'Address (opens Google Maps)', disabled: ro });
  const notes = h('textarea.input', { rows: 3, disabled: ro }, b.notes || '');
  const fixed = toggleRow('Fixed appointment', !!b.fixed, 'Push later never moves it (client visits)');
  const auto = toggleRow('Start clock when block starts', !!b.startClock, 'While the hub is open on any device');
  if (ro) { fixed.input.disabled = true; auto.input.disabled = true; }
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });

  const tasks = isNew ? [] : store.tasksInBlock(b.id);
  const est = tasks.reduce((s, t) => s + (t.estMinutes || 0), 0);
  const taskList = isNew ? null : h('div', { style: { display: 'grid', gap: '2px' } },
    h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '4px' } }, `Tasks in this block${tasks.length ? ` · ${span(est)} of ${span(sp.b - sp.a)}` : ''}`),
    tasks.map((t) => h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center', minHeight: '36px', fontSize: '14px' } },
      h('input', { type: 'checkbox', checked: !!t.done, style: { width: '18px', height: '18px', accentColor: 'var(--brass)' }, onchange: (e) => planner.setTaskDone(t.id, e.target.checked) }),
      h('span', { style: { flex: 1, textDecoration: t.done ? 'line-through' : 'none' } }, t.title),
      taskSlot(t, sp) ? h('span.muted.num', { style: { fontSize: '12.5px' } }, `${toHHMM(taskSlot(t, sp).a)}–${toHHMM(taskSlot(t, sp).b)}`) : null,
      h('button.icon-btn', { type: 'button', 'aria-label': `Take "${t.title}" out of the block`, title: 'Take out of block', onclick: () => planner.unscheduleTask(t.id) }, icon('close', { size: 16 })))),
    h('button.linkish', { type: 'button', onclick: () => openTaskSheet({ draft: { jobId: b.jobId || null, projectId: b.projectId || null, phase: b.phase ?? null, due: b.date, blockId: b.id } }) }, '+ Add a task to this block'));

  function save() {
    const a = hhmm(start.value); const e = hhmm(end.value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { err.textContent = 'Pick a day'; return false; }
    if (a == null || e == null || e <= a) { err.textContent = 'The end must be after the start'; return false; }
    const phase = phaseEl.value === '' ? null : Number(phaseEl.value);
    const fields = { title: title.value.trim(), cat: cat.value, jobId: st.jobId, projectId: st.projectId, phase: st.jobId ? phase : null, address: address.value.trim(), notes: notes.value.trim(), fixed: fixed.input.checked, startClock: auto.input.checked };
    if (isNew) {
      const id = planner.createBlock({ ...fields, date: date.value, a, b: e });
      if (b.taskId) planner.addTaskToBlock(b.taskId, id);
    } else {
      const same = date.value === b.date && a === sp.a && e === sp.b;
      const patch = { ...fields };
      if (!same) { const t = planner.blockData({ date: date.value, a, b: e }); Object.assign(patch, { date: date.value, start: t.start, end: t.end }); }
      planner.updateBlock(b.id, patch, `Saved ${fields.title || 'block'}`);
    }
    return true;
  }

  const r = store.running();
  const target = planner.clockTargetFor({ ...b, ...st, cat: cat.value });
  const clockOn = r && (target.jobId ? r.jobId === target.jobId : r.overhead === target.overhead);
  const head = h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
    h('p.eyebrow', { style: { flex: 1 } }, ro ? 'Read-only event' : isNew ? 'New block' : 'Block'),
    isNew ? null : gStatusChip(b),
    onClose ? h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: onClose }, icon('close')) : null);
  const ttl = h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, catDot, title);

  return h('div.block-form', { style: { display: 'grid', gap: '14px' } },
    head,
    ro ? h('p.muted', { style: { margin: 0 } }, b.gCal && b.gCal !== store.settings().google?.calendarId ? 'From a calendar you show alongside yours. It can\'t be changed here. If it\'s yours (an old Todoist calendar), right-click it and choose "Move into my calendar".' : 'Google won\'t let the hub change this event (an invitation, or "Events made in Google" is switched off in Settings).') : null,
    ttl,
    !isNew && !ro && b.jobId ? h('button.btn.primary.lg.clock-go', { type: 'button', disabled: clockOn, onclick: () => { planner.startClockFor(b.id); onDone(); } }, icon('play', { size: 20 }), clockOn ? 'Clock is running on this' : 'Start clock') : null,
    h('label.field', 'Day', date),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Start', start), h('label.field', 'End', end)),
    h('label.field', 'Category', cat),
    h('label.field', 'Linked job or project', owner),
    phaseWrap,
    h('label.field', 'Address', address, b.address ? h('a', { href: mapsUrl(b.address), target: '_blank', rel: 'noopener', style: { display: 'inline-flex', gap: '6px', alignItems: 'center', fontSize: '13.5px', marginTop: '4px' } }, icon('pin', { size: 16 }), 'Directions in Google Maps') : null),
    taskList,
    h('label.field', 'Notes', notes),
    h('div', fixed.el, auto.el),
    err,
    ro ? null : h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button.btn.primary', { type: 'button', style: { flex: 1 }, onclick: () => { if (save()) onDone(); } }, isNew ? 'Add block' : 'Save'),
      isNew ? null : h('button.btn', { type: 'button', title: 'Duplicate (D)', 'aria-label': 'Duplicate', onclick: () => { planner.duplicateBlock(b.id); onDone(); } }, icon('duplicate', { size: 18 })),
      isNew ? null : h('button.btn', { type: 'button', title: 'Copy to tomorrow morning (T)', onclick: () => { planner.copyBlockToTomorrow(b.id); onDone(); } }, icon('undo', { size: 18 }), 'Tomorrow'),
      isNew ? null : h('button.btn.danger', { type: 'button', title: 'Delete', 'aria-label': 'Delete', onclick: () => { planner.deleteBlock(b.id); onDone(); } }, icon('trash', { size: 18 }))));
}

export function openBlockSheet(b) {
  let close = () => {};
  const form = blockForm(b, { onDone: () => close() });
  const s = openSheet({ title: b.id ? (b.title || 'Block') : 'New block', body: form });
  close = s.close;
  return s;
}

// ---------- Block menu (right-click and long-press share it, spec 7) ----------
export function blockMenu(b, at) {
  const items = b.readOnly ? [
    b.address ? { label: 'Directions', icon: 'pin', onClick: () => window.open(mapsUrl(b.address), '_blank', 'noopener') } : null,
    { label: 'Details', icon: 'edit', onClick: () => openBlockSheet(b) },
    { label: 'Duplicate as my block', icon: 'duplicate', onClick: () => planner.duplicateBlock(b.id, { a: blockSpan(b).a }) },
    canMoveIn(b) ? { label: isRepeating(b) ? 'Move all repeats into my calendar' : 'Move into my calendar', icon: 'calendar', onClick: () => moveIn(b) } : null,
  ] : [
    { label: 'Duplicate', icon: 'duplicate', onClick: () => planner.duplicateBlock(b.id) },
    { label: 'Copy to tomorrow morning', icon: 'undo', onClick: () => planner.copyBlockToTomorrow(b.id) },
    { label: 'Move to…', icon: 'calendar', onClick: () => openMoveSheet(b) },
    { label: 'Start clock', icon: 'play', onClick: () => planner.startClockFor(b.id) },
    { label: b.done ? 'Mark not done' : 'Mark done', icon: 'check', onClick: () => planner.setBlockDone(b.id, !b.done) },
    b.jobId ? { label: 'Open job', icon: 'jobs', onClick: () => { location.hash = `#/jobs/${b.jobId}`; } } : null,
    b.address ? { label: 'Directions', icon: 'pin', onClick: () => window.open(mapsUrl(b.address), '_blank', 'noopener') } : null,
    b.seriesId && planner.seriesFinishes(b.seriesId).length ? { label: 'Pull the finishes to the job', icon: 'box', onClick: () => pullSeriesFinishes(b) } : null,
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => planner.deleteBlock(b.id) },
  ];
  return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
}

// A read-only event from a calendar Keith shows (an old Todoist calendar): move it into his own.
const canMoveIn = (b) => !!(b.gCal && b.gId && gcal.isConfigured() && b.gCal !== store.settings().google?.calendarId);
const isRepeating = (b) => !!(b.gSeries || (b.gId || '').includes('_'));
async function moveIn(b) {
  const rep = isRepeating(b);
  const ok = await confirmSheet({
    title: rep ? `Move every "${b.title}" into your calendar?` : `Move "${b.title}" into your calendar?`,
    message: (rep ? 'This moves the repeating event and all its repeats' : 'This moves the event')
      + ' out of the calendar it is in now and into your hub calendar, in Google too. Then you can drag, resize and edit it here like any block; to change every repeat at once, edit it in Google Calendar. Only for your own events, not Gwen\'s.',
    confirmLabel: 'Move it', danger: false,
  });
  if (!ok) return;
  try {
    const { series } = await gcal.moveToMyCalendar(b);
    toast(series ? `Moved "${b.title}" and its repeats into your calendar` : `Moved "${b.title}" into your calendar`);
  } catch (e) { toast(e.message || 'Could not move it'); }
}

function pullSeriesFinishes(b) {
  const f = planner.seriesFinishes(b.seriesId)[0];
  if (f) openPullSheet({ jobId: b.jobId, itemId: f.itemId, qty: f.qty });
}

/** Move a block to another day and time (the non-drag way). */
export function openMoveSheet(b) {
  const sp = blockSpan(b);
  const date = h('input.input.num', { type: 'date', value: b.date, style: { textAlign: 'left' } });
  const start = timeInput(sp.a);
  const push = toggleRow('Push later items', false, 'Later blocks that day move by the same amount');
  const { close } = openSheet({
    title: `Move ${b.title || 'block'}`,
    body: h('div', { style: { display: 'grid', gap: '14px' } }, h('div.grid.cols-2', h('label.field', 'Day', date), h('label.field', 'Start', start)), push.el),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        const a = hhmm(start.value);
        if (a == null || !date.value) return;
        planner.moveBlock(b.id, date.value, a, a + (sp.b - sp.a), { push: push.input.checked });
        close();
      } }, 'Move'),
    ],
  });
}

// ---------- Task editor ----------
/** Task form. Fields save as you change them (each change can be undone). */
export function taskForm(t, { onClose } = {}) {
  const id = t.id;
  const set = (patch, label) => planner.updateTask(id, patch, label);
  const done = h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': 'Done', style: { width: '24px', height: '24px', accentColor: 'var(--brass)', flex: 'none', marginTop: '6px' }, onchange: (e) => planner.setTaskDone(id, e.target.checked) });
  const title = h('textarea.input.task-title', { rows: 2, 'aria-label': 'Task' }, t.title);
  title.addEventListener('change', () => { const v = title.value.trim(); if (v && v !== t.title) set({ title: v }, `Renamed to "${v}"`); });
  const owner = ownerSelect(t, { onchange: (e) => set({ ...readOwner(e.target.value), phase: null }, 'Task moved') });
  const phase = phaseSelect(t.jobId, t.phase ?? null);
  phase.addEventListener('change', () => set({ phase: phase.value === '' ? null : Number(phase.value) }, 'Phase changed'));
  const est = h('input.input.num', { value: t.estMinutes ? span(t.estMinutes) : '', placeholder: '45m', style: { textAlign: 'left' } });
  est.addEventListener('change', () => {
    const raw = est.value.replace(/\s+/g, '');
    const m = raw === '' ? null : parseDuration(raw) ?? (/^\d+$/.test(raw) ? Number(raw) : NaN);
    if (Number.isNaN(m)) { est.setAttribute('aria-invalid', 'true'); return; }
    est.removeAttribute('aria-invalid');
    set({ estMinutes: m }, 'Estimate changed');
  });
  const due = h('input.input.num', { type: 'date', value: t.due || '', style: { textAlign: 'left' } });
  due.addEventListener('change', () => set({ due: due.value || null }, due.value ? `Due ${dayLabel(due.value)}` : 'Due date removed'));
  const repeat = h('select.input', REPEATS.map((r) => h('option', { value: r.id, selected: (t.repeat || '') === r.id }, r.label)));
  repeat.addEventListener('change', () => set({ repeat: repeat.value }, 'Repeat changed'));
  const prio = h('select.input', [1, 2, 3, 4].map((p) => h('option', { value: p, selected: (t.priority || 4) === p }, `P${p}${p === 1 ? ' · urgent' : p === 4 ? ' · normal' : ''}`)));
  prio.addEventListener('change', () => set({ priority: Number(prio.value) }, 'Priority changed'));
  const notes = h('textarea.input', { rows: 3 }, t.notes || '');
  notes.addEventListener('change', () => set({ notes: notes.value.trim() }, 'Notes changed'));

  const list = t.checklist || [];
  const newItem = h('input.input', { placeholder: 'Add a checklist item', 'aria-label': 'Add a checklist item' });
  newItem.addEventListener('keydown', (e) => { if (e.key === 'Enter' && newItem.value.trim()) { set({ checklist: [...list, { text: newItem.value.trim(), done: false }] }, 'Checklist item added'); newItem.value = ''; } });
  const checklist = h('div', { style: { display: 'grid', gap: '2px' } },
    h('div', { style: { fontSize: '13px', fontWeight: 500 } }, `Checklist${list.length ? ` · ${list.filter((c) => c.done).length} of ${list.length}` : ''}`),
    list.map((c, i) => h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', minHeight: '36px' } },
      h('input', { type: 'checkbox', checked: !!c.done, 'aria-label': c.text, style: { width: '18px', height: '18px', accentColor: 'var(--brass)' }, onchange: (e) => set({ checklist: list.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)) }, e.target.checked ? `Ticked "${c.text}"` : `Unticked "${c.text}"`) }),
      h('span', { style: { flex: 1, textDecoration: c.done ? 'line-through' : 'none', color: c.done ? 'var(--muted)' : 'inherit' } }, c.text),
      h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${c.text}`, onclick: () => set({ checklist: list.filter((_, j) => j !== i) }, 'Checklist item removed') }, icon('close', { size: 16 })))),
    newItem);

  const blk = t.blockId && store.block(t.blockId);
  const list1 = planner.sittings(t);
  const worked = planner.workedMinutes(t);
  const sched = h('div', { style: { display: 'grid', gap: '8px' } },
    list1.map((x) => h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
      h('a.chip.sched-chip', { href: `#/calendar?d=${x.date}&b=${x.block.id}` }, icon('calendar'), `${dayLabel(x.date)} ${clockLabelAmPm(x.a)}`),
      h('button.linkish', { type: 'button', onclick: () => planner.removeSitting(t, x) }, x.own ? 'Remove' : 'Unschedule'),
      x.block.id === blk?.id && !blk.allDay && !x.own ? slotFields(t, blk) : null)),
    worked ? h('div', { style: { fontSize: '13.5px' } }, h('strong.num', span(worked)), ' worked') : null,
    h(`button.btn${list1.length ? '' : '.primary'}`, { type: 'button', onclick: () => openScheduleSheet(t) }, icon('calendar', { size: 18 }), list1.length ? 'Schedule and time worked' : 'Schedule'));

  const carried = t.carriedTo ? h('span.chip.st-warn', icon('undo'), `Carried over to ${dayLabel(t.carriedTo)}`)
    : t.due && t.due < localDate() && !t.done ? h('span.chip.st-warn', icon('warn'), 'Unfinished') : null;
  return h('div.task-form', { style: { display: 'grid', gap: '14px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('p.eyebrow', { style: { flex: 1 } }, 'Task'), carried,
      onClose ? h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: onClose }, icon('close')) : null),
    h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start' } }, done, title),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Job or project', owner), h('label.field', 'Phase', phase)),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Estimate', est), h('label.field', 'Due', due)),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Repeat', repeat), h('label.field', 'Priority', prio)),
    h('label.field', 'Notes', notes),
    checklist,
    sched,
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button.btn', { type: 'button', title: 'Copy to tomorrow morning (T)', onclick: () => planner.copyTaskToTomorrow(id) }, icon('undo', { size: 18 }), 'Tomorrow'),
      h('button.btn', { type: 'button', title: 'Duplicate (D)', 'aria-label': 'Duplicate', onclick: () => planner.duplicateTask(id) }, icon('duplicate', { size: 18 })),
      t.jobId ? h('button.btn', { type: 'button', title: 'Start the clock on this job and phase', onclick: () => clock.start({ jobId: t.jobId, phase: t.phase ?? null, taskId: t.id, note: t.title }) }, icon('play', { size: 18 }), 'Clock') : null,
      h('button.btn.danger', { type: 'button', 'aria-label': 'Delete', title: 'Delete', style: { marginLeft: 'auto' }, onclick: () => { planner.deleteTask(id); onClose?.(); } }, icon('trash', { size: 18 }))));
}

export function openTaskSheet({ id, draft } = {}) {
  if (id) {
    let close = () => {};
    const s = openSheet({ title: 'Task', body: h('div', { 'data-task-sheet': id }, taskForm(store.task(id), { onClose: () => close() })) });
    close = s.close;
    return s;
  }
  // New task: a short form, then the full editor is available from the list.
  const d = { jobId: null, projectId: null, phase: null, ...draft };
  const title = h('input.input', { placeholder: 'Task', 'aria-label': 'Task' });
  const owner = ownerSelect(d);
  const est = h('input.input.num', { placeholder: '45m', style: { textAlign: 'left' } });
  const due = h('input.input.num', { type: 'date', value: d.due || '', style: { textAlign: 'left' } });
  const add = () => {
    if (!title.value.trim()) { title.focus(); return; }
    const o = readOwner(owner.value);
    const m = parseDuration(est.value.replace(/\s+/g, '')) ?? (/^\d+$/.test(est.value.trim()) ? Number(est.value.trim()) : null);
    planner.createTask({ title: title.value.trim(), ...o, phase: o.jobId === d.jobId ? d.phase : null, estMinutes: m, due: due.value || null, blockId: d.blockId || null });
    close();
  };
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  const { close } = openSheet({
    title: 'New task',
    body: h('div', { style: { display: 'grid', gap: '14px' } }, title, h('label.field', 'Job or project', owner), h('div.grid.cols-2', h('label.field', 'Estimate', est), h('label.field', 'Due', due))),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: add }, 'Add task')],
  });
  setTimeout(() => title.focus(), 50);
}

/**
 * A task's time: the sittings planned for it on the calendar, and what was worked. Add as many of
 * either as it takes. `t` may be a draft without an id: { title, jobId, phase }, a task that's only
 * listed on its job so far. It becomes a real one with the first thing added here.
 */
export function openScheduleSheet(t) {
  let task = t;
  const now = () => { task = (task.id && store.task(task.id)) || task; return task; };
  const date = h('input.input.num', { type: 'date', value: t.due && t.due >= localDate() ? t.due : localDate(), style: { textAlign: 'left' } });
  const start = timeInput(planner.dayStartMin());
  const length = h('input.input.num', { value: span(planner.nextLength(t)), style: { textAlign: 'left' }, 'aria-label': 'How long' });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const planned = h('div', { style: { display: 'grid', gap: '2px' } });
  const into = h('div', { style: { display: 'grid', gap: '6px' } });
  const worked = h('div', { style: { display: 'grid', gap: '2px' } });
  const line = (kids) => h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px', borderTop: '1px solid var(--line)', fontSize: '14.5px' } }, kids);
  const heading = (text, total) => h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '10px', minHeight: '28px' } }, h('strong', { style: { flex: 1 } }, text), total ? h('strong.num', span(total)) : null);

  function draw() {
    now();
    const list = planner.sittings(task);
    clear(planned).append(heading('On the calendar', list.reduce((n, x) => n + x.minutes, 0)),
      ...(list.length ? list.map((x) => line([
        h('a.num', { href: `#/calendar?d=${x.date}&b=${x.block.id}`, style: { flex: 1 }, onclick: () => close() }, x.block.allDay ? dayLabel(x.date) : `${dayLabel(x.date)}, ${clockLabelAmPm(x.a)} to ${clockLabelAmPm(x.b)}`),
        h('span.num.muted', x.minutes ? span(x.minutes) : ''),
        h('button.icon-btn', { type: 'button', 'aria-label': `Take ${dayLabel(x.date)} off the calendar`, title: 'Take off the calendar', onclick: () => planner.removeSitting(now(), x) }, icon('close', { size: 16 }))]))
        : [h('p.muted', { style: { margin: 0 } }, 'Not scheduled yet.')]));
    const entries = task.id ? planner.workedEntries(task) : [];
    clear(worked).append(heading('Time worked', entries.reduce((n, e) => n + entryMinutes(e), 0)),
      ...(entries.length ? entries.map((e) => line([
        h('span.num', { style: { flex: 1 } }, dayLabel(e.date)),
        isRunning(e) ? h('span.chip.st-warn', icon('time'), 'Clock running') : h('span.num', span(entryMinutes(e))),
        h('button.icon-btn', { type: 'button', 'aria-label': `Edit time on ${dayLabel(e.date)}`, title: 'Edit', onclick: () => openEntrySheet({ id: e.id }) }, icon('edit', { size: 16 }))]))
        : [h('p.muted', { style: { margin: 0 } }, 'Nothing yet. Start the clock on this task, or add time you\'ve already worked.')]),
      h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '6px' } },
        h('button.btn', { type: 'button', onclick: () => { const id = real(); close(); clock.start({ jobId: task.jobId, phase: task.phase ?? null, taskId: id, note: task.title }); }, disabled: !task.jobId || (!!task.id && store.running()?.taskId === task.id) }, icon('play', { size: 18 }), 'Start clock'),
        h('button.btn', { type: 'button', disabled: !task.jobId, onclick: () => openEntrySheet({ jobId: task.jobId, phase: task.phase ?? null, taskId: real() }) }, icon('plus', { size: 18 }), 'Add time worked')));
    clear(into);
    const options = task.id && !list.length ? store.blocksOn(date.value).filter((b) => !b.readOnly && !b.allDay) : [];
    if (options.length) {
      into.append(h('div', { style: { fontSize: '13px', fontWeight: 500 } }, 'Or put it in a block that day'),
        ...options.map((b) => h('button.pick', { type: 'button', onclick: () => planner.addTaskToBlock(task.id, b.id) },
          h(`span.cat-dot.cat-${b.cat || 'job'}`), h('span', h('span.pick-title', b.title || 'Block'), h('span.pick-sub', `${clockLabelAmPm(blockSpan(b).a)} · ${span(blockSpan(b).b - blockSpan(b).a)}`)))));
    }
  }
  /** The task's id, making it a real task first if it was only listed on the job. */
  function real() {
    if (!task.id) task = { ...task, id: planner.makeListedTask(task) };
    return task.id;
  }
  function add() {
    const a = hhmm(start.value);
    const raw = length.value.replace(/\s+/g, '');
    const m = parseDuration(raw) ?? (/^\d*\.?\d+$/.test(raw) ? Math.round(Number(raw) * 60) : null);
    if (!date.value || a == null) { err.textContent = 'Give a day and a start time.'; return; }
    if (!m || m < 5 || a + m > 1440) { err.textContent = 'Give a length that fits the day, like 2h or 2h30m.'; return; }
    err.textContent = '';
    task = { ...task, id: planner.addSitting(now(), date.value, a, m) };
    start.value = toHHMM(Math.min(a + m, 1425));
  }
  date.addEventListener('change', draw);
  const { close } = openSheet({
    title: t.title,
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      planned,
      h('div', { style: { display: 'grid', gap: '10px' } },
        h('div.time-add', h('label.field', 'Day', date), h('label.field', 'Start', start), h('label.field', 'How long', length)),
        err,
        h('button.btn.primary', { type: 'button', style: { justifySelf: 'start' }, onclick: add }, icon('calendar', { size: 18 }), 'Add to calendar'),
        into),
      worked),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Done')],
    onClose: () => off(),
  });
  const off = store.onChange(draw);
  draw();
}

// Start and end of a task inside its block (Keith splits a morning block into timed tasks).
function slotFields(t, blk) {
  const sp = blockSpan(blk);
  const cur = taskSlot(t, sp);
  const a = h('input.input.num', { type: 'time', step: 300, value: cur ? toHHMM(cur.a) : '', 'aria-label': 'Starts' });
  const b = h('input.input.num', { type: 'time', step: 300, value: cur ? toHHMM(cur.b) : '', 'aria-label': 'Ends' });
  const msg = h('span.muted', { style: { fontSize: '12.5px' } });
  const apply = () => {
    const x = hhmm(a.value); const y = hhmm(b.value);
    if (x == null && y == null) { if (cur) planner.clearTaskSlot(t.id); return; }
    if (x == null || y == null || y <= x) { msg.textContent = 'End must be after start.'; return; }
    if (x < sp.a || y > sp.b) { msg.textContent = `Keep it inside the block (${toHHMM(sp.a)}–${toHHMM(sp.b)}).`; return; }
    msg.textContent = '';
    planner.setTaskSlot(t.id, x, y);
  };
  a.addEventListener('change', apply); b.addEventListener('change', apply);
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', width: '100%' } },
    h('span', { style: { fontSize: '13px' } }, 'Time in block'), a, h('span', '–'), b, msg);
}

export function taskMenu(t, at) {
  const items = [
    { label: 'Edit', icon: 'edit', onClick: () => openTaskSheet({ id: t.id }) },
    { label: t.done ? 'Mark not done' : 'Mark done', icon: 'check', onClick: () => planner.setTaskDone(t.id, !t.done) },
    { label: 'Duplicate', icon: 'duplicate', onClick: () => planner.duplicateTask(t.id) },
    { label: 'Copy to tomorrow morning', icon: 'undo', onClick: () => planner.copyTaskToTomorrow(t.id) },
    { label: 'Schedule and time worked…', icon: 'calendar', onClick: () => openScheduleSheet(t) },
    t.jobId ? { label: 'Open job', icon: 'jobs', onClick: () => { location.hash = `#/jobs/${t.jobId}`; } } : null,
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => planner.deleteTask(t.id) },
  ];
  return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
}

// ---------- Finishing schedule ----------
export function openFinishingSheet(jobId) {
  const tpls = store.settings().finishingTemplates || [];
  if (!tpls.length) { toast('Add a finishing template in Settings first'); return; }
  const tpl = h('select.input', tpls.map((t) => h('option', { value: t.id }, t.name)));
  const date = h('input.input.num', { type: 'date', value: nextWorkDay(localDate(), store.settings().workDays), style: { textAlign: 'left' } });
  const start = timeInput(planner.dayStartMin());
  const preview = h('div.muted', { style: { fontSize: '13px' } });
  const draw = () => {
    const t = tpls.find((x) => x.id === tpl.value);
    preview.textContent = t ? t.steps.map((s) => `${s.name} ${span(s.minutes)}${s.waitMinutes ? `, cure ${span(s.waitMinutes)}` : ''}`).join(' → ') : '';
  };
  tpl.addEventListener('change', draw); draw();
  const { close } = openSheet({
    title: 'Add finishing schedule',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('label.field', 'Template', tpl), preview,
      h('div.grid.cols-2', h('label.field', 'First day', date), h('label.field', 'Start', start)),
      h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'Each step lands on the calendar as a linked block with the cure time left free. Shift-drag a step to move the rest with it.')),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        const a = hhmm(start.value);
        if (a == null || !date.value) return;
        planner.addFinishingSchedule(jobId, tpl.value, date.value, a);
        close();
        location.hash = `#/calendar?d=${date.value}`;
      } }, 'Add to calendar'),
    ],
  });
}

export { confirmSheet };
