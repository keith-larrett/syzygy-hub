// Clock and time entry sheets: start or switch the clock, add or edit an entry.
// The big Start button is the only thing that starts billing, so a mis-tap never does (spec 7, Clock).
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as clock from '../data/clock.js';
import { localDate, minuteOfDay, atMinute, isRunning, entryMinutes, duration, overlapping, makeRoom, clockStartProblem, startQuarters, moveStart } from '../lib/time.js';
import { hours, clientShort, parseHours, HOURS_LIKE } from '../lib/format.js';
import { pickableJobs } from './stock-sheets.js';
import { openSheet, confirmSheet } from './sheet.js';
import { isDone } from '../lib/job-lists.js';
import { offered, liveParts } from '../lib/activities.js';

function jobLabel(j) {
  const c = store.client(j.clientId);
  return c ? `${clientShort(c)} · ${j.name}` : j.name;
}

/** Last phase clocked on a job, so the picker opens on the phase you're in. */
function lastPhase(jobId) {
  const e = store.entriesForJob(jobId).filter((t) => t.phase != null)[0];
  return e ? e.phase : null;
}

/** The job's tasks to put time on: those in the chosen phase, or all of them. Finished ones only when fixing past time. */
export function taskChoices({ jobId, phase, taskId }, withDone = false) {
  return jobId ? store.tasksForJob(jobId).filter((t) => t.id === taskId || (!t.carriedTo && (withDone || !t.done) && (phase == null || t.phase === phase))) : [];
}

/**
 * Job / phase / task / activity picker. `s` holds { jobId, phase, taskId, overhead, partId, aboutJobId } and is changed in place.
 * `allJobs` lists closed jobs too (for fixing past entries).
 */
