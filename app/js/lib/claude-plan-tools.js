// Ask Claude's tools for deliveries, tasks and the calendar. Joined onto the others in claude-tools.js.
// Pure like those: no DOM, no writes. `db` is the store's reads plus the planner's (see planDb in
// data/claude.js), so what Claude sees and may propose follows the same rules as the screens.
//
// Lengths are minutes here and times of day are "HH:MM", because that's how a calendar is talked about.
import { CARRIERS, detectCarrier, carrierText, matches, unloadStart } from './deliveries.js';
import { REPEATS, DAY, blockSpan, clockLabelAmPm, hhmm, isWorkDay, doneIn, layoutTasks, span, taskSlot, toHHMM } from './plan.js';
import { REPEAT_KINDS, MAX_DAYS, repeatChoices, repeatDates, repeatEnd, repeatText } from './repeat.js';
import { PRIORITIES, deadline, onTodo, priorityOf } from './todo.js';
import { activityLabel, liveParts, offered } from './activities.js';
import { BOOKED_STATUSES, isDone, statusLabel } from './job-lists.js';
import { addDays, localDate } from './time.js';

const str = { type: 'string' };
const num = { type: 'number' };
const bool = { type: 'boolean' };
const day = (description) => ({ type: 'string', description: `YYYY-MM-DD${description ? `. ${description}` : ''}` });
const clock = (description) => ({ type: 'string', description: `24-hour "HH:MM"${description ? `. ${description}` : ''}` });

export const PLAN_PROMPT = `Deliveries, tasks and the calendar:
- Deliveries are packages and drop-offs on their way (the Deliveries card on Today). Tasks belong to a job and one of its phases, or to no job: then a task is on To-Do (priorities 1 to 4, 4 is normal) or is an idea waiting in one of the idea lists. Time blocks are the calendar: a block is for a job, for an activity (the overhead categories: Email and Admin, Lunch...), or for one task.
- For these tools lengths are in minutes and times of day are 24-hour "HH:MM". Say times to Keith as "8:30 am".
- Each message from Keith starts with the date and time now. Work out "Friday" or "next week" from it, and mind the year around New Year.
- Look first: find_deliveries, find_tasks or calendar before proposing, so nothing is added twice and a block goes where there's room. If something is already there, say so instead.
- You can't open web pages or tracking links, so you never know a parcel's contents, status or expected day from one. Take the tracking number out of the link. If Keith hasn't said which day to expect a delivery, ask him before proposing; never guess the day. One question covers the lot when several came together.
- Several tracking numbers are several deliveries on one card, named so he can tell them apart ("Hafele order, box 1 of 5"). Only set aside time to unload if he asks for it; once is enough for boxes that come together.
- A deadline (due) on a task without a job is a real one. Only give it if Keith did. To put a task at a time, propose a time block.
- Each time block is its own card. Don't choose the day, time or length of a block without a basis: use what Keith said, or free time from the calendar tool when he asks you to find some, and say why you picked it.
- You can add these things but not change, move, finish or delete ones that exist. Say where Keith can: the Deliveries card, Tasks or the Calendar.`;

export const PLAN_READ_TOOLS = [
  { name: 'find_deliveries', description: 'Deliveries still to come (late ones first) or those that came: what it is, expected day, carrier, who it is from, tracking number, job, order and time set aside to unload.', input_schema: { type: 'object', properties: {
    text: { type: 'string', description: 'Words in the description, sender, carrier, tracking number or notes. All must match.' },
    show: { type: 'string', enum: ['open', 'delivered', 'all'], description: 'open (default): not delivered yet' },
    from: day('Expected or delivered on or after'), to: day(), limit: num,
  } } },
  { name: 'find_tasks', description: 'Tasks still to do: a job\'s tasks by phase, To-Do, and ideas in lists, with priority, deadline, estimate and when each is on the calendar. A job task without a taskId is only listed on the job so far. With completedSince, finished tasks instead.', input_schema: { type: 'object', properties: {
    text: { type: 'string', description: 'Words in the task, job, client or list. All must match.' },
    where: { type: 'string', enum: ['all', 'jobs', 'todo', 'ideas'], description: 'Default all' },
    jobId: str, listId: { type: 'string', description: 'An idea list from hub_overview' },
    dueBy: day('Only tasks with a deadline on or before this day'),
    completedSince: day('Finished on or after this day'),
    limit: num,
  } } },
  { name: 'calendar', description: 'The time blocks on each day in a range (up to 31 days), with the tasks in them, and the free time left in the working day. Free time today starts from now.', input_schema: { type: 'object', properties: { from: day(), to: day('Leave out for one day') }, required: ['from'] } },
];

