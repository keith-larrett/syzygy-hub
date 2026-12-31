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
  blockSpan, taskSlot, doneIn, layoutTasks, clockLabel, hhmm, toHHMM, span, REPEATS, mapsUrl, clockLabelAmPm,
} from '../lib/plan.js';
import { parseHours, HOURS_LIKE } from '../lib/format.js';
import { openSheet, confirmSheet } from './sheet.js';
import { openMenu, menuFrom } from './menu.js';
import { toast } from './toast.js';
import { openPullSheet } from './stock-sheets.js';
import { openEntrySheet } from './time-sheets.js';
import { openDeliverySheet } from './deliveries.js';
import * as clock from '../data/clock.js';
import { JOB_STATUSES, statusLabel } from '../lib/job-lists.js';
import { offered, isTracked, liveParts } from '../lib/activities.js';
import { onTodo, deadline, priorityOf } from '../lib/todo.js';
import { MAX_DAYS, repeatChoices, repeatEnd, repeatDates, repeatText, quarterEnd } from '../lib/repeat.js';

export const isWide = () => window.matchMedia('(min-width: 1280px)').matches;
const dayLabel = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

// ---------- Shared pieces ----------
/** Job / idea list / no list select. Value "job:ID", "proj:ID" or "". */
export function ownerSelect(x, { inbox = true, onchange } = {}) {
  const cur = x.jobId ? `job:${x.jobId}` : x.projectId ? `proj:${x.projectId}` : '';
  const jobs = planner.openJobs();
  if (x.jobId && !jobs.some((j) => j.id === x.jobId) && store.job(x.jobId)) jobs.unshift(store.job(x.jobId));
  return h('select.input', { onchange },
    h('option', { value: '', selected: !cur }, inbox ? 'To-Do, no list' : 'Nothing linked'),
    h('optgroup', { label: 'Jobs' }, jobs.map((j) => h('option', { value: `job:${j.id}`, selected: cur === `job:${j.id}` }, planner.jobName(j.id)))),
    planner.listGroups().map((g) => h('optgroup', { label: `Lists: ${g.name}` }, g.lists.map((p) => h('option', { value: `proj:${p.id}`, selected: cur === `proj:${p.id}` }, p.name)))));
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
export const timeInput = (min) => h('input.input.num', { type: 'time', step: 900, value: min == null ? '' : toHHMM(min), style: { textAlign: 'left' } });
export const toggleRow = (label, checked, hint) => {
  const input = h('input', { type: 'checkbox', checked });
  return { input, el: h('label', { style: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '44px', justifyContent: 'space-between', borderTop: '1px solid var(--line)' } },
    h('span', label, hint ? h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, hint) : null), h('span.switch', input, h('span'))) };
};
const gStatusChip = (b) => {
  if (!gcal.isConfigured() || b.readOnly) return null;
  const pending = !b.gSyncedAt || (b.updatedAt || '') > b.gSyncedAt;
  return pending ? h('span.chip.status-chip', { title: 'Waiting to reach Google Calendar' }, icon('sync'), 'Saving') : h('span.chip.status-chip', { title: 'In Google Calendar' }, icon('cloudOk'), 'In Google');
};

/** The delivery a block is set aside to unload, if any. */
const deliveryOf = (b) => (b.id && b.deliveryId && store.delivery(b.deliveryId)) || null;

// ---------- Block editor ----------
/** Projects a time block can be for, grouped by status. One the block already has is always listed. */
function blockJobSelect(jobId, { none, ...props }) {
  const jobs = planner.blockJobs();
  const extra = jobId && !jobs.some((j) => j.id === jobId) ? [jobId] : [];
  const opt = (id) => h('option', { value: id, selected: id === jobId }, planner.jobName(id));
  return h('select.input', props,
    none ? h('option', { value: '', selected: !jobId }, none) : null,
    extra.map(opt),
    JOB_STATUSES.map((st) => [st, jobs.filter((j) => j.status === st.id)]).filter(([, l]) => l.length)
      .map(([st, l]) => h('optgroup', { label: st.label }, l.map((j) => opt(j.id)))));
}

/**
 * The two task drop-downs under Phase, each with how long to spend on it. `rows` holds what's picked:
 * [{ id, title, len, at }] or null, where `at` is the start the task already has in the block.
 */
function taskPicker(rows, { jobId, phase, blockLen, disabled, onchange }) {
  const box = h('div', { style: { display: 'grid', gap: '14px' } });
  const step = store.settings().snapMinutes || 15;
  const key = (x) => (x ? x.id || `new:${x.title}` : '');
  const list = jobId && phase != null ? planner.phaseTasks(jobId, phase) : [];
  for (const r of rows) if (r && !list.some((x) => key(x) === key(r))) list.push({ id: r.id, title: r.title });
  function draw() {
    clear(box);
    if (!jobId || phase == null) { box.append(h('p.muted.pick-note', jobId ? 'Pick a phase to choose its tasks.' : 'Pick a project and phase to choose tasks.')); return; }
    if (!list.length) { box.append(h('p.muted.pick-note', 'Nothing left to do is listed in this phase. ', h('a', { href: `#/jobs/${jobId}` }, 'Open the job to add tasks'))); return; }
    rows.forEach((r, i) => {
      const other = rows[1 - i];
      const sel = h('select.input', { 'data-pick': i, title: r?.title, disabled, onchange: () => {
        const t = list.find((x) => key(x) === sel.value);
        const room = blockLen() - (other?.len || 0);
        const want = t && Math.min(planner.nextLength(t.id ? store.task(t.id) : t), Math.max(step, room));
        rows[i] = t ? { ...t, len: Math.max(step, Math.round(want / step) * step), at: null } : null;
        onchange(); draw(); box.querySelector(`[data-pick="${i}"]`)?.focus();
      } }, h('option', { value: '', selected: !r }, 'No task'),
        list.map((x) => h('option', { value: key(x), selected: key(x) === key(r), disabled: !!other && key(x) === key(other) }, x.title)));
      const lens = Array.from({ length: Math.floor(600 / step) }, (_, n) => (n + 1) * step);
      if (r && !lens.includes(r.len)) lens.push(r.len);
      const len = h('select.input', { 'data-len': i, disabled: disabled || !r, 'aria-label': `Task ${i + 1} duration`, onchange: () => { r.len = Number(len.value); onchange(); } },
        r ? lens.sort((x, y) => x - y).map((m) => h('option', { value: m, selected: m === r.len }, span(m))) : h('option', '—'));
      box.append(h('div.task-pick', h('label.field', `Task ${i + 1}`, sel), h('label.field', 'Duration', len)));
    });
  }
  draw();
  return box;
}