function targetPicker(s, { allJobs = false, onChange = () => {} } = {}) {
  const box = h('div', { style: { display: 'grid', gap: '14px' } });
  const draw = () => {
    clear(box);
    const kind = s.jobId ? 'job' : 'overhead';
    box.append(h('div.seg', { role: 'tablist', 'aria-label': 'Job or activity' },
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(kind === 'job'), onclick: () => { if (!s.jobId) { s.taskId = null; s.jobId = pickableJobs()[0]?.id || null; s.phase = s.jobId ? lastPhase(s.jobId) : null; } draw(); onChange(); } }, 'Job'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(kind === 'overhead'), onclick: () => { s.jobId = null; s.phase = null; s.taskId = null; s.overhead ||= clock.usualActivity(); draw(); onChange(); } }, 'Activity')));

    if (kind === 'job') {
      const list = pickableJobs();
      const shown = list.slice(0, 6);
      if (s.jobId && !shown.some((j) => j.id === s.jobId)) { const j = store.job(s.jobId); if (j) shown.unshift(j); }
      const others = (allJobs ? store.jobs().sort((a, b) => (b.endDate || b.startDate || '').localeCompare(a.endDate || a.startDate || '')) : list).filter((j) => !shown.includes(j));
      box.append(h('div.chips', { role: 'radiogroup', 'aria-label': 'Job' },
        shown.map((j) => {
          const on = j.id === s.jobId;
          return h('button.filter.job-chip', { type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-pressed': String(on), onclick: () => { s.jobId = j.id; s.phase = lastPhase(j.id); s.taskId = null; draw(); onChange(); } }, on ? icon('check', { size: 16 }) : null, jobLabel(j));
        }),
        others.length ? h('select.input', { 'aria-label': 'Other jobs', style: { width: 'auto', minHeight: '44px', maxWidth: '100%' }, onchange: (e) => { if (e.target.value) { s.jobId = e.target.value; s.phase = lastPhase(s.jobId); s.taskId = null; draw(); onChange(); } } },
          h('option', { value: '' }, 'Other job…'), others.map((j) => h('option', { value: j.id }, jobLabel(j)))) : null));
      const job = store.job(s.jobId);
      const phases = (job?.phases || []).filter((p) => p.on !== false);
      if (phases.length) {
        box.append(h('label.field', 'Phase',
          h('select.input', { onchange: (e) => { s.phase = e.target.value === '' ? null : Number(e.target.value); if (s.taskId && store.task(s.taskId)?.phase !== s.phase) s.taskId = null; draw(); onChange(); } },
            h('option', { value: '', selected: s.phase == null }, 'No phase'),
            phases.map((p) => h('option', { value: p.n, selected: p.n === s.phase }, `${p.n} · ${p.name}${p.billable === false ? ' (not billed)' : ''}`)))));
      }
      const tasks = taskChoices(s, allJobs);
      if (tasks.length) {
        box.append(h('label.field', 'Task (optional)',
          h('select.input', { onchange: (e) => {
            s.taskId = e.target.value || null;
            const t = s.taskId && store.task(s.taskId);
            if (t && t.phase != null) s.phase = t.phase;
            draw(); onChange();
          } },
            h('option', { value: '', selected: !s.taskId }, 'No particular task'),
            tasks.map((t) => h('option', { value: t.id, selected: t.id === s.taskId }, t.done ? `${t.title} (done)` : t.title)))));
      }
    } else {
      const cats = offered(store.activities(), { tracked: true, keep: s.overhead });
      box.append(h('div.chips', { role: 'radiogroup', 'aria-label': 'Activity' }, cats.map((c) => {
        const on = c.id === s.overhead;
        return h('button.filter.job-chip', { type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-pressed': String(on), onclick: () => { if (s.overhead !== c.id) s.partId = null; s.overhead = c.id; draw(); onChange(); } },
          h(`span.cat-dot.cat-${c.cat || 'admin'}`), c.name);
      })));
      const parts = liveParts(store.activity(s.overhead), s.partId);
      if (parts.length) {
        box.append(h('label.field', 'Sub-category',
          h('select.input', { onchange: (e) => { s.partId = e.target.value || null; onChange(); } },
            h('option', { value: '', selected: !s.partId }, 'Not given'),
            parts.map((x) => h('option', { value: x.id, selected: x.id === s.partId }, x.name)))));
      }
      const leads = store.jobs().filter((j) => !isDone(j) || j.id === s.aboutJobId);
      box.append(h('label.field', 'Lead and design for a job (optional)',
        h('select.input', { onchange: (e) => { s.aboutJobId = e.target.value || null; onChange(); } },
          h('option', { value: '' }, 'Not for a particular job'),
          leads.map((j) => h('option', { value: j.id, selected: j.id === s.aboutJobId }, jobLabel(j)))),
        h('span.hint', 'Counts as Lead and design (phase 0) on that job. Overhead, never billed.')));
    }
  };
  draw();
  return box;
}

const timeInput = (min) => h('input.input.num', { type: 'time', step: 300, value: min == null ? '' : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, style: { textAlign: 'left' } });
const readTime = (el) => { const m = el.value.match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const atText = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function entriesNear(start, end, exceptIds) {
  const near = [localDate(new Date(start)), localDate(new Date(end))];
  return [...new Set(near)].flatMap((d) => store.entriesOn(d)).filter((t) => !exceptIds.includes(t.id));
}

/** Says which other time an entry would share, since those minutes count twice. It never stops a save. */
function overlapText(start, end, exceptIds = []) {
  const list = overlapping(entriesNear(start, end, exceptIds), start, end);
  if (!list.length) return '';
  const t = list[0];
  return `Overlaps ${clock.targetLabel(t)}, ${atText(t.start)} to ${t.end ? atText(t.end) : 'now'}${list.length > 1 ? `, and ${list.length - 1} more` : ''}. Those minutes count twice unless you change one.`;
}

/**
 * Before saving start..end: if you were already on the clock then, offer to adjust that other time, as TSheets
 * did. Resolves to the changes to save along with it ([] when nothing overlaps or both times are to stay), or
 * null when the question is closed, which means don't save yet.
 */
export function askRoom(start, end, exceptIds = []) {
  const { changes, left } = makeRoom(entriesNear(start, end, exceptIds), start, end);
  if (!changes.length) return Promise.resolve([]);
  const range = (t) => `${atText(t.start)} to ${t.end ? atText(t.end) : 'now'}`;
  const one = changes.length === 1 ? changes[0] : null;
  return new Promise((resolve) => {
    let answer = null;
    const done = (x) => () => { answer = x; close(); };
    const { close } = openSheet({
      title: one && one.patch.end ? `You were already on the clock at ${atText(start)}` : 'You were already on the clock',
      body: h('div', { style: { display: 'grid', gap: '16px' } },
        h('p', { style: { margin: 0 } }, one ? 'Adjust the other time, so those minutes don\'t count twice?' : 'Adjust the other times, so those minutes don\'t count twice?'),
        changes.map(({ entry, patch }) => {
          const next = { ...entry, ...patch };
          return h('div', h('strong', `${clock.targetLabel(entry)}${entry.phase != null ? ` · ${clock.phaseLabel(entry)}` : ''}`),
            h('div.muted', `Now ${range(entry)}, ${duration(entryMinutes(entry))}`),
            h('div', `Becomes ${range(next)}, ${duration(entryMinutes(next))}`));
        }),
        left.length ? h('p.time-warn', `${left.map((t) => `${clock.targetLabel(t)}, ${range(t)}`).join('; ')} also overlaps and stays as it is.`) : null),
      actions: [
        h('button.btn', { type: 'button', onclick: done([]) }, 'Keep the overlap'),
        h('button.btn.primary', { type: 'button', onclick: done(changes) }, !one ? 'Adjust them' : one.patch.end ? `End it at ${atText(one.patch.end)}` : `Start it at ${atText(one.patch.start)}`),
      ],
      onClose: () => resolve(answer),
    });
  });
}

/** Start the clock, or switch it to something else. */
export function openClockSheet({ jobId = null, phase = null, taskId = null, overhead = null, partId = null } = {}) {
  const r = store.running();
  const lastJob = store.timeEntries().filter((t) => t.jobId && !isDone(store.job(t.jobId))).sort((a, b) => (b.start || '').localeCompare(a.start || ''))[0]?.jobId;
  const s = { jobId: overhead ? null : (jobId || lastJob || pickableJobs()[0]?.id || null), phase, taskId, overhead: overhead || clock.usualActivity(), partId, aboutJobId: null };
  if (s.jobId && s.phase == null) s.phase = lastPhase(s.jobId);
  const note = h('input.input', { placeholder: 'What are you doing? (optional)', 'aria-label': 'Note' });
  // Blank starts now. An earlier time is for work that began before the clock did.
  const since = timeInput(null);
  const warn = h('p.time-warn', { role: 'status' });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const startIso = () => { const m = readTime(since); return m == null ? null : atMinute(localDate(), m); };
  const check = () => {
    const at = startIso();
    const bad = at && clockStartProblem(at, { after: r?.start });
    err.textContent = bad === 'future' ? 'That time is later than now' : bad === 'before' ? `The clock running now started at ${atText(r.start)}. Give a later time.` : '';
    warn.textContent = at && !bad ? overlapText(at, new Date().toISOString(), r ? [r.id] : []) : '';
    return !bad;
  };
  since.addEventListener('input', check);
  const offline = h('span.chip.st-warn', { hidden: navigator.onLine }, icon('cloudOff'), 'Offline · saves here');
  const go = h('button.btn.primary.lg.clock-go', { type: 'button', style: { width: '100%' }, onclick: async () => {
    if (!check()) { since.focus(); return; }
    const at = startIso();
    const room = at ? await askRoom(at, new Date().toISOString(), r ? [r.id] : []) : [];
    if (!room) return;
    clock.start({ ...s, note: note.value.trim(), ...(at ? { at } : {}) }, room);
    close();
  } }, icon('play', { size: 20 }), r ? 'Switch and keep timing' : 'Start clock');
  const { close } = openSheet({
    title: r ? 'Switch the clock' : 'Start the clock',
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      r ? h('p.muted', { style: { margin: 0 } }, `Running now: ${clock.targetLabel(r)}${r.phase != null ? ` · ${clock.phaseLabel(r)}` : ''}, ${duration(entryMinutes(r))}. Switching stops it and starts the new one.`) : null,
      targetPicker(s),
      h('label.field', 'Started at (optional)', h('div.time-since', since),
        h('span.hint', r ? 'Leave blank for now. An earlier time also stops the clock running now at that time.' : 'Leave blank for now, or give an earlier time if you forgot the clock.')),
      warn, note, offline, err),
    actions: [go],
  });
}

/** What the running clock is doing: change its start time, job or note, switch, stop. */
export function openRunningSheet() {
  const r = store.running();
  if (!r) { openClockSheet(); return; }
  const s = { jobId: r.jobId, phase: r.phase, taskId: r.taskId || null, overhead: r.overhead || clock.usualActivity(), partId: r.partId || null, aboutJobId: r.aboutJobId || null };
  const note = h('input.input', { value: r.note || '', placeholder: 'Note', 'aria-label': 'Note' });
  const was = minuteOfDay(r.start);
  const startEl = timeInput(was);
  const total = h('span.num.muted');
  const warn = h('p.time-warn', { role: 'status' });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  // The clock keeps its exact start, seconds and all, unless the time shown is changed.
  const startIso = () => { const m = readTime(startEl); return m == null ? null : m === was ? r.start : atMinute(r.date, m); };
  const check = () => {
    const at = startIso();
    err.textContent = !at ? 'Give the time it started' : clockStartProblem(at) ? 'That time is later than now' : '';
    const ok = !err.textContent;
    total.textContent = ok ? `${duration(entryMinutes({ ...r, start: at }))} so far` : '';
    warn.textContent = ok ? overlapText(at, new Date().toISOString(), [r.id]) : '';
    return ok;
  };
  startEl.addEventListener('input', check);
  check();
  const startPatch = () => { const at = startIso(); return at === r.start ? {} : { start: at }; };
  const patch = () => ({ ...startPatch(), jobId: s.jobId, phase: s.jobId ? s.phase : null, taskId: s.taskId || null, overhead: s.jobId ? null : s.overhead, partId: s.jobId ? null : s.partId, aboutJobId: s.jobId ? null : s.aboutJobId, note: note.value.trim() });
  /**
   * Run `fn(room)` if the start time is good and this clock is still the one running (another device may have
   * stopped it). Asks first about any time it overlaps, unless `ask()` says there's no need.
   */
  const act = (fn, ask = () => true) => async () => {
    if (!check()) { startEl.focus(); return; }
    const room = ask() ? await askRoom(startIso(), new Date().toISOString(), [r.id]) : [];
    if (!room) return;
    if (store.running()?.id !== r.id) { err.textContent = 'This clock was stopped somewhere else. Change its times on the Time screen.'; return; }
    fn(room);
  };
  const { close } = openSheet({
    title: 'Clock running',
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      h('label.field', r.date === localDate() ? 'Started at' : `Started at, on ${new Date(`${r.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`,
        h('div.time-since', startEl, total),
        h('span.hint', 'Forgot to start the clock? Change the time here.')),
      err, warn,
      targetPicker(s), note),
    actions: [
      // Switch is about what comes next, so of the changes here it only keeps the start time.
      h('button.btn', { type: 'button', onclick: act((room) => { const p = startPatch(); if (p.start) clock.retarget(r.id, p, room); close(); openClockSheet(); }, () => !!startPatch().start) }, icon('switch', { size: 18 }), 'Switch'),
      h('button.btn', { type: 'button', onclick: act((room) => { clock.retarget(r.id, patch(), room); close(); }) }, 'Save changes'),
      h('button.btn.primary.clock-stop', { type: 'button', onclick: act((room) => { clock.stop(patch(), room); close(); }) }, icon('stop', { size: 18 }), 'Stop'),
    ],
  });
}

// A time typed but not saved yet, kept here because the screen behind it redraws every minute.
let startDraft = null;

/**
 * The running clock's start, changed without opening Edit clock. The box opens on the quarter hour he'd log
 * (2:17 as 2:15), so that takes one tap, and any other time can be typed over it.
 */
export function startRow(r) {
  const was = minuteOfDay(r.start);
  if (startDraft && (startDraft.id !== r.id || startDraft.start !== r.start)) startDraft = null;
  const near = startQuarters(r.start).at(-1);
  const box = timeInput(startDraft ? startDraft.min : near ? minuteOfDay(near) : was);
  box.setAttribute('aria-label', 'Change the start to');
  const err = h('p.err', { role: 'alert' });
  const btn = h('button.btn', { type: 'submit' }, icon('time', { size: 18 }), 'Change');
  const check = () => { const m = readTime(box); btn.disabled = m == null || m === was; };
  box.addEventListener('input', () => { startDraft = { id: r.id, start: r.start, min: readTime(box) }; err.textContent = ''; check(); });
  check();
  const save = async (e) => {
    e.preventDefault();
    const m = readTime(box);
    if (m == null || m === was) return;
    const at = atMinute(r.date, m);
    if (clockStartProblem(at)) { err.textContent = 'That time is later than now'; return; }
    const room = await startRoom(r, at);
    if (!room) return;
    if (room.covers) { err.textContent = `That covers all of ${clock.targetLabel(room.covers)}, ${atText(room.covers.start)} to ${room.covers.end ? atText(room.covers.end) : 'now'}. Change that time first.`; return; }
    if (store.running()?.id !== r.id) { err.textContent = 'This clock was stopped somewhere else.'; return; }
    startDraft = null;
    box.blur(); // the screen isn't redrawn while a box has the focus
    clock.retarget(r.id, { start: at }, room);
  };
  return h('form.start-row', { onsubmit: save, novalidate: true }, h('span.muted', `Started ${atText(r.start)}, change to`), h('span.start-set', box, btn), err);
}

/**
 * Changes to other times that go with a new start for clock `r`. A nudge of under 15 minutes moves the switch
 * before it along without asking; any other overlap asks. Null means don't save; { covers } is an entry it
 * would swallow whole.
 */
async function startRoom(r, at) {
  const now = new Date().toISOString();
  const entries = entriesNear(at, now, [r.id]);
  const earlier = Date.parse(at) < Date.parse(r.start);
  const nudge = Math.abs(Date.parse(at) - Date.parse(r.start)) < 15 * 60000 ? moveStart(entries, r, at) : null;
  const others = entries.filter((t) => t.id !== nudge?.prevId);
  // Only the minutes added to this clock matter: an overlap he kept before isn't asked about again.
  const hit = earlier ? overlapping(others, at, r.start) : [];
  const room = nudge?.room || [];
  if (!hit.length) return room;
  const covers = makeRoom(hit, at, now).left[0];
  if (covers) return { covers };
  const more = await askRoom(at, now, [r.id, ...others.filter((t) => !hit.includes(t)).map((t) => t.id), nudge?.prevId]);
  return more && [...room, ...more];
}

/** Add or edit a time entry. */
export function openEntrySheet({ id = null, date = null, jobId = null, phase = null, taskId = null, overhead = null, partId = null, startMin = null, endMin = null } = {}) {
  const t = id ? store.timeEntry(id) : null;
  if (t && isRunning(t)) { openRunningSheet(); return; }
  const s = t
    ? { jobId: t.jobId || null, phase: t.phase ?? null, taskId: t.taskId || null, overhead: t.overhead || clock.usualActivity(), partId: t.partId || null, aboutJobId: t.aboutJobId || null }
    : { jobId: overhead ? null : (jobId || pickableJobs()[0]?.id || null), phase, taskId, overhead: overhead || clock.usualActivity(), partId, aboutJobId: null };
  if (!t && s.jobId && !s.taskId && s.phase == null) s.phase = lastPhase(s.jobId);
  const day = h('input.input.num', { type: 'date', value: t?.date || date || localDate(), style: { textAlign: 'left' } });
  const startEl = timeInput(t?.start ? minuteOfDay(t.start) : startMin);
  const endEl = timeInput(t?.end ? minuteOfDay(t.end) : endMin);
  const hrs = h('input.input.num', { placeholder: '1h45m', value: t ? hours(t.minutes ?? entryMinutes(t)) : '', style: { maxWidth: '120px' } });
  const note = h('textarea.input', { rows: 3, 'aria-label': 'Note' }, t?.note || '');
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  // Hours typed over a start and end: the start stays and the end follows.
  let typed = false;
  hrs.addEventListener('input', () => {
    typed = true;
    const m = parseHours(hrs.value); const a = readTime(startEl);
    if (m && a != null && a + m < 1440) endEl.value = `${String(Math.floor((a + m) / 60)).padStart(2, '0')}:${String((a + m) % 60).padStart(2, '0')}`;
  });
  const sync = () => { typed = false; const a = readTime(startEl); const b = readTime(endEl); if (a != null && b != null && b > a) hrs.value = hours(b - a); };
  startEl.addEventListener('change', sync); endEl.addEventListener('change', sync);
  const warn = h('p.time-warn', { role: 'status' });
  const checkOverlap = () => {
    const a = readTime(startEl); const b = readTime(endEl);
    warn.textContent = a != null && b != null && b > a && /^\d{4}-\d{2}-\d{2}$/.test(day.value) ? overlapText(atMinute(day.value, a), atMinute(day.value, b), id ? [id] : []) : '';
  };
  for (const el of [day, startEl, endEl, hrs]) { el.addEventListener('input', checkOverlap); el.addEventListener('change', checkOverlap); }
  checkOverlap();

  const save = async () => {
    const a = readTime(startEl); const b = readTime(endEl);
    const d = day.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { err.textContent = 'Pick a day'; return; }
    if (!s.jobId && !s.overhead) { err.textContent = 'Pick a job or an activity'; return; }
    let data;
    if (!typed && a != null && b != null) {
      if (b <= a) { err.textContent = 'The end must be after the start'; return; }
      data = { date: d, start: atMinute(d, a), end: atMinute(d, b), minutes: b - a };
    } else {
      const m = parseHours(hrs.value);
      if (Number.isNaN(m)) { err.textContent = `Can't read the hours. Type them ${HOURS_LIKE}.`; hrs.focus(); return; }
      if (!m) { err.textContent = 'Give a start and end, or the hours'; return; }
      if (m > 1440) { err.textContent = `That's ${duration(m)}, more than a day. For minutes, add an m, like 45m.`; hrs.focus(); return; }
      data = { date: d, start: a == null ? null : atMinute(d, a), end: a == null ? null : atMinute(d, a + m), minutes: m };
    }
    Object.assign(data, {
      jobId: s.jobId, phase: s.jobId ? s.phase : null, taskId: s.taskId || null, overhead: s.jobId ? null : s.overhead, partId: s.jobId ? null : s.partId,
      aboutJobId: s.jobId ? null : s.aboutJobId, note: note.value.trim(), phaseGuessed: false,
    });
    // Only when the times are new: a changed note or phase on an old entry shouldn't ask.
    const moved = data.start && (!t?.start || !t.end || data.date !== t.date || minuteOfDay(data.start) !== minuteOfDay(t.start) || minuteOfDay(data.end) !== minuteOfDay(t.end));
    const room = moved ? await askRoom(data.start, data.end, id ? [id] : []) : [];
    if (!room) return;
    if (t) clock.saveEntry(id, data, room); else clock.addEntry(data, room);
    close();
  };

  const { close } = openSheet({
    title: t ? 'Edit time' : 'Add time',
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      targetPicker(s, { allJobs: true }),
      h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'end' } },
        h('label.field', 'Day', day), h('label.field', 'Start', startEl), h('label.field', 'End', endEl), h('label.field', 'Hours', hrs)),
      warn,
      t?.phaseGuessed ? h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'The phase was guessed from the TSheets note. Saving confirms it.') : null,
      h('label.field', 'Note', note), err),
    actions: [
      t ? h('button.btn.ghost.danger', { type: 'button', style: { marginRight: 'auto' }, onclick: async () => {
        close();
        if (await confirmSheet({ title: 'Delete this time?', message: 'You can undo for a few seconds afterwards.' })) clock.deleteEntry(id);
      } }, icon('trash', { size: 18 }), 'Delete') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: save }, t ? 'Save' : 'Add time'),
    ].filter(Boolean),
  });
}