export const PLAN_PROPOSE_TOOLS = [
  { name: 'propose_deliveries', description: 'Propose adding one or more deliveries, as one card. Ask Keith for the expected day if he has not given it.', input_schema: { type: 'object', properties: {
    deliveries: { type: 'array', items: { type: 'object', properties: {
      what: { type: 'string', description: 'What is coming, short, e.g. "Hafele order, box 1 of 5"' },
      date: day('The day Keith expects it. Never guessed.'),
      tracking: { type: 'string', description: 'The tracking number only, not the link' },
      carrier: { type: 'string', enum: CARRIERS.map((c) => c.id), description: `${CARRIERS.map((c) => `${c.id} = ${c.name}`).join(', ')}. Left out, it is read from the tracking number.` },
      from: { type: 'string', description: 'Who it was ordered from, or the local merchant bringing it' },
      window: { type: 'string', description: 'Time window as text, e.g. "8 to 10 am"' },
      notes: str,
      jobId: { type: 'string', description: 'The job it is for, if any' },
      poId: { type: 'string', description: 'The open purchase order it belongs to, if any (purchase_orders)' },
      unload: { type: 'object', description: 'Set aside time on the calendar that day to unload it. Overhead, never billed.', properties: { minutes: num, start: clock('Leave out for the first free time from 8:00') }, required: ['minutes'] },
    }, required: ['what', 'date'] } },
  }, required: ['deliveries'] } },
  { name: 'propose_tasks', description: 'Propose adding one or more tasks, as one card. Each goes to a job (jobId, and phase when it is clear), to an idea list (listId), or, with neither, to To-Do.', input_schema: { type: 'object', properties: {
    tasks: { type: 'array', items: { type: 'object', properties: {
      title: str,
      jobId: str, phase: { type: 'number', description: 'Phase number (n) on that job, from job_detail' },
      listId: { type: 'string', description: 'An idea list from hub_overview' },
      todo: { type: 'boolean', description: 'With listId: true puts it on To-Do now, false (default) leaves it an idea' },
      priority: { type: 'number', description: '1 (urgent) to 4 (normal, default)' },
      due: day('A real deadline, only if Keith gave one'),
      minutes: { type: 'number', description: 'Estimate' },
      repeat: { type: 'string', enum: REPEATS.map((r) => r.id).filter(Boolean) },
      notes: str,
    }, required: ['title'] } },
  }, required: ['tasks'] } },
  { name: 'propose_time_block', description: 'Propose one time block on the calendar. It is for a job (jobId and phase, up to two tasks of that phase), for an activity (any number of tasks from any jobs or To-Do), or, with neither, for exactly one task, which can be new (e.g. an appointment). Call it once for each block.', input_schema: { type: 'object', properties: {
    date: day(), start: clock(), minutes: { type: 'number', description: 'Length of the block' },
    jobId: { type: 'string', description: 'A job that is Scheduled - Design, Scheduled - Production or In Progress' },
    phase: { type: 'number', description: 'Phase number (n) on that job' },
    activity: { type: 'string', description: 'Activity id or name from hub_overview overheadCategories' },
    subCategory: { type: 'string', description: 'One of that activity\'s parts, by name' },
    tasks: { type: 'array', items: { type: 'object', properties: {
      taskId: { type: 'string', description: 'An existing task from find_tasks' },
      title: { type: 'string', description: 'Without a taskId: a task only listed on the job so far, or a new one' },
      jobId: { type: 'string', description: 'For a task given by title in an activity\'s block: its job. Without one it goes on To-Do.' },
      phase: num,
      minutes: { type: 'number', description: 'Time for it inside the block' },
    } } },
    fixed: { type: 'boolean', description: 'A fixed appointment that never moves when the day is pushed later' },
    notes: str,
    repeat: { type: 'object', description: 'For a repeating block. Tasks go on the first day only.', properties: {
      kind: { type: 'string', enum: REPEAT_KINDS.map((k) => k.id).filter(Boolean), description: 'weekdays = Monday to Friday, monthly = same date, monthweek = same weekday of the month (first Friday), monthlast = last such weekday, days = the ones in `days`' },
      days: { type: 'array', items: { type: 'string', enum: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] } },
      until: day('Last day. Left out: the end of the quarter, or about 12 times for a monthly one'),
    }, required: ['kind'] },
  }, required: ['date', 'start', 'minutes'] } },
];