/** Activities a block can be for, business ones first. */
function activitySelect(id, props) {
  const list = offered(store.activities(), { keep: id });
  const group = (label, l) => (l.length ? h('optgroup', { label }, l.map((a) => h('option', { value: a.id, selected: a.id === id }, a.name))) : null);
  return h('select.input', props, h('option', { value: '', selected: !id }, 'Choose an activity'),
    group('Business', list.filter(isTracked)), group('Personal, not tracked', list.filter((a) => !isTracked(a))));
}

/**
 * The tasks in an activity's block: any number, from any jobs. `rows` is changed in place:
 * [{ id, title, jobId, phase, len, at }], as in taskPicker. They can also come from To-Do or an idea list.
 */
function manyTasks(rows, { blockLen, disabled, clockable, blk, onchange }) {
  const box = h('div', { style: { display: 'grid', gap: '10px' } });
  const step = store.settings().snapMinutes || 15;
  const same = (r, jobId, phase, x) => (x.id ? r.id === x.id : !r.id && r.jobId === jobId && r.phase === phase && r.title === x.title);
  let adding = false; let jobId = null; // or 'todo', or 'list:ID'
  const isJob = () => !!jobId && jobId !== 'todo' && !jobId.startsWith('list:');
  const items = (list) => list.map((t) => ({ id: t.id, title: t.title }));
  const choices = () => (!jobId ? [] : isJob() ? planner.openTasks(jobId)
    : jobId === 'todo' ? planner.todoList().groups.filter((g) => g.list.length).map((g) => ({ n: null, name: g.id === 'due' ? 'Due soon' : `Priority ${g.id}`, items: items(g.list) }))
      : [{ n: null, name: 'Ideas', items: items(ideas(jobId.slice(5))) }]);
  const ideas = (id) => planner.listTasks(id).filter((t) => !onTodo(t));
  const row = (r) => {
    const t = r.id && store.task(r.id);
    const lens = Array.from({ length: Math.floor(600 / step) }, (_, n) => (n + 1) * step);
    if (!lens.includes(r.len)) lens.push(r.len);
    const len = h('select.input', { 'aria-label': `How long for ${r.title}`, disabled, onchange: () => { r.len = Number(len.value); onchange(); } },
      lens.sort((x, y) => x - y).map((m) => h('option', { value: m, selected: m === r.len }, span(m))));
    const where = r.jobId ? [planner.jobName(r.jobId, { short: true }), r.phase != null ? planner.phaseName(r.jobId, r.phase) : ''].filter(Boolean).join(' · ') : t?.projectId ? planner.ownerLabel(t) : 'To-Do';
    const done = !!t && doneIn(t, blk);
    const target = clockable && t && !done ? planner.taskClockTarget(t, blk) : null;
    return h('div.act-task',
      t ? h('label.tick', h('input', { type: 'checkbox', checked: done, disabled, 'aria-label': `Done: ${r.title}`, onchange: (e) => planner.setDoneIn(t.id, blk?.id, e.target.checked) })) : null,
      h('div.act-task-text', h('span', { class: done ? 'struck' : null }, r.title), h('span.muted', where)),
      len,
      target ? h('button.icon-btn', { type: 'button', title: `Start the clock on this task (counts for ${clock.targetLabel(target)})`, 'aria-label': `Start the clock on ${r.title}`, onclick: () => planner.startTaskClock(t, blk) }, icon('play', { size: 18 })) : null,
      disabled ? null : h('button.icon-btn', { type: 'button', title: 'Take out of block', 'aria-label': `Take "${r.title}" out of the block`, onclick: () => { rows.splice(rows.indexOf(r), 1); onchange(); draw(); } }, icon('close', { size: 16 })));
  };
  function draw(focus) {
    clear(box);
    if (rows.length || !disabled) box.append(h('div', { style: { fontSize: '13px', fontWeight: 500 } }, 'Tasks'));
    box.append(...rows.map(row));
    if (disabled) return;
    if (!adding) {
      box.append(h('button.btn', { type: 'button', 'data-add': true, style: { justifySelf: 'start' }, onclick: () => { adding = true; draw('[data-job]'); } }, icon('plus', { size: 18 }), 'Add task'));
    } else {
      const jobs = planner.jobsWithTasks();
      const jobSel = h('select.input', { 'data-job': true, onchange: () => { jobId = jobSel.value || null; draw('[data-task-pick]'); } },
        h('option', { value: '', selected: !jobId }, 'Choose a job or list'),
        h('option', { value: 'todo', selected: jobId === 'todo', disabled: !planner.todoList().count }, 'To-Do'),
        [...new Set(jobs.map((j) => j.status))].map((st) => h('optgroup', { label: statusLabel(st) }, jobs.filter((j) => j.status === st).map((j) => h('option', { value: j.id, selected: j.id === jobId }, planner.jobName(j.id))))),
        h('optgroup', { label: 'Idea lists' }, planner.lists().filter((l) => ideas(l.id).length).map((l) => h('option', { value: `list:${l.id}`, selected: jobId === `list:${l.id}` }, l.name))));
      const phases = choices();
      const pick = h('select.input', { 'data-task-pick': true, disabled: !jobId, onchange: () => {
        const [pi, ii] = pick.value.split(':').map(Number);
        const p = phases[pi]; const x = p.items[ii];
        const free = blockLen() - rows.reduce((n, r) => n + r.len, 0);
        const want = Math.min(planner.nextLength(x.id ? store.task(x.id) : x), Math.max(step, free));
        rows.push({ id: x.id, title: x.title, jobId: isJob() ? jobId : null, phase: p.n, len: Math.max(step, Math.floor(want / step) * step), at: null });
        adding = false; jobId = null;
        onchange(); draw('[data-add]');
      } }, h('option', { value: '', selected: true }, jobId ? 'Choose a task' : 'Pick where it\'s from first'),
        phases.map((p, pi) => h('optgroup', { label: p.name }, p.items.map((x, ii) => h('option', { value: `${pi}:${ii}`, disabled: rows.some((r) => same(r, isJob() ? jobId : null, p.n, x)) }, x.title)))));
      box.append(h('div.act-add', h('label.field', 'From', jobSel), h('label.field', 'Task', pick),
        h('button.linkish', { type: 'button', style: { justifySelf: 'start' }, onclick: () => { adding = false; jobId = null; draw('[data-add]'); } }, 'Cancel')));
    }
    if (focus) box.querySelector(focus)?.focus();
  }
  draw();
  return box;
}