// ---------- helpers ----------
const lc = (v) => String(v ?? '').trim().toLowerCase();
const text = (v) => String(v ?? '').trim();
const hit = (fields, t) => { const hay = fields.map(lc).join(' '); return lc(t).split(/\s+/).filter(Boolean).every((w) => hay.includes(w)); };
const upTo = (n, d, max) => Math.min(max, Math.max(1, Number(n) || d));
const nowParts = (now) => { const d = new Date(now); return { today: localDate(d), minute: d.getHours() * 60 + d.getMinutes() }; };
const dayText = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const timeText = (a, b) => `${clockLabelAmPm(a)} to ${clockLabelAmPm(b)}`;
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
const list = (v, what) => { if (!Array.isArray(v) || !v.length) throw new Error(`${what} must list at least one`); return v; };
const needDay = (v, what) => { if (!isDay(v)) throw new Error(`${what} needs a real date as YYYY-MM-DD`); return v; };
const needJob = (db, id) => { const j = db.job(id); if (!j) throw new Error(`No job with id ${id}. Use find_jobs.`); return j; };
const needPhase = (j, n) => {
  const p = (j.phases || []).find((x) => x.n === Number(n) && x.on !== false);
  if (!p) throw new Error(`${j.name} has no phase ${n} in use. Its phases: ${(j.phases || []).filter((x) => x.on !== false).map((x) => `${x.n} ${x.name}`).join(', ') || 'none'}.`);
  return p;
};
const needMinutes = (v, what, max = DAY) => { const m = Math.round(Number(v)); if (!(m >= 5 && m <= max)) throw new Error(`${what} must be between 5 and ${max} minutes`); return m; };
const needTime = (v) => { const a = /^\d{1,2}:\d{2}$/.test(v || '') ? hhmm(v) : null; if (a == null || a >= DAY || a % 60 > 59 || Number(v.split(':')[1]) > 59) throw new Error('start must be a 24-hour time like "13:30"'); return a; };
const bare = (t) => text(t).replace(/[\s-]/g, '').toUpperCase();
const busyOn = (db, date) => db.blocksOn(date).filter((b) => !b.allDay && !b.readOnly).map((b) => ({ title: b.title || 'a block', ...blockSpan(b) }));
const clashes = (busy, a, b) => busy.filter((x) => x.a < b && a < x.b);
const clashText = (found) => found.map((x) => `${x.title} (${timeText(x.a, x.b)})`).join(', ');

/** A task's place on the calendar from today on: ["2027-01-04 09:00, 60 minutes"]. */
const planned = (db, t, today) => db.sittings(t).filter((x) => x.date >= today && !x.done).map((x) => (x.block.allDay ? x.date : `${x.date} ${toHHMM(x.a)}, ${x.minutes} minutes`));

function taskRow(db, t, today) {
  const when = planned(db, t, today);
  return {
    taskId: t.id, title: t.title,
    ...(t.jobId ? { job: db.jobName(t.jobId), jobId: t.jobId, phase: t.phase ?? null } : { where: onTodo(t) ? 'To-Do' : 'idea', list: t.projectId ? db.ownerLabel(t) : undefined }),
    priority: priorityOf(t) < 4 ? priorityOf(t) : undefined, due: deadline(t) || undefined, minutes: t.estMinutes || undefined,
    repeats: t.repeat || undefined, onCalendar: when.length ? when : undefined, notes: t.notes ? String(t.notes).slice(0, 300) : undefined,
  };
}

// ---------- read tools ----------
export const PLAN_READERS = {
  find_deliveries(db, q = {}, now) {
    const { today } = nowParts(now);
    const show = q.show || 'open';
    let rows = db.deliveries().filter((d) => show === 'all' || !!d.done === (show === 'delivered'));
    if (q.text) rows = rows.filter((d) => matches(d, q.text, [d.jobId ? db.jobName(d.jobId) : '', db.purchaseOrder(d.poId)?.number]));
    if (q.from) rows = rows.filter((d) => db.deliveryDay(d) >= q.from);
    if (q.to) rows = rows.filter((d) => db.deliveryDay(d) <= q.to);
    rows.sort((a, b) => (show === 'open' ? 1 : -1) * db.deliveryDay(a).localeCompare(db.deliveryDay(b)));
    return { total: rows.length, deliveries: rows.slice(0, upTo(q.limit, 40, 100)).map((d) => {
      const blk = db.block(d.blockId);
      const on = db.deliveryDay(d);
      return {
        what: d.what, ...(d.done ? { delivered: on } : { expected: on, late: on < today || undefined }), by: carrierText(d) || undefined, tracking: d.tracking || undefined, window: d.window || undefined,
        job: d.jobId ? db.jobName(d.jobId) : undefined, order: db.purchaseOrder(d.poId)?.number || undefined, notes: d.notes || undefined,
        unloading: blk && !blk.allDay ? `${toHHMM(blockSpan(blk).a)}, ${blockSpan(blk).b - blockSpan(blk).a} minutes` : undefined,
      };
    }) };
  },

  find_tasks(db, q = {}, now) {
    const { today } = nowParts(now);
    const max = upTo(q.limit, 60, 200);
    const job = q.jobId ? needJob(db, q.jobId) : null;
    const where = job ? 'jobs' : q.listId ? 'lists' : q.where || 'all';
    const fits = (title, owner, due) => (!q.text || hit([title, owner], q.text)) && (!q.dueBy || (due && due <= q.dueBy));
    const rows = [];
    if (q.completedSince) {
      for (const t of db.tasks()) {
        const on = t.done && t.doneAt ? localDate(new Date(t.doneAt)) : null;
        if (!on || on < q.completedSince || (job && t.jobId !== job.id) || (q.listId && t.projectId !== q.listId) || (where === 'jobs' && !t.jobId) || (['todo', 'ideas'].includes(where) && t.jobId)) continue;
        const owner = t.jobId ? db.jobName(t.jobId) : t.projectId ? db.ownerLabel(t) : 'To-Do';
        if (fits(t.title, owner, deadline(t))) rows.push({ title: t.title, from: owner, completed: on });
      }
      rows.sort((a, b) => b.completed.localeCompare(a.completed));
      return { total: rows.length, completed: rows.slice(0, max) };
    }
    if (where === 'all' || where === 'jobs') {
      for (const j of job ? [job] : db.jobsWithTasks()) {
        const name = db.jobName(j.id);
        for (const p of db.openTasks(j.id)) for (const i of p.items) {
          const t = i.id && db.task(i.id);
          if (!fits(i.title, name, t?.due)) continue;
          rows.push({ ...(t ? taskRow(db, t, today) : { title: i.title, job: name, jobId: j.id, phase: p.n }), phaseName: p.name });
        }
      }
    }
    if (where !== 'jobs') {
      const mine = db.tasks().filter((t) => !t.jobId && !t.done && !t.carriedTo && (!q.listId || t.projectId === q.listId) && (where !== 'todo' || onTodo(t)) && (where !== 'ideas' || !onTodo(t)) && fits(t.title, t.projectId ? db.ownerLabel(t) : 'To-Do', deadline(t)));
      mine.sort((a, b) => Number(onTodo(b)) - Number(onTodo(a)) || priorityOf(a) - priorityOf(b) || (deadline(a) || '9').localeCompare(deadline(b) || '9'));
      rows.push(...mine.map((t) => taskRow(db, t, today)));
    }
    return { total: rows.length, shown: Math.min(rows.length, max), tasks: rows.slice(0, max) };
  },

  calendar(db, q = {}, now) {
    const { today, minute } = nowParts(now);
    const from = needDay(q.from, 'from');
    const last = q.to ? needDay(q.to, 'to') : from;
    if (last < from) throw new Error('to is before from');
    const s = db.settings();
    const [open, close] = [db.dayStartMin(), db.dayEndMin()];
    const days = [];
    for (let d = from, i = 0; d <= last && i < 31; i++, d = addDays(d, 1)) {
      const work = isWorkDay(d, s.workDays);
      const free = [];
      let t = d === today ? Math.max(open, Math.ceil(minute / 15) * 15) : open;
      for (const x of busyOn(db, d).sort((a, b) => a.a - b.a)) {
        if (Math.min(x.a, close) - t >= 15) free.push([t, Math.min(x.a, close)]);
        t = Math.max(t, x.b);
      }
      if (close - t >= 15) free.push([t, close]);
      days.push({
        date: d, weekday: new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' }), workingDay: work,
        blocks: db.blocksOn(d).map((b) => {
          const sp = blockSpan(b);
          return {
            ...(b.allDay ? { allDay: true } : { start: toHHMM(sp.a), end: toHHMM(sp.b), minutes: sp.b - sp.a }), title: b.title || '',
            job: b.jobId ? db.jobName(b.jobId) : undefined, phase: b.jobId && b.phase != null ? db.phaseName(b.jobId, b.phase) || undefined : undefined, activity: b.jobId ? undefined : db.blockKind(b),
            tasks: b.allDay ? undefined : db.tasksInBlock(b.id).map((x) => { const at = taskSlot(x, sp); return { title: x.title, start: at ? toHHMM(at.a) : undefined, minutes: at ? at.b - at.a : undefined, done: doneIn(x, b) || undefined }; }),
            fixed: b.fixed || undefined, repeats: b.repeat ? repeatText(b.repeat) : undefined, done: db.blockDone(b) || undefined, notes: b.notes ? String(b.notes).slice(0, 300) : undefined, otherCalendar: b.readOnly || undefined,
          };
        }),
        free: d < today ? undefined : free.map(([a, b]) => `${toHHMM(a)} to ${toHHMM(b)}`),
      });
    }
    return { workingHours: `${toHHMM(open)} to ${toHHMM(close)}`, days, cut: days.at(-1).date < last ? 'Only the first 31 days are here.' : undefined };
  },
};