/** Which days a block repeats on, and until when. `read()` gives { kind, days, until }, null for none, or { error }. */
function repeatFields(b, { date }) {
  const on = !!b.repeatId;
  const all = on ? planner.repeatBlocks(b.repeatId) : [];
  const end0 = on ? all.at(-1)?.date || b.date : quarterEnd(b.date);
  const kind = h('select.input');
  // The monthly choices name the day ("the first Friday"), so they follow the block's date.
  function drawKinds() {
    const was = kind.value;
    const list = repeatChoices(date.value || b.date);
    kind.replaceChildren(...list.map((k) => h('option', { value: k.id }, k.label)));
    kind.value = list.some((k) => k.id === was) ? was : was === 'monthweek' ? 'monthlast' : was === 'monthlast' ? 'monthweek' : '';
  }
  drawKinds();
  const picked = new Set([new Date(`${b.date}T12:00:00`).getDay()]);
  const days = h('div.day-picks', { hidden: true, role: 'group', 'aria-label': 'Days' }, [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']].map(([d, l]) =>
    h('button.filter', { type: 'button', 'aria-pressed': String(picked.has(d)), onclick: (e) => { if (picked.has(d)) picked.delete(d); else picked.add(d); e.currentTarget.setAttribute('aria-pressed', String(picked.has(d))); note(); } }, l)));
  const until = h('input.input.num', { type: 'date', value: end0, style: { textAlign: 'left' } });
  const untilWrap = h('label.field', { hidden: !on }, on ? 'Last day' : 'Until', until);
  const text = h('p.muted.pick-note', { 'aria-live': 'polite' });
  let touched = false;
  const pattern = () => (on ? b.repeat : { kind: kind.value, days: [...picked], from: date.value });
  function read() {
    if (on) {
      if (!until.value || until.value === end0) return null;
    } else if (!kind.value) return null;
    const from = on ? b.date : date.value;
    if (!until.value || until.value < from) return { error: on ? 'The last day can\'t be before this one' : 'Give a last day after the first' };
    if (repeatDates({ kind: 'daily', from: pattern().from }, until.value).at(-1) < until.value) return { error: `A repeat can run for up to ${MAX_DAYS} days` };
    if (!repeatDates(pattern(), until.value).length) return { error: pattern().kind === 'days' && !picked.size ? 'Choose the days it repeats on' : 'None of those days come before the last day' };
    return { kind: pattern().kind, days: pattern().days, until: until.value };
  }
  function note() {
    if (on) { text.textContent = `Repeats: ${repeatText(b.repeat)}, ${all.length} ${all.length === 1 ? 'day' : 'days'} on the calendar.`; return; }
    days.hidden = kind.value !== 'days'; untilWrap.hidden = !kind.value; text.hidden = !kind.value;
    if (!kind.value) return;
    const r = read();
    const list = r.error ? [] : repeatDates(pattern(), r.until);
    text.textContent = r.error || `${list.length} ${list.length === 1 ? 'day' : 'days'}, ${dayLabel(list[0])} to ${dayLabel(list.at(-1))}.${kind.value === 'monthly' && Number(date.value.slice(8)) > 28 ? ' In a shorter month it goes on the last day.' : ''} Tasks go on the first day only.`;
  }
  const setEnd = () => { if (!on && !touched && date.value) until.value = repeatEnd(kind.value, date.value); };
  kind.addEventListener('change', () => { setEnd(); note(); });
  until.addEventListener('change', () => { touched = true; note(); });
  date.addEventListener('change', () => { drawKinds(); setEnd(); note(); });
  note();
  return { el: h('div', { style: { display: 'grid', gap: '10px' } }, on ? text : h('label.field', 'Repeat', kind), days, untilWrap, on ? null : text), read };
}

/** One of a few answers, or null when it's closed. options: [{ id, label, danger }] */
function chooseSheet({ title, message, options }) {
  return new Promise((resolve) => {
    let answer = null;
    const { close } = openSheet({
      title,
      body: h('div', { style: { display: 'grid', gap: '10px' } }, message ? h('p', { style: { margin: '0 0 6px' } }, message) : null,
        options.map((o, i) => h(`button.btn${i ? '' : '.primary'}`, { type: 'button', style: { justifyContent: 'center', minHeight: '48px' }, onclick: () => { answer = o.id; close(); } }, o.label))),
      onClose: () => resolve(answer),
    });
  });
}

/** Delete a block. For one day of a repeating block, ask how much of it. Resolves false when nothing was deleted. */
export async function askDeleteBlock(b) {
  const all = b.repeatId ? planner.repeatBlocks(b.repeatId) : [];
  if (all.length < 2) { planner.deleteBlock(b.id); return true; }
  const later = all.filter((x) => x.date >= b.date).length;
  const which = await chooseSheet({
    title: `Delete ${b.title || 'this block'}?`, message: 'This block repeats.',
    options: [
      { id: 'one', label: `Only ${dayLabel(b.date)}` },
      later > 1 && later < all.length ? { id: 'later', label: `${dayLabel(b.date)} and the ${later - 1} after it` } : null,
      { id: 'all', label: `All ${all.length} days` },
    ].filter(Boolean),
  });
  if (!which) return false;
  if (which === 'one') planner.deleteBlock(b.id); else planner.deleteRepeat(b.id, which);
  return true;
}

/**
 * The block form. `b` is a block, or a draft { date, a, b, ... } for a new one: for a job, or for an
 * activity when it has an activityId. `sized`: the draft's length was drawn, so keep it.
 * onDone() after save, delete or close.
 */
export function blockForm(b, { onDone = () => {}, onClose } = {}) {
  const isNew = !b.id;
  const sp = isNew ? { a: b.a, b: b.b } : blockSpan(b);
  const ro = !!b.readOnly;
  const st = { jobId: b.jobId || null, projectId: b.projectId || null, activityId: b.activityId || null, partId: b.partId || null };
  // What it's for: a job, an activity, or (made before there were activities, or in Google) just a name.
  let kind = b.activityId ? 'activity' : isNew || b.jobId ? 'job' : 'other';
  const auto0 = b.jobId ? planner.blockTitle(b.jobId) : b.activityId ? planner.activityTitle(b.activityId, b.partId) : '';
  // A new block is called after its project. One with a name of its own (made before, or
  // in Google, like "Lunch") keeps it, and keeps its category while it has no project.
  const named = !isNew && (kind === 'other' || (b.title || '') !== auto0);
  const title = h('input.input', { value: b.title || '', placeholder: 'Name', 'aria-label': 'Name', disabled: ro });
  const date = h('input.input.num', { type: 'date', value: b.date, style: { textAlign: 'left' }, disabled: ro || b.allDay });
  const start = timeInput(sp.a); const end = timeInput(sp.b >= 1440 ? 1439 : sp.b);
  if (ro) { start.disabled = true; end.disabled = true; }
  const blockLen = () => Math.max(0, (hhmm(end.value) ?? 0) - (hhmm(start.value) ?? 0));
  const cat = h('select.input', { disabled: ro }, store.settings().categories.map((c) => h('option', { value: c.id, selected: c.id === (b.cat || 'job') }, c.label)));
  const catDot = h(`span.cat-dot.cat-${b.cat || 'job'}`);
  cat.addEventListener('change', () => { catDot.className = `cat-dot cat-${cat.value}`; });
  const catWrap = h('label.field', { hidden: kind !== 'other' }, 'Category', cat);

  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });

  // ---- Tasks: up to two of the phase's go in the drop-downs; any others are listed below them.
  const inBlock = isNew || b.allDay ? [] : store.tasksInBlock(b.id);
  const own = b.taskId && !inBlock.some((t) => t.id === b.taskId) ? store.task(b.taskId) : null; // a later sitting of its task
  const pickable = (own ? [own, ...inBlock] : inBlock).filter((t) => b.phase != null && t.jobId === b.jobId && t.phase === b.phase).slice(0, 2);
  const was = pickable.map((t) => t.id);
  const slotOf = (t) => (t === own ? null : taskSlot(t, sp));
  const first = pickable.map((t) => {
    const s = slotOf(t);
    return { id: t.id, title: t.title, at: s ? s.a - sp.a : null, len: s ? s.b - s.a : pickable.length === 1 && b.taskId ? sp.b - sp.a : Math.min(t.estMinutes || 60, sp.b - sp.a) };
  });
  let rows = [];
  const resetRows = (same) => { rows = [0, 1].map((i) => (same && first[i] ? { ...first[i] } : null)); };
  resetRows(true);
  // An activity's block: all its tasks, from any job.
  const many = kind !== 'activity' ? [] : (own ? [own, ...inBlock] : inBlock).map((t) => {
    const s = slotOf(t) || (t.id === b.taskId ? sp : null); // a block made for one task is all that task's
    return { id: t.id, title: t.title, jobId: t.jobId || null, phase: t.phase ?? null, at: s ? s.a - sp.a : null, len: s ? s.b - s.a : Math.min(t.estMinutes || 15, sp.b - sp.a) };
  }).sort((x, y) => (x.at ?? 1e4) - (y.at ?? 1e4));
  const wasMany = many.map((r) => r.id);
  const pickedRows = () => (kind === 'activity' ? many : rows.filter(Boolean));
  const sig = () => pickedRows().map((r) => `${r.id || r.title}:${r.len}`).join('|');
  const sig0 = sig();

  let phaseEl; let tasksEl;
  const phaseWrap = h('label.field', 'Phase'); const tasksWrap = h('div');
  const phaseNow = () => (phaseEl.value === '' ? null : Number(phaseEl.value));
  const plan = h('p.muted.num.pick-note', { 'aria-live': 'polite' });
  function layout() {
    const picked = pickedRows();
    return { picked, slots: layoutTasks(blockLen(), picked) };
  }
  function showPlan() {
    err.textContent = '';
    const { picked, slots } = layout();
    const a = hhmm(start.value) ?? 0;
    plan.hidden = !picked.length;
    plan.style.color = slots ? '' : 'var(--bad)';
    const free = blockLen() - picked.reduce((n, r) => n + r.len, 0);
    plan.textContent = slots ? slots.map((s) => `${clockLabel(a + s.a)}–${clockLabel(a + s.b)}`).join(', then ') + (kind === 'activity' && free > 0 ? `. ${span(free)} free.` : '')
      : `The tasks need ${span(picked.reduce((n, r) => n + r.len, 0))} and the block is ${span(blockLen())}.`;
  }
  function drawTasks() {
    tasksEl = b.allDay ? h('div') : kind === 'activity' ? manyTasks(many, { blockLen, disabled: ro, clockable: !isNew, blk: b, onchange: showPlan }) : st.jobId ? taskPicker(rows, { jobId: st.jobId, phase: phaseNow(), blockLen, disabled: ro, onchange: showPlan }) : h('div');
    clear(tasksWrap).append(tasksEl, plan);
    tasksWrap.hidden = kind === 'activity' ? false : !st.jobId;
    showPlan();
  }
  function drawPhase(phase) {
    phaseEl = phaseSelect(st.jobId, phase);
    if (ro) phaseEl.disabled = true;
    phaseEl.addEventListener('change', () => { resetRows(st.jobId === b.jobId && phaseNow() === (b.phase ?? null)); drawTasks(); });
    clear(phaseWrap).append('Phase', phaseEl);
    phaseWrap.hidden = kind === 'activity' || (!isNew && !st.jobId);
    drawTasks();
  }
  // Until the end is set by hand, a new block keeps its length when the start moves.
  let length = sp.b - sp.a; let sized = !isNew || !!b.sized; let endSet = !isNew;
  const putEnd = () => { const a = hhmm(start.value); if (a != null) end.value = toHHMM(Math.min(1439, a + length)); };
  start.addEventListener('change', () => { if (!endSet) putEnd(); showPlan(); });
  end.addEventListener('change', () => { endSet = true; sized = true; showPlan(); });

  const owner = blockJobSelect(st.jobId, { none: isNew ? 'Choose a project' : b.jobId ? null : 'No project', disabled: ro, onchange: () => {
    st.jobId = owner.value || null;
    err.textContent = '';
    const back = st.jobId === (b.jobId || null);
    resetRows(back);
    catWrap.hidden = !!st.jobId || isNew;
    cat.value = st.jobId ? 'job' : b.cat || 'admin'; cat.dispatchEvent(new Event('change'));
    drawPhase(back ? b.phase ?? null : null);
    if (addressAuto) fillAddress();
  } });

  // ---- Activity, and which app (or other part) of it.
  const partWrap = h('label.field');
  const drawPart = () => {
    const parts = liveParts(store.activity(st.activityId), st.partId);
    const sel = h('select.input', { disabled: ro, onchange: () => { st.partId = sel.value || null; } },
      h('option', { value: '', selected: !st.partId }, 'Not given'), parts.map((x) => h('option', { value: x.id, selected: x.id === st.partId }, x.name)));
    clear(partWrap).append('Sub-category', sel);
    partWrap.hidden = kind !== 'activity' || !parts.length;
  };
  const drawClock = () => { auto.el.hidden = kind === 'activity' && !!st.activityId && !isTracked(store.activity(st.activityId)); };
  const activityEl = activitySelect(st.activityId, { disabled: ro, onchange: () => {
    st.activityId = activityEl.value || null; st.partId = null;
    err.textContent = '';
    const a = store.activity(st.activityId);
    if (a?.minutes && !sized) { length = a.minutes; putEnd(); }
    if (a) { cat.value = a.cat; catDot.className = `cat-dot cat-${a.cat}`; }
    drawPart(); drawClock(); showPlan();
  } });
  const activityWrap = h('label.field', 'Activity', activityEl);

  // ---- Address: only for fixed appointments, starting from the client's. One already there stays visible.
  const address = h('input.input', { value: b.address || '', placeholder: 'Address (opens Google Maps)', disabled: ro });
  let addressAuto = !b.address;
  address.addEventListener('input', () => { addressAuto = false; });
  const fillAddress = () => { address.value = fixed.input.checked && st.jobId ? planner.jobAddress(st.jobId) : ''; };
  const fixed = toggleRow('Fixed appointment', !!b.fixed, 'Push later never moves it (client visits)');
  const addressWrap = h('label.field', { hidden: !b.fixed && !b.address, style: { margin: '4px 0 14px' } }, 'Address', address, b.address ? h('a', { href: mapsUrl(b.address), target: '_blank', rel: 'noopener', style: { display: 'inline-flex', gap: '6px', alignItems: 'center', fontSize: '13.5px', marginTop: '4px' } }, icon('pin', { size: 16 }), 'Directions in Google Maps') : null);
  fixed.input.addEventListener('change', () => {
    if (addressAuto) fillAddress();
    addressWrap.hidden = !fixed.input.checked && !b.address;
  });
  const notes = h('textarea.input', { rows: 3, disabled: ro }, b.notes || '');
  const auto = toggleRow('Start clock when block starts', !!b.startClock, 'While the hub is open on any device');
  if (ro) { fixed.input.disabled = true; auto.input.disabled = true; }
  drawPhase(b.phase ?? null);
  drawPart(); drawClock();
  // A finishing schedule, an all-day event and one from Google keep the days they have.
  const repeats = ro || b.allDay || b.seriesId || b.source === 'google' ? null : repeatFields(b, { date });

  // ---- New blocks: a job or an activity?
  const ownerWrap = h('label.field', 'Project', owner);
  const showKind = () => { ownerWrap.hidden = kind === 'activity'; activityWrap.hidden = kind !== 'activity'; };
  const kinds = !isNew ? null : h('div.seg.kind-seg', { role: 'tablist', 'aria-label': 'What the block is for' }, [['job', 'Job'], ['activity', 'Activity']].map(([k, l]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(kind === k), onclick: (e) => {
      kind = k; err.textContent = '';
      for (const x of e.currentTarget.parentElement.children) x.setAttribute('aria-selected', String(x === e.currentTarget));
      showKind(); drawPhase(st.jobId ? phaseNow() : null); drawPart(); drawClock();
    } }, l)));
  showKind();

  // ---- What's in the block already, to tick off, take out or add to.
  const est = inBlock.reduce((s, t) => s + (slotOf(t) ? slotOf(t).b - slotOf(t).a : t.estMinutes || 0), 0);
  const taskList = isNew || kind === 'activity' ? null : h('div', { style: { display: 'grid', gap: '2px' } },
    h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '4px' } }, `Tasks in this block${inBlock.length ? ` · ${span(est)} of ${span(sp.b - sp.a)}` : ''}`),
    inBlock.map((t) => h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center', minHeight: '36px', fontSize: '14px' } },
      h('input', { type: 'checkbox', checked: doneIn(t, b), style: { width: '18px', height: '18px', accentColor: 'var(--brass)' }, onchange: (e) => planner.setDoneIn(t.id, b.id, e.target.checked) }),
      h('span', { style: { flex: 1, textDecoration: doneIn(t, b) ? 'line-through' : 'none' } }, t.title),
      slotOf(t) ? h('span.muted.num', { style: { fontSize: '12.5px' } }, `${clockLabel(slotOf(t).a)}–${clockLabel(slotOf(t).b)}`) : null,
      ro ? null : h('button.icon-btn', { type: 'button', 'aria-label': `Take "${t.title}" out of the block`, title: 'Take out of block', onclick: () => planner.unscheduleTask(t.id, b.id) }, icon('close', { size: 16 })))),
    ro ? null : h('button.linkish', { type: 'button', onclick: () => openTaskSheet({ draft: { jobId: b.jobId || null, projectId: b.projectId || null, phase: b.phase ?? null, due: b.jobId ? b.date : null, blockId: b.id } }) }, '+ Add a task to this block'));

  async function save() {
    const a = hhmm(start.value);
    // A block that runs to midnight shows 11:59 PM, the last time the box can hold.
    const e = sp.b >= 1440 && end.value === toHHMM(1439) ? sp.b : hhmm(end.value);
    const fail = (text) => { err.textContent = text; err.scrollIntoView({ block: 'nearest' }); return false; };
    const act = kind === 'activity' ? store.activity(st.activityId) : null;
    if (kind === 'activity' && !act) return fail('Choose an activity');
    if (isNew && kind === 'job' && !st.jobId) return fail('Choose a project');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return fail('Pick a day');
    if (!b.allDay && (a == null || e == null || e <= a)) return fail('The end must be after the start');
    const rep = repeats?.read() || null;
    if (rep?.error) return fail(rep.error);
    const jobId = act ? null : st.jobId;
    const phase = jobId ? phaseNow() : null;
    const { picked, slots } = layout();
    const moved = picked.some((r) => r.at != null && r.at + r.len > blockLen()); // the block got shorter
    const changed = sig() !== sig0 || moved;
    if (changed && !slots) return fail('The tasks are longer than the block. Shorten one, or make the block longer.');
    const fields = {
      title: (named && title.value.trim()) || (act ? planner.activityTitle(act.id, st.partId) : jobId ? planner.blockTitle(jobId) : ''),
      cat: act ? act.cat : jobId && jobId !== b.jobId ? 'job' : cat.value,
      jobId, projectId: jobId || act ? null : st.projectId, phase, activityId: act?.id || null, partId: act ? st.partId : null,
      address: addressWrap.hidden ? '' : address.value.trim(), notes: notes.value.trim(), fixed: fixed.input.checked, startClock: auto.input.checked,
    };
    const when = { ...fields, date: date.value, a, b: e };
    let later = false;
    if (b.repeatId && planner.repeatChanges(b, when).length) {
      const n = planner.repeatBlocks(b.repeatId).filter((x) => x.date > b.date && !(rep && x.date > rep.until)).length;
      if (n) {
        const which = await chooseSheet({ title: 'Which days?', message: `This block repeats. Change ${dayLabel(b.date)} only, or the days after it too?`, options: [{ id: 'one', label: `Only ${dayLabel(b.date)}` }, { id: 'later', label: `${dayLabel(b.date)} and the ${n} after it` }] });
        if (!which) return false;
        later = which === 'later';
      }
    }
    planner.saveBlock(b.id || null, when, changed ? picked.map((r, i) => ({ id: r.id, title: r.title, slot: slots[i], jobId: r.jobId, phase: r.phase })) : null, kind === 'activity' ? wasMany : was, { repeat: rep, later });
    return true;
  }

  const r = store.running();
  const canClock = !isNew && (b.jobId || b.activityId) && !!planner.clockTargetFor(b);
  const clockOn = canClock && planner.clockIsOn(b, r);
  const head = h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
    h('p.eyebrow', { style: { flex: 1 } }, ro ? 'Read-only event' : isNew ? 'New Time Block' : 'Time Block'),
    isNew ? null : gStatusChip(b),
    onClose ? h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: onClose }, icon('close')) : null);
  const ttl = named ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, catDot, title) : null;

  return h('div.block-form', { style: { display: 'grid', gap: '14px' } },
    isNew && !onClose ? null : head,
    ro ? h('p.muted', { style: { margin: 0 } }, b.gCal && b.gCal !== store.settings().google?.calendarId ? 'From a calendar you show alongside yours. It can\'t be changed here. If it\'s yours (an old Todoist calendar), right-click it and choose "Move into my calendar".' : 'Google won\'t let the hub change this event (an invitation, or "Events made in Google" is switched off in Settings).') : null,
    ttl,
    !ro && canClock ? h('button.btn.primary.lg.clock-go', { type: 'button', disabled: clockOn, onclick: () => { planner.startClockFor(b.id); onDone(); } }, icon('play', { size: 20 }), clockOn ? 'Clock is running on this' : 'Start clock') : null,
    kinds,
    deliveryOf(b) ? h('button.linkish.has-icon', { type: 'button', onclick: () => { onDone(); openDeliverySheet({ id: b.deliveryId }); } }, icon('truck', { size: 18 }), 'Open the delivery') : null,
    kind !== 'other' ? [ownerWrap, activityWrap, partWrap] : null,
    h('label.field', 'Day', date),
    b.allDay ? null : h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Start', start), h('label.field', 'End', end)),
    repeats?.el,
    catWrap,
    kind !== 'other' ? null : ownerWrap,
    phaseWrap,
    tasksWrap,
    taskList,
    h('label.field', 'Notes', notes),
    h('div', fixed.el, addressWrap, auto.el),
    err,
    ro ? null : h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button.btn.primary', { type: 'button', style: { flex: 1 }, onclick: async () => { if (await save()) onDone(); } }, isNew ? 'Add time block' : 'Save'),
      isNew ? null : h('button.btn', { type: 'button', title: 'Duplicate (D)', 'aria-label': 'Duplicate', onclick: () => { planner.duplicateBlock(b.id); onDone(); } }, icon('duplicate', { size: 18 })),
      isNew ? null : h('button.btn', { type: 'button', title: 'Copy to tomorrow morning (T)', onclick: () => { planner.copyBlockToTomorrow(b.id); onDone(); } }, icon('undo', { size: 18 }), 'Tomorrow'),
      isNew ? null : h('button.btn.danger', { type: 'button', title: 'Delete', 'aria-label': 'Delete', onclick: async () => { if (await askDeleteBlock(b)) onDone(); } }, icon('trash', { size: 18 }))));
}