// ---------- proposals ----------
// As in claude-tools.js. `tell`: something Claude should know about the card besides that it was shown.

function deliveryFrom(db, q, k, seen, { today, minute }) {
  const what = text(q.what);
  if (!what) throw new Error(`delivery ${k + 1} needs what`);
  const date = needDay(q.date, `"${what}"`);
  if (date < addDays(today, -30)) throw new Error(`"${what}": ${date} is long past. Today is ${today}, so check the year.`);
  const raw = text(q.tracking);
  if (/[/?=]/.test(raw)) throw new Error(`"${what}": tracking must be the number only, not the link`);
  const n = bare(raw);
  if (n) {
    if (seen.has(n)) throw new Error(`Tracking number ${raw} is listed twice`);
    seen.add(n);
    const old = db.deliveries().find((d) => bare(d.tracking) === n);
    if (old) throw new Error(`Tracking number ${raw} is already on "${old.what}", ${old.done ? 'delivered' : 'expected'} ${dayText(db.deliveryDay(old))}`);
  }
  if (q.jobId) needJob(db, q.jobId);
  const po = q.poId ? db.purchaseOrder(q.poId) : null;
  if (q.poId && !po) throw new Error(`No purchase order with poId ${q.poId}. Use purchase_orders, or leave it out.`);
  if (q.carrier && !CARRIERS.some((c) => c.id === q.carrier)) throw new Error(`carrier must be one of ${CARRIERS.map((c) => c.id).join(', ')}`);
  const fields = { what, date, carrier: q.carrier || detectCarrier(raw) || '', merchant: text(q.from) || po?.supplier || '', tracking: raw, window: text(q.window), notes: text(q.notes), jobId: q.jobId || null, poId: po?.id || null };
  let time = null;
  if (q.unload) {
    if (date < today) throw new Error(`"${what}": that day has passed, so there's no time to set aside`);
    time = { minutes: needMinutes(q.unload.minutes, 'unload.minutes', 600), a: q.unload.start ? needTime(q.unload.start) : null, date, today, minute };
  }
  return { fields, time };
}

function resolveActivity(db, name) {
  const all = offered(db.activities());
  const a = all.find((x) => x.id === name) || all.find((x) => lc(x.name) === lc(name));
  if (!a) throw new Error(`No activity "${name}". They are: ${all.map((x) => x.name).join(', ')}.`);
  return a;
}
function resolvePart(a, name) {
  if (!name) return null;
  const p = liveParts(a).find((x) => x.id === name || lc(x.name) === lc(name));
  if (!p) throw new Error(`${a.name} has no sub-category "${name}". It has: ${liveParts(a).map((x) => x.name).join(', ') || 'none'}.`);
  return p.id;
}