export function openBlockSheet(b) {
  let close = () => {};
  const form = blockForm(b, { onDone: () => close() });
  const s = openSheet({ title: b.id ? (b.title || 'Time Block') : 'New Time Block', body: form });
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
    planner.clockTargetFor(b) ? { label: 'Start clock', icon: 'play', onClick: () => planner.startClockFor(b.id) } : null,
    { label: b.done ? 'Mark not done' : 'Mark done', icon: 'check', onClick: () => planner.setBlockDone(b.id, !b.done) },
    b.jobId ? { label: 'Open job', icon: 'jobs', onClick: () => { location.hash = `#/jobs/${b.jobId}`; } } : null,
    deliveryOf(b) ? { label: 'Open the delivery', icon: 'truck', onClick: () => openDeliverySheet({ id: b.deliveryId }) } : null,
    b.address ? { label: 'Directions', icon: 'pin', onClick: () => window.open(mapsUrl(b.address), '_blank', 'noopener') } : null,
    b.seriesId && planner.seriesFinishes(b.seriesId).length ? { label: 'Pull the finishes to the job', icon: 'box', onClick: () => pullSeriesFinishes(b) } : null,
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => askDeleteBlock(b) },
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
/** A typed task estimate: { minutes } (null for none), or { error }. */
function readEstimate(text) {
  const m = parseHours(text);
  if (Number.isNaN(m)) return { error: `Can't read that. Type it ${HOURS_LIKE}.` };
  if (m > 1440) return { error: `That's ${span(m)}. For minutes, add an m: ${/^\s*\d+\s*$/.test(text) ? `${text.trim()}m` : '45m'}.` };
  return { minutes: m || null };
}
/** Task form. Fields save as you change them (each change can be undone). */
export function taskForm(t, { onClose } = {}) {
  const id = t.id;
  const set = (patch, label) => planner.updateTask(id, patch, label);
  const done = h('input', { type: 'checkbox', checked: !!t.done, 'aria-label': 'Done', style: { width: '24px', height: '24px', accentColor: 'var(--brass)', flex: 'none', marginTop: '6px' }, onchange: (e) => planner.setTaskDone(id, e.target.checked) });
  const title = h('textarea.input.task-title', { rows: 2, 'aria-label': 'Task' }, t.title);
  title.addEventListener('change', () => { const v = title.value.trim(); if (v && v !== t.title) set({ title: v }, `Renamed to "${v}"`); });
  const owner = ownerSelect(t, { onchange: (e) => { const o = readOwner(e.target.value); set({ ...o, phase: null }, 'Task moved'); showFor(o); } });
  const todo = toggleRow('On To-Do', onTodo(t), 'Off: it stays an idea in its list');
  todo.input.addEventListener('change', () => planner.setTodo(id, todo.input.checked));
  const showFor = (o) => { phaseField.hidden = !o.jobId; todo.el.hidden = !!o.jobId || !o.projectId; };
  const phase = phaseSelect(t.jobId, t.phase ?? null);
  phase.addEventListener('change', () => set({ phase: phase.value === '' ? null : Number(phase.value) }, 'Phase changed'));
  const est = h('input.input.num', { value: t.estMinutes ? span(t.estMinutes) : '', placeholder: '45m', style: { textAlign: 'left' } });
  const estErr = h('span.err', { role: 'alert' });
  est.addEventListener('change', () => {
    const { minutes, error } = readEstimate(est.value);
    estErr.textContent = error || '';
    if (error) { est.setAttribute('aria-invalid', 'true'); return; }
    est.removeAttribute('aria-invalid');
    est.value = minutes ? span(minutes) : '';
    set({ estMinutes: minutes }, 'Estimate changed');
  });
  const due = h('input.input.num', { type: 'date', value: deadline(t) || '', style: { textAlign: 'left' } });
  due.addEventListener('change', () => set({ due: due.value || null }, due.value ? `Due ${dayLabel(due.value)}` : 'Due date removed'));
  const repeat = h('select.input', REPEATS.map((r) => h('option', { value: r.id, selected: (t.repeat || '') === r.id }, r.label)));
  repeat.addEventListener('change', () => set({ repeat: repeat.value }, 'Repeat changed'));
  const prio = h('select.input', [1, 2, 3, 4].map((p) => h('option', { value: p, selected: priorityOf(t) === p }, `P${p}${p === 1 ? ' · urgent' : p === 4 ? ' · normal' : ''}`)));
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
      list1.length > 1 && x.done ? h('span.chip.st-good', icon('check'), 'Done') : null,
      h('button.linkish', { type: 'button', onclick: () => planner.removeSitting(t, x) }, x.own ? 'Remove' : 'Unschedule'),
      x.block.id === blk?.id && !blk.allDay && !x.own ? slotFields(t, blk) : null)),
    worked ? h('div', { style: { fontSize: '13.5px' } }, h('strong.num', span(worked)), ' worked') : null,
    h(`button.btn${list1.length ? '' : '.primary'}`, { type: 'button', onclick: () => openScheduleSheet(t) }, icon('calendar', { size: 18 }), list1.length ? 'Schedule and time worked' : 'Schedule'));

  const carried = t.carriedTo ? h('span.chip.st-warn', icon('undo'), `Carried over to ${dayLabel(t.carriedTo)}`)
    : deadline(t) && deadline(t) < localDate() && !t.done ? h('span.chip.st-warn', icon('warn'), t.jobId ? 'Unfinished' : 'Late') : null;
  const phaseField = h('label.field', 'Phase', phase);
  showFor(t);
  const target = planner.taskClockTarget(t);
  return h('div.task-form', { style: { display: 'grid', gap: '14px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('p.eyebrow', { style: { flex: 1 } }, 'Task'), carried,
      onClose ? h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: onClose }, icon('close')) : null),
    h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start' } }, done, title),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Job or list', owner), phaseField),
    todo.el,
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Estimate', est, estErr), h('label.field', 'Due', due)),
    h('div.grid.cols-2', { style: { gap: '12px' } }, h('label.field', 'Repeat', repeat), h('label.field', 'Priority', prio)),
    h('label.field', 'Notes', notes),
    checklist,
    sched,
    h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      h('button.btn', { type: 'button', title: t.jobId ? 'Copy to tomorrow morning (T)' : 'Put it on tomorrow morning\'s calendar', onclick: () => planner.copyTaskToTomorrow(id) }, icon('undo', { size: 18 }), 'Tomorrow'),
      h('button.btn', { type: 'button', title: 'Duplicate (D)', 'aria-label': 'Duplicate', onclick: () => planner.duplicateTask(id) }, icon('duplicate', { size: 18 })),
      target ? h('button.btn', { type: 'button', title: `Start the clock (counts for ${clock.targetLabel(target)})`, onclick: () => planner.startTaskClock(t) }, icon('play', { size: 18 }), 'Clock') : null,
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
  const owner = ownerSelect(d, { onchange: () => { const o = readOwner(owner.value); todo.el.hidden = !o.projectId || !!d.blockId; } });
  const todo = toggleRow('Put it on To-Do now', !!d.todo, 'Off: it stays an idea in its list');
  todo.el.hidden = !d.projectId || !!d.blockId;
  const prio = h('select.input', [1, 2, 3, 4].map((p) => h('option', { value: p, selected: p === (d.priority || 4) }, `P${p}`)));
  const est = h('input.input.num', { placeholder: '45m', style: { textAlign: 'left' } });
  const estErr = h('span.err', { role: 'alert' });
  const due = h('input.input.num', { type: 'date', value: d.due || '', style: { textAlign: 'left' } });
  const add = () => {
    if (!title.value.trim()) { title.focus(); return; }
    const o = readOwner(owner.value);
    const { minutes: m, error } = readEstimate(est.value);
    estErr.textContent = error || '';
    if (error) { est.setAttribute('aria-invalid', 'true'); est.focus(); return; }
    planner.createTask({ title: title.value.trim(), ...o, phase: o.jobId === d.jobId ? d.phase : null, estMinutes: m, due: due.value || null, blockId: d.blockId || null, priority: Number(prio.value), ...(o.jobId ? {} : { todo: !o.projectId || !!d.blockId || todo.input.checked }) });
    close();
  };
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  const { close } = openSheet({
    title: 'New task',
    body: h('div', { style: { display: 'grid', gap: '14px' } }, title, h('label.field', 'Job or list', owner), todo.el, h('div.grid.cols-3', h('label.field', 'Estimate', est, estErr), h('label.field', 'Due', due), h('label.field', 'Priority', prio))),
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
  const date = h('input.input.num', { type: 'date', value: t.jobId && t.due && t.due >= localDate() ? t.due : localDate(), style: { textAlign: 'left' } });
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
        list.length > 1 ? h('label.tick', { style: { margin: 0 } }, h('input', { type: 'checkbox', checked: x.done, 'aria-label': `Done: ${dayLabel(x.date)}, ${clockLabelAmPm(x.a)}`, onchange: (e) => planner.setDoneIn(task.id, x.block.id, e.target.checked) })) : null,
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
        h('button.btn', { type: 'button', onclick: () => { const id = real(); close(); planner.startTaskClock({ ...task, id }); }, disabled: !planner.taskClockTarget(task) || (!!task.id && store.running()?.taskId === task.id) }, icon('play', { size: 18 }), 'Start clock'),
        h('button.btn', { type: 'button', disabled: !planner.taskClockTarget(task), onclick: () => openEntrySheet({ ...planner.taskClockTarget(task), taskId: real() }) }, icon('plus', { size: 18 }), 'Add time worked')));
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
    const m = parseHours(length.value);
    if (!date.value || a == null) { err.textContent = 'Give a day and a start time.'; return; }
    if (!m || m < 5 || a + m > 1440) { err.textContent = `Give a length that fits the day, ${HOURS_LIKE}.`; return; }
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

/** `list` and `place`: the tasks shown around it and what being among them means (ui/todo-list.js), to move it up and down. */
export function taskMenu(t, at, { list = [], place = null, blk = null } = {}) {
  const i = place ? list.findIndex((x) => x.id === t.id) : -1;
  const listName = !t.jobId && planner.project(t.projectId)?.name;
  const here = blk && planner.sittings(t).length > 1; // in one of its several blocks
  const doneHere = here && doneIn(t, blk);
  const items = [
    { label: 'Edit', icon: 'edit', onClick: () => openTaskSheet({ id: t.id }) },
    here ? { label: doneHere ? 'Mark not done in this block' : 'Mark done in this block', icon: 'check', onClick: () => planner.setDoneIn(t.id, blk.id, !doneHere) } : null,
    { label: here ? (t.done ? 'Mark not done in every block' : 'Mark done in every block') : t.done ? 'Mark not done' : 'Mark done', icon: 'check', onClick: () => planner.setTaskDone(t.id, !t.done) },
    t.done ? null : { label: 'Priority', choices: [1, 2, 3, 4].map((p) => ({ label: `P${p}`, title: `Priority ${p}`, class: `p${p}`, current: priorityOf(t) === p, onClick: () => planner.setPriority(t.id, p) })) },
    !listName || t.done ? null : onTodo(t) ? { label: `Back to ideas in ${listName}`, icon: 'lists', onClick: () => planner.setTodo(t.id, false) } : { label: 'Move to To-Do', icon: 'tasks', onClick: () => planner.setTodo(t.id, true) },
    i > 0 ? { label: 'Move up', icon: 'up', onClick: () => planner.placeTask(t.id, list, i - 1, place) } : null,
    i >= 0 && i < list.length - 1 ? { label: 'Move down', icon: 'down', onClick: () => planner.placeTask(t.id, list, i + 2, place) } : null,
    { label: 'Duplicate', icon: 'duplicate', onClick: () => planner.duplicateTask(t.id) },
    { label: t.jobId ? 'Copy to tomorrow morning' : 'Put on tomorrow morning', icon: t.jobId ? 'undo' : 'calendar', onClick: () => planner.copyTaskToTomorrow(t.id) },
    { label: 'Schedule and time worked…', icon: 'calendar', onClick: () => openScheduleSheet(t) },
    planner.taskClockTarget(t, blk) && !t.done ? { label: 'Start clock', icon: 'play', onClick: () => planner.startTaskClock(t, blk) } : null,
    t.jobId ? { label: 'Open job', icon: 'jobs', onClick: () => { location.hash = `#/jobs/${t.jobId}`; } } : null,
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => planner.deleteTask(t.id) },
  ];
  return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
}

export { confirmSheet };