/** One task for a block: { id, title, jobId, phase, isNew }. id is null when it isn't a real task yet. */
function pickTask(db, q, owner) {
  if (q.taskId) {
    const t = db.task(q.taskId);
    if (!t) throw new Error(`No task with id ${q.taskId}. Use find_tasks.`);
    if (t.done || t.carriedTo) throw new Error(`"${t.title}" is ${t.done ? 'already done' : 'carried over to another day'}`);
    return { id: t.id, title: t.title, jobId: t.jobId || null, phase: t.phase ?? null };
  }
  const title = text(q.title);
  if (!title) throw new Error('each task needs a taskId or a title');
  const jobId = owner.jobId || q.jobId || null;
  if (!jobId) {
    const t = db.tasks().find((x) => !x.jobId && !x.done && !x.carriedTo && lc(x.title) === lc(title));
    return t ? { id: t.id, title: t.title, jobId: null, phase: null } : { id: null, title, jobId: null, phase: null, isNew: true };
  }
  const j = needJob(db, jobId);
  const n = owner.phase ?? q.phase ?? null;
  if (n != null) needPhase(j, n);
  for (const p of db.openTasks(jobId)) {
    const i = (n == null || p.n === n) && p.items.find((x) => lc(x.title) === lc(title));
    if (i) return { id: i.id, title: i.title, jobId, phase: p.n };
  }
  if (isDone(j)) throw new Error(`${j.name} is ${statusLabel(j.status)}, so it takes no new tasks`);
  return { id: null, title, jobId, phase: n, isNew: true };
}

function repeatFrom(q, date) {
  if (!q) return null;
  const kinds = repeatChoices(date).map((k) => k.id).filter(Boolean);
  if (!kinds.includes(q.kind)) throw new Error(`repeat.kind for ${date} must be one of ${kinds.join(', ')}`);
  const days = [...new Set((q.days || []).map((d) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(lc(d).slice(0, 3))))].filter((d) => d >= 0);
  if (q.kind === 'days' && !days.length) throw new Error('repeat.days must list the days');
  const until = q.until ? needDay(q.until, 'repeat.until') : repeatEnd(q.kind, date);
  if (until < date) throw new Error('repeat.until is before the first day');
  if (repeatDates({ kind: 'daily', from: date }, until).at(-1) < until) throw new Error(`A repeat can run for up to ${MAX_DAYS} days`);
  const pattern = { kind: q.kind, days, from: date };
  const dates = repeatDates(pattern, until);
  if (!dates.length) throw new Error('None of those days come before the last day');
  return { kind: q.kind, days, until, dates, words: repeatText(pattern) };
}

export const PLAN_BUILDERS = {
  propose_deliveries(db, q, now) {
    const seen = new Set(); const at = nowParts(now); const extra = {};
    const all = list(q.deliveries, 'deliveries').map((d, k) => deliveryFrom(db, d, k, seen, at));
    const busy = (date) => (extra[date] ||= busyOn(db, date));
    const over = [];
    for (const { fields, time } of all) {
      if (!time) continue;
      const day0 = busy(time.date);
      if (time.a == null) time.a = unloadStart(day0, time.date, time.minutes, { dayStart: db.dayStartMin(), dayEnd: db.dayEndMin(), today: time.today, minute: time.minute });
      if (time.a + time.minutes > DAY) throw new Error(`"${fields.what}": the unloading runs past midnight`);
      const found = clashes(day0, time.a, time.a + time.minutes);
      if (found.length) over.push(`Unloading ${fields.what} overlaps ${clashText(found)}.`);
      day0.push({ title: `Unloading ${fields.what}`, a: time.a, b: time.a + time.minutes });
    }
    const past = all.filter((x) => x.fields.date < at.today).length;
    const note = [...over, past ? `${past === 1 ? 'One of these was' : `${past} of these were`} expected before today, so ${past === 1 ? 'it' : 'they'} will show as late.` : ''].filter(Boolean).join(' ');
    return {
      kind: 'deliveries',
      title: all.length === 1 ? `Add a delivery: ${all[0].fields.what}` : `Add ${all.length} deliveries`,
      lines: all.map(({ fields: f, time }) => [all.length > 1 ? f.what : null, `expected ${dayText(f.date)}`, f.window, carrierText(f), f.tracking, f.jobId ? `for ${db.jobName(f.jobId)}` : null, f.poId ? db.purchaseOrder(f.poId).number : null, time ? `unload ${clockLabelAmPm(time.a)}, ${span(time.minutes)} (overhead)` : null, f.notes].filter(Boolean).join(' · ')),
      note, tell: note,
      data: all.map(({ fields, time }) => ({ fields, time: time && { a: time.a, minutes: time.minutes } })),
    };
  },

  propose_tasks(db, q, now) {
    const { today } = nowParts(now);
    const lists = db.lists(); const seen = new Set();
    const data = list(q.tasks, 'tasks').map((t, k) => {
      const title = text(t.title);
      if (!title) throw new Error(`task ${k + 1} needs a title`);
      if (t.jobId && t.listId) throw new Error(`"${title}": give jobId or listId, not both`);
      const j = t.jobId ? needJob(db, t.jobId) : null;
      if (j && isDone(j)) throw new Error(`${j.name} is ${statusLabel(j.status)}, so it takes no new tasks`);
      const phase = j && t.phase != null ? needPhase(j, t.phase).n : null;
      if (!j && t.phase != null) throw new Error(`"${title}": phase needs a jobId`);
      if (t.listId && !lists.some((l) => l.id === t.listId)) throw new Error(`No idea list with id ${t.listId}. They are: ${lists.map((l) => `${l.id} (${l.name})`).join(', ')}.`);
      const priority = t.priority == null ? 4 : Number(t.priority);
      if (!PRIORITIES.includes(priority)) throw new Error('priority must be 1 to 4');
      const due = t.due ? needDay(t.due, `"${title}" due`) : null;
      if (due && due < today) throw new Error(`"${title}": due ${due} has passed. Today is ${today}, so check the year.`);
      if (t.repeat && !REPEATS.some((r) => r.id === t.repeat)) throw new Error(`repeat must be one of ${REPEATS.map((r) => r.id).filter(Boolean).join(', ')}`);
      const key = `${t.jobId || ''}|${phase ?? ''}|${lc(title)}`;
      if (seen.has(key)) throw new Error(`"${title}" is listed twice`);
      seen.add(key);
      const same = j ? db.openTasks(j.id).some((p) => (phase == null || p.n === phase) && p.items.some((i) => lc(i.title) === lc(title)))
        : db.tasks().some((x) => !x.jobId && !x.done && !x.carriedTo && lc(x.title) === lc(title));
      if (same) throw new Error(`"${title}" is already an open task ${j ? `on ${j.name}` : 'without a job'}`);
      return { title, jobId: j?.id || null, projectId: t.listId || null, phase, priority, due, estMinutes: t.minutes ? needMinutes(t.minutes, 'minutes') : null, repeat: t.repeat || '', notes: text(t.notes), ...(j ? {} : { todo: !t.listId || !!t.todo }) };
    });
    const where = (t) => (t.jobId ? [db.jobName(t.jobId), t.phase != null ? db.phaseName(t.jobId, t.phase) : ''].filter(Boolean).join(' · ') : t.todo ? `To-Do${t.projectId ? ` (${db.ownerLabel(t)})` : ''}` : `an idea in ${db.ownerLabel(t)}`);
    return {
      kind: 'tasks',
      title: data.length === 1 ? `Add a task: ${data[0].title}` : `Add ${data.length} tasks`,
      lines: data.map((t) => [data.length > 1 ? t.title : null, where(t), t.priority < 4 ? `P${t.priority}` : null, t.due ? `due ${dayText(t.due)}` : null, t.estMinutes ? span(t.estMinutes) : null, t.repeat ? REPEATS.find((r) => r.id === t.repeat).label.toLowerCase() : null, t.notes].filter(Boolean).join(' · ')),
      note: '', data,
    };
  },

  propose_time_block(db, q, now) {
    const { today, minute } = nowParts(now);
    const date = needDay(q.date, 'date');
    if (date < today) throw new Error(`${date} has passed. Today is ${today}, so check the year.`);
    const a = needTime(q.start);
    const minutes = needMinutes(q.minutes, 'minutes');
    if (a + minutes > DAY) throw new Error('That runs past midnight');
    if (q.jobId && q.activity) throw new Error('A block is for a job or an activity, not both. An activity\'s block can hold a job\'s tasks.');
    const j = q.jobId ? needJob(db, q.jobId) : null;
    if (j && !BOOKED_STATUSES.has(j.status)) throw new Error(`${j.name} is ${statusLabel(j.status)}. Time blocks are for jobs that are Scheduled - Design, Scheduled - Production or In Progress; design work for an estimate goes in a Designs, Estimates and Planning block.`);
    const act = q.activity ? resolveActivity(db, q.activity) : null;
    if (q.subCategory && !act) throw new Error('subCategory needs an activity');
    const partId = act ? resolvePart(act, q.subCategory) : null;
    const asked = q.tasks || [];
    let phase = j ? q.phase ?? db.task(asked[0]?.taskId)?.phase ?? asked[0]?.phase ?? null : null;
    if (phase != null) phase = needPhase(j, phase).n;
    if (j && asked.length && phase == null) throw new Error('Give the phase, so its tasks can go in the block');
    if (j && asked.length > 2) throw new Error('A job\'s block holds up to two tasks. Use another block for the rest.');
    if (!j && !act && asked.length !== 1) throw new Error('Give jobId, activity, or exactly one task the block is for');

    const picks = asked.map((t) => pickTask(db, t, { jobId: j?.id, phase }));
    for (const [i, p] of picks.entries()) {
      if (j && (p.jobId !== j.id || p.phase !== phase)) throw new Error(`"${p.title}" isn't in that phase of ${j.name}. An activity's block can mix jobs and phases.`);
      if (picks.findIndex((x) => (p.id ? x.id === p.id : !x.id && x.jobId === p.jobId && lc(x.title) === lc(p.title))) !== i) throw new Error(`"${p.title}" is listed twice`);
    }
    const alone = !j && !act;
    let slots = null;
    if (!alone && picks.length) {
      const step = db.settings().snapMinutes || 15;
      let room = minutes - asked.reduce((n, t) => n + (t.minutes ? Math.round(t.minutes) : 0), 0);
      const rows = picks.map((p, i) => {
        if (asked[i].minutes) return { len: needMinutes(asked[i].minutes, `minutes for "${p.title}"`) };
        const len = Math.max(step, Math.floor(Math.min(db.nextLength(p.id ? db.task(p.id) : p), room) / step) * step);
        room -= len;
        return { len };
      });
      slots = layoutTasks(minutes, rows);
      if (!slots) throw new Error(`The tasks need ${rows.reduce((n, r) => n + r.len, 0)} minutes and the block is ${minutes}`);
    }
    if (alone && q.repeat) throw new Error('Only a job\'s or an activity\'s block can repeat. A task can repeat by itself (propose_tasks).');
    const repeat = repeatFrom(q.repeat, date);
    const dates = repeat ? repeat.dates : [date];
    const over = dates.map((d) => ({ d, found: clashes(busyOn(db, d), a, a + minutes) })).filter((x) => x.found.length);
    const note = [
      over.length ? `Overlaps ${clashText(over[0].found)}${repeat ? ` on ${dayText(over[0].d)}${over.length > 1 ? `, and something on ${over.length - 1} more of those days` : ''}` : ''}.` : '',
      dates[0] === today && a < minute ? 'That time has already started today.' : '',
    ].filter(Boolean).join(' ');
    const name = j ? j.name : act ? activityLabel(act, partId) : picks[0].title;
    const from = (p) => (p.jobId && !j ? db.jobName(p.jobId, { short: true }) : '');
    return {
      kind: 'block',
      title: `Time block: ${name}`,
      lines: [
        repeat ? `${repeat.words}, ${dates.length} ${dates.length === 1 ? 'day' : 'days'} from ${dayText(dates[0])} to ${dayText(dates.at(-1))}` : dayText(date),
        `${timeText(a, a + minutes)} (${span(minutes)})`,
        j ? [db.jobName(j.id), phase != null ? db.phaseName(j.id, phase) : ''].filter(Boolean).join(' · ') : null,
        ...(alone ? [[from(picks[0]), picks[0].isNew ? `New task${picks[0].jobId ? '' : ' on To-Do'}` : 'A task you already have'].filter(Boolean).join(' · ')]
          : picks.map((p, i) => `${timeText(a + slots[i].a, a + slots[i].b)}: ${[p.title, from(p)].filter(Boolean).join(' · ')}${p.isNew ? ' (new task)' : ''}`)),
        repeat && picks.length ? 'The tasks go on the first day only.' : null,
        q.fixed ? 'Fixed appointment' : null, text(q.notes) || null,
      ].filter(Boolean),
      note, tell: note,
      data: {
        date, a, b: a + minutes, jobId: j?.id || null, phase, activityId: act?.id || null, partId, fixed: !!q.fixed, notes: text(q.notes),
        picks: picks.map(({ isNew, ...p }, i) => ({ ...p, slot: slots?.[i] || null })), repeat: repeat && { kind: repeat.kind, days: repeat.days, until: repeat.until },
      },
    };
  },
};
