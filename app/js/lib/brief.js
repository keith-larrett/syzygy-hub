// The Daily Brief: the hub's morning email, written for ChatGPT to read. Pure, no DOM, tests/brief.test.js.
//
// It runs on the server (functions/daily-brief.js) from a copy of this folder in functions/lib, which
// `npm run release` refreshes. Days and times are the process's local ones: the server sets its clock to
// America/New_York.
//
// buildBrief(raw, { now, since, kind }) -> { subject, date, head, sections }
//   raw: { clients, jobs, tasks, blocks, deliveries, purchaseOrders, items, settings }, each a list of docs
//   as stored, or null when it couldn't be read. A part of the brief that needs a list that's null says
//   DATA UNAVAILABLE. One that was read and has nothing in it says NO RECORDS. The two never look alike.
import { localDate, addDays } from './time.js';
import { blockSpan, taskSlot, doneIn, clockLabelAmPm, isoAt, span, daysBetween, DEFAULT_PROJECTS, DEFAULT_CATEGORIES } from './plan.js';
import { deadline, onTodo, priorityOf, listsOf } from './todo.js';
import { carrierText, upcoming } from './deliveries.js';
import { activityLabel, activityOfBlock, fromCategories, isTracked } from './activities.js';
import { normaliseJob, statusLabel, statusRank, BOOKED_STATUSES } from './job-lists.js';
import { scheduledDates, barPhases, jobSpan } from './schedule.js';
import { toDraft } from './phases.js';
import { qtyRound } from './inventory.js';

export const BRIEF_COLLECTIONS = ['clients', 'jobs', 'tasks', 'blocks', 'deliveries', 'purchaseOrders', 'items', 'settings'];
export const LOOKAHEAD_DAYS = 7;
const NOTE_CHARS = 400;
const NAMES = { clients: 'clients', jobs: 'projects', tasks: 'tasks', blocks: 'calendar', deliveries: 'deliveries', purchaseOrders: 'purchase orders', items: 'inventory', settings: 'settings' };

export const briefSubject = (date) => `Syzygy Hub — Daily Brief — ${date}`;

/** Travel has no type of its own in the hub, so it goes by the block's name or activity. Not "Google Drive". */
export const isTravel = (text) => /\b(travel(l?ing)?|commut(e|ing)|driving|drive (to|from|time|home|back))\b/i.test(text || '');

const day = (d) => (d ? `${d} (${new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })})` : 'not recorded');
const oneLine = (s) => String(s || '').replace(/\s*\n\s*/g, ' / ').trim();
const note = (s) => { const t = oneLine(s); return t.length > NOTE_CHARS ? `${t.slice(0, NOTE_CHARS).trimEnd()}… (shortened)` : t; };
const range = (a, b) => `${clockLabelAmPm(a)} to ${clockLabelAmPm(b)}`;
const stamp = (d) => d.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildBrief(raw, { now = new Date(), since = null, kind = 'scheduled' } = {}) {
  const today = localDate(now);
  const nowMs = now.getTime();
  const last = addDays(today, LOOKAHEAD_DAYS);
  const from = since || new Date(nowMs - 86400000);

  // ---------- The data, as the hub's screens see it ----------
  const have = (k) => Array.isArray(raw[k]);
  const list = (k) => (have(k) ? raw[k] : []);
  const byId = (l) => new Map(l.map((x) => [x.id, x]));
  const settings = list('settings').find((s) => s.id === 'main') || {};
  const clients = byId(list('clients'));
  const jobs = byId(list('jobs').map((j) => ({ ...normaliseJob(j), name: oneLine(j.name) || '(unnamed project)' })));
  const items = byId(list('items'));
  const tasks = byId(list('tasks'));
  const blocks = list('blocks').filter((b) => !b.deleted && b.date && (b.allDay || (b.start && b.end)));
  const blockById = byId(blocks);
  const lists = byId(listsOf(settings.projects || DEFAULT_PROJECTS));
  const activities = settings.activitiesSet ? settings.overheadCategories || [] : fromCategories(settings.overheadCategories);
  const categories = settings.categories || DEFAULT_CATEGORIES;

  // Where tasks sit on the calendar: first in task.blockId, then blocks made for them, then block.also.
  const inBlock = new Map(); const placesOf = new Map();
  const place = (t, b, slot, shared = true) => {
    const sp = blockSpan(b);
    const at = b.allDay ? null : taskSlot({ slot }, sp);
    const p = { block: b, date: b.date, at, a: (at || sp).a, b: (at || sp).b };
    if (shared) { if (!inBlock.has(b.id)) inBlock.set(b.id, []); inBlock.get(b.id).push({ t, at }); }
    if (!placesOf.has(t.id)) placesOf.set(t.id, []);
    placesOf.get(t.id).push(p);
  };
  for (const t of [...tasks.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) if (blockById.has(t.blockId)) place(t, blockById.get(t.blockId), t.slot);
  for (const b of blocks) {
    const own = b.taskId && tasks.get(b.taskId);
    if (own && own.blockId !== b.id) place(own, b, null);
    for (const x of b.also || []) { const t = tasks.get(x.taskId); if (t && t.blockId !== b.id) place(t, b, x.slot); }
  }
  for (const l of placesOf.values()) l.sort((x, y) => x.date.localeCompare(y.date) || x.a - y.a);
  const nextPlace = (t) => (placesOf.get(t.id) || []).find((p) => !doneIn(t, p.block) && Date.parse(isoAt(p.date, p.b)) > nowMs) || null;
  const lastPlace = (t) => (placesOf.get(t.id) || []).findLast((p) => Date.parse(isoAt(p.date, p.b)) <= nowMs) || null;
  const placeText = (p) => `${day(p.date)}${p.block.allDay ? ', all day' : `, ${range(p.a, p.b)}`}`;

  // ---------- Names ----------
  const clientName = (j) => (j?.clientId ? clients.get(j.clientId)?.name || (have('clients') ? 'client not found' : 'client name unavailable') : 'not recorded');
  const jobName = (id) => {
    const j = jobs.get(id);
    if (!j) return have('jobs') ? 'Deleted project' : 'project name unavailable';
    return j.clientId ? `${clientName(j)} · ${j.name}` : j.name;
  };
  const phaseText = (jobId, n) => (n == null ? null : jobs.get(jobId)?.phases?.find((p) => p.n === n)?.name || `Phase ${n}`);
  const listName = (id) => (!id ? null : lists.get(id)?.name || (have('settings') ? 'Deleted list' : 'list name unavailable'));
  const owner = (t) => (t.jobId ? ['Project', jobName(t.jobId)] : ['Project', t.projectId ? `none (list: ${listName(t.projectId)})` : 'none']);
  const priority = (t) => ['Priority', `P${priorityOf(t)}`];
  /** The first due date a task had, back through the days it was carried over from. */
  const firstDue = (t) => {
    let out = deadline(t);
    const seen = new Set([t.id]);
    for (let p = tasks.get(t.carriedFrom); p && !seen.has(p.id); p = tasks.get(p.carriedFrom)) { seen.add(p.id); const d = deadline(p); if (d && (!out || d < out)) out = d; }
    return out;
  };
  const dueFields = (t) => { const d = deadline(t); const f = firstDue(t); return f && f !== d ? [['Original due', day(f)], ['Due now', day(d)]] : [['Due', day(d)]]; };

  // ---------- Tasks ----------
  const open = [...tasks.values()].filter((t) => !t.done && !t.carriedTo);
  const title = (t) => oneLine(t.title) || '(untitled task)';
  const byDue = (a, b) => deadline(a).localeCompare(deadline(b)) || priorityOf(a) - priorityOf(b) || title(a).localeCompare(title(b));
  const taskItem = (t, fields) => ({ title: title(t), fields: [owner(t), ...(t.phase != null && t.jobId ? [['Phase', phaseText(t.jobId, t.phase)]] : []), priority(t), ...fields, ...(t.estMinutes ? [['Estimate', span(t.estMinutes)]] : [])] });
  const planned = (t) => { const p = nextPlace(t); return ['On the calendar', p ? placeText(p) : 'no']; };

  // ---------- Blocks ----------
  const activityOf = (b) => (b.jobId ? null : b.activityId ? activities.find((a) => a.id === b.activityId) : null);
  const kindOf = (b) => {
    if (b.jobId) return 'Project work';
    const a = activityOf(b);
    if (a) return activityLabel(a, b.partId);
    return categories.find((c) => c.id === b.cat)?.label || 'Not recorded';
  };
  const travel = (b) => isTravel(b.title) || isTravel(activityLabel(activityOf(b), b.partId));
  const personal = (b) => !b.jobId && (b.activityId ? !isTracked(activityOf(b)) : ['pers', 'exer', 'read'].includes(b.cat) || !isTracked(activityOfBlock(activities, b)));
  /** A customer appointment: marked "Fixed appointment", or a project's time at an address. */
  const appointment = (b) => !b.deliveryId && !b.readOnly && !travel(b) && (b.fixed ? !personal(b) : !!(b.jobId && b.address));
  // As the hub's own screens have it: its own mark, its own task, or every task picked for a project's block.
  const blockDone = (b) => {
    if (b.done) return true;
    const own = b.taskId && tasks.get(b.taskId);
    const l = own ? [own] : b.activityId ? [] : (inBlock.get(b.id) || []).map((x) => x.t);
    return l.length > 0 && l.every((t) => doneIn(t, b));
  };
  const covers = (b, d) => (b.allDay && b.endDate > b.date ? b.date <= d && d < b.endDate : b.date === d);
  const ofDay = (d) => blocks.filter((b) => covers(b, d)).sort((x, y) => Number(!!y.allDay) - Number(!!x.allDay) || (x.start || '').localeCompare(y.start || ''));
  const when = (b, dated) => {
    const sp = blockSpan(b);
    const t = b.allDay ? 'all day' : range(sp.a, sp.b);
    return dated ? `${day(b.date)}, ${t}` : t;
  };
  const blockItem = (b, { dated = false, inside = false, place: showPlace = false } = {}) => ({
    title: `${when(b, dated)}: ${oneLine(b.title) || kindOf(b)}`,
    fields: [
      ['Type', kindOf(b)],
      ...(b.jobId ? [['Project', jobName(b.jobId)]] : []),
      ...(b.jobId && b.phase != null ? [['Phase', phaseText(b.jobId, b.phase)]] : []),
      ...(b.address || showPlace ? [['Location', oneLine(b.address) || 'not recorded']] : []),
      ...(b.fixed ? [['Fixed appointment', 'yes']] : []),
      ...(b.readOnly ? [['Source', 'Google Calendar, shown in the Hub as read-only']] : []),
      ...(blockDone(b) ? [['Status', 'marked done']] : []),
      ...(b.carriedTo ? [['Copied to', day(b.carriedTo)]] : []),
      ...(b.notes ? [['Notes', note(b.notes)]] : []),
      ...(inside && !have('tasks') ? [['Tasks', 'DATA UNAVAILABLE']] : inside && !inBlock.has(b.id) ? [['Tasks', 'none']] : []),
    ],
    children: inside ? [...(inBlock.get(b.id) || [])].sort((x, y) => (x.at?.a ?? 9999) - (y.at?.a ?? 9999)).map(({ t, at }) => taskItem(t, [
      ['Status', t.done ? 'done' : doneIn(t, b) ? 'done in this time block, the task has more to do' : t.carriedTo ? `carried over to ${t.carriedTo}` : 'to do'], ['Time', at ? range(at.a, at.b) : 'no set time in this block'], ...(deadline(t) ? dueFields(t) : []),
    ])) : [],
  });

  // ---------- Deliveries ----------
  const dayOf = (d) => blockById.get(d.blockId)?.date || d.date || '';
  const due = upcoming(list('deliveries'), today, { days: LOOKAHEAD_DAYS, dayOf });
  const deliveryItem = (d) => {
    const po = d.poId && list('purchaseOrders').find((p) => p.id === d.poId);
    const b = blockById.get(d.blockId);
    return { title: oneLine(d.what) || '(no description)', fields: [
      ['Expected', dayOf(d) ? day(dayOf(d)) : 'date not recorded'], ...(d.window ? [['Time window', oneLine(d.window)]] : []), ['Carrier', carrierText(d) || 'not recorded'],
      ...(d.tracking ? [['Tracking', d.tracking]] : []), ...(d.jobId ? [['Project', jobName(d.jobId)]] : []), ...(po ? [['Purchase order', po.number || 'no number']] : []),
      ...(b && !b.allDay ? [['Unloading time', placeText({ block: b, date: b.date, ...blockSpan(b) })]] : []), ...(d.notes ? [['Notes', note(d.notes)]] : [])] };
  };

  // ---------- Projects ----------
  const booked = [...jobs.values()].filter((j) => BOOKED_STATUSES.has(j.status)).sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const finishItem = (j) => { const sp = scheduledDates(j); const late = daysBetween(sp.end, today); return { title: jobName(j.id), fields: [['Scheduled finish', day(sp.end)], ...(late > 0 ? [['Days past finish', String(late)]] : []), ['Status', statusLabel(j.status)]] }; };
  const finishing = (test) => booked.filter((j) => { const sp = scheduledDates(j); return sp && test(sp.end); }).sort((a, b) => scheduledDates(a).end.localeCompare(scheduledDates(b).end)).map(finishItem);
  /** Unticked items on the project's page that were never made tasks (the steps its template put there). */
  const listed = (j) => toDraft(j.phases, list('tasks').filter((t) => t.jobId === j.id)).filter((p) => p.on !== false && !p.loose)
    .reduce((n, p) => n + p.items.filter((i) => !i.task && !i.done && i.title.trim()).length, 0);

  // ---------- Parts ----------
  /** One labelled part. `needs`: the lists it can't do without. */
  const part = (name, needs, make, { rule = '', none = '' } = {}) => {
    const gone = needs.filter((k) => !have(k));
    if (gone.length) return { title: name, state: 'missing', rule, note: `the Hub's ${gone.map((k) => NAMES[k]).join(' and ')} could not be read, so this may or may not have records`, items: [] };
    let out;
    // One record the brief can't make sense of must not cost Keith the whole email.
    try { out = make(); } catch (err) { console.error('brief', name, err); return { title: name, state: 'missing', rule, note: `this part could not be worked out (${err.message}), so it may or may not have records`, items: [] }; }
    return { title: name, state: out.length ? 'ok' : 'empty', rule, note: out.length ? '' : none, items: out };
  };
  const inWeek = (d) => d > today && d <= last;
  const weekBlocks = () => Array.from({ length: LOOKAHEAD_DAYS }, (_, i) => addDays(today, i + 1)).flatMap((d) => ofDay(d).filter((b) => b.date === d));
  const TRAVEL = 'The Hub has no travel type. These are time blocks whose name or activity says travel, commute or driving.';
  const APPT = 'Time blocks marked "Fixed appointment", and project time blocks with an address. Personal ones are left out.';
  const DEADLINE = 'Scheduled finish dates of projects that are Scheduled or In Progress.';

  const sections = [];
  sections.push({ title: "TODAY'S SCHEDULE", note: day(today), parts: [
    part('Time blocks', ['blocks'], () => ofDay(today).map((b) => blockItem(b, { inside: true })), { rule: 'Every block and all-day event today, in order, with its tasks.' }),
    part('Customer appointments', ['blocks'], () => ofDay(today).filter(appointment).map((b) => blockItem(b, { place: true })), { rule: APPT }),
    part('Travel blocks', ['blocks'], () => ofDay(today).filter(travel).map((b) => blockItem(b, { place: true })), { rule: TRAVEL }),
    part('Date-only tasks', ['tasks', 'blocks'], () => open.filter((t) => deadline(t) === today && !(placesOf.get(t.id) || []).some((p) => p.date === today && !p.block.allDay)).sort(byDue).map((t) => taskItem(t, [...dueFields(t), planned(t)])),
      { rule: 'Open tasks due today that have no time on today\'s calendar.' }),
    part('Expected deliveries', ['deliveries', 'blocks'], () => due.soon.filter((d) => dayOf(d) === today).map(deliveryItem)),
    part('Late deliveries', ['deliveries', 'blocks'], () => due.late.map(deliveryItem), { rule: 'Expected before today and not checked off as delivered.' }),
    part('Project deadlines today', ['jobs'], () => finishing((e) => e === today), { rule: DEADLINE }),
    part('Projects past their scheduled finish', ['jobs'], () => finishing((e) => e < today), { rule: 'Not marked Complete.' }),
  ] });

  sections.push({ title: 'OVERDUE TASKS', parts: [
    part('Overdue tasks', ['tasks'], () => open.filter((t) => deadline(t) && deadline(t) < today).sort((a, b) => firstDue(a).localeCompare(firstDue(b)) || priorityOf(a) - priorityOf(b)).map((t) => {
      const f = firstDue(t); const d = deadline(t);
      return taskItem(t, [['Original due', day(f)], ...(f !== d ? [['Due now', day(d)]] : []), ['Days overdue', String(daysBetween(f, today))], have('blocks') ? planned(t) : ['On the calendar', 'DATA UNAVAILABLE']]);
    }), { rule: 'Open tasks due before today, oldest first. A project task\'s due date is the day it was planned for; if it was carried over, the original date is the first one.' }),
  ] });

  sections.push({ title: 'RECENTLY COMPLETED TASKS', note: `from ${stamp(from)} to ${stamp(now)}`, parts: [
    part('Completed tasks', ['tasks'], () => [...tasks.values()].filter((t) => t.done && t.doneAt && Date.parse(t.doneAt) >= from.getTime() && Date.parse(t.doneAt) <= nowMs).sort((a, b) => a.doneAt.localeCompare(b.doneAt))
      .map((t) => taskItem(t, [['Completed', stamp(new Date(t.doneAt))]]))),
  ] });

  sections.push({ title: 'SEVEN-DAY LOOKAHEAD', note: `${day(addDays(today, 1))} to ${day(last)}`, parts: [
    part('Customer appointments', ['blocks'], () => weekBlocks().filter(appointment).map((b) => blockItem(b, { dated: true, place: true })), { rule: APPT }),
    part('Project deadlines', ['jobs'], () => finishing(inWeek), { rule: DEADLINE }),
    part('Expected deliveries', ['deliveries', 'blocks'], () => due.soon.filter((d) => inWeek(dayOf(d))).map(deliveryItem)),
    part('Travel commitments', ['blocks'], () => weekBlocks().filter(travel).map((b) => blockItem(b, { dated: true, place: true })), { rule: TRAVEL }),
    part('Other fixed or all-day events', ['blocks'], () => weekBlocks().filter((b) => (b.fixed || b.allDay || b.readOnly) && !b.deliveryId && !appointment(b) && !travel(b)).map((b) => blockItem(b, { dated: true })),
      { rule: 'Ordinary work and routine time blocks are not listed.' }),
    part('Projects and phases starting or finishing', ['jobs'], () => booked.flatMap((j) => {
      const sp = scheduledDates(j); const out = [];
      if (sp && inWeek(sp.start)) out.push([sp.start, 'Project starts', j]);
      for (const p of barPhases(j)) if (p.start && p.end && !p.done) { if (inWeek(p.start)) out.push([p.start, `Phase starts: ${p.name}`, j]); if (inWeek(p.end)) out.push([p.end, `Phase finishes: ${p.name}`, j]); }
      return out;
    }).sort((a, b) => a[0].localeCompare(b[0])).map(([d, what, j]) => ({ title: `${day(d)}: ${what}`, fields: [['Project', jobName(j.id)]] })), { rule: 'From the Schedule. Project finishes are under Project deadlines.' }),
    part('Tasks due', ['tasks', 'blocks'], () => open.filter((t) => deadline(t) && inWeek(deadline(t))).sort(byDue).map((t) => taskItem(t, [...dueFields(t), planned(t)]))),
  ] });

  const undated = open.filter((t) => !deadline(t) && !nextPlace(t));
  const waited = (t) => { const p = lastPlace(t); return p ? [['Last planned', `${placeText(p)}, not finished`]] : []; };
  const active = (t) => t.jobId || onTodo(t) || !lists.has(t.projectId);
  sections.push({ title: 'UNSCHEDULED REMINDERS', note: 'active tasks with no due date and no time still to come on the calendar', parts: [
    part('To-Do tasks', ['tasks', 'blocks'], () => undated.filter((t) => !t.jobId && active(t)).sort((a, b) => priorityOf(a) - priorityOf(b) || title(a).localeCompare(title(b))).map((t) => taskItem(t, waited(t)))),
    part('Project tasks', ['tasks', 'blocks'], () => undated.filter((t) => t.jobId && jobs.get(t.jobId)?.status !== 'unproductive')
      .sort((a, b) => statusRank(jobs.get(a.jobId)?.status) - statusRank(jobs.get(b.jobId)?.status) || jobName(a.jobId).localeCompare(jobName(b.jobId)) || (a.phase ?? 99) - (b.phase ?? 99) || (a.order ?? 0) - (b.order ?? 0)).map((t) => taskItem(t, waited(t)))),
    part('Idea lists', ['tasks', 'blocks', 'settings'], () => {
      const n = new Map();
      for (const t of undated) if (!active(t)) n.set(t.projectId, (n.get(t.projectId) || 0) + 1);
      return [...n].map(([id, k]) => ({ title: listName(id), fields: [['Ideas', String(k)]] }));
    }, { rule: 'Ideas are not active tasks in the Hub, so only the number in each list is given.' }),
  ] });

  // ---------- Project status ----------
  const projectItem = (j) => {
    const sp = scheduledDates(j);
    const phases = barPhases(j);
    const now = phases.filter((p) => !p.done && p.start && p.end && p.start <= today && p.end >= today);
    const mine = open.filter((t) => t.jobId === j.id);
    const after = j.plan?.after && jobs.get(j.plan.after);
    return { title: jobName(j.id), fields: [
      ['Status', statusLabel(j.status)],
      ['Scheduled start', sp ? day(sp.start) : 'not placed on the Schedule'],
      ['Scheduled finish', sp ? `${day(sp.end)}${sp.end < today ? `, ${count(daysBetween(sp.end, today), 'day')} ago` : ''}` : 'not placed on the Schedule'],
      ['Phase planned for today', now.map((p) => p.name).join(', ') || (phases.some((p) => p.start && p.end) ? 'none' : 'phases have no dates')],
      ['Phases marked done', phases.length ? `${phases.filter((p) => p.done).length} of ${phases.length}` : 'no phases'],
      ...(have('tasks') ? [['Open tasks', String(mine.length)], ['Overdue tasks', String(mine.filter((t) => deadline(t) && deadline(t) < today).length)], ['Template steps not made into tasks', String(listed(j))]] : [['Open tasks', 'DATA UNAVAILABLE']]),
      ...(after ? [['Follows', `${jobName(after.id)} (${statusLabel(after.status)})`]] : []),
      ...(j.notes ? [['Notes', note(j.notes)]] : []),
    ] };
  };
  const lineText = (l, left) => `${left} ${l.unit || items.get(l.itemId)?.unit || ''} ${items.get(l.itemId)?.name || l.name || (have('items') ? 'item not found' : 'item name unavailable')}`.replace(/\s+/g, ' ');
  const orderItem = (po) => {
    const left = (po.lines || []).map((l) => [l, qtyRound((l.qty || 0) - (l.received || 0))]).filter(([, n]) => n > 0);
    const dl = list('deliveries').filter((d) => d.poId === po.id && !d.done);
    return { title: `${po.number || 'No number'}, ${po.supplier || 'supplier not recorded'}`, fields: [
      ['Status', po.status === 'part' ? 'part received' : 'ordered'], ['Ordered', day(po.orderedAt)],
      ['Expected', dl.length ? dl.map((d) => (dayOf(d) ? day(dayOf(d)) : 'date not recorded')).join('; ') : have('deliveries') ? 'not recorded' : 'DATA UNAVAILABLE'],
      ['Still to come', left.map(([l, n]) => lineText(l, n)).join('; ') || 'no lines entered']] };
  };
  const pos = list('purchaseOrders');
  sections.push({ title: 'PROJECT STATUS', parts: [
    part('Active projects', ['jobs'], () => booked.map(projectItem), { rule: 'In Progress, Scheduled - Production and Scheduled - Design.' }),
    part('Outstanding quotes and customer decisions', ['jobs'], () => [...jobs.values()].filter((j) => j.status === 'quoted').sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
      .map((j) => ({ title: jobName(j.id), fields: [['Status', j.wasStatus === 'lead' ? 'Lead (shown in the Hub as Estimate Submitted)' : statusLabel(j.status)], ['Quote amount in the Hub', j.quoteCents == null ? 'no' : 'yes'], ['Added to the Hub', j.createdAt ? day(localDate(new Date(j.createdAt))) : 'not recorded'], ...(j.notes ? [['Notes', note(j.notes)]] : [])] })),
    { rule: 'Projects at Estimate Submitted, waiting for the customer to say yes or no.' }),
    part('Outstanding supplier orders', ['purchaseOrders'], () => pos.filter((p) => p.status === 'ordered' || p.status === 'part').sort((a, b) => (a.orderedAt || '').localeCompare(b.orderedAt || '')).map(orderItem)),
    part('Shopping lists not yet ordered', ['purchaseOrders'], () => pos.filter((p) => p.status === 'list' && p.lines?.length).map((p) => ({ title: p.supplier || 'No supplier', fields: [['Items', p.lines.map((l) => lineText(l, l.qty)).join('; ')]] }))),
    part('Deliveries expected after the seven-day lookahead', ['deliveries', 'blocks'], () => due.later.map(deliveryItem)),
    part('Projects waiting for another project', ['jobs'], () => booked.filter((j) => { const a = jobs.get(j.plan?.after); return a && BOOKED_STATUSES.has(a.status); }).map((j) => {
      const a = jobs.get(j.plan.after); const sp = jobSpan(a);
      return { title: jobName(j.id), fields: [['Starts', j.plan.afterType === 'start' ? 'with' : 'after the finish of'], ['Other project', jobName(a.id)], ['Its scheduled finish', sp ? day(sp.end) : 'not placed on the Schedule']] };
    })),
    { title: 'Other customer decisions, supplier quotes and dependencies', state: 'untracked', rule: '', note: 'the Hub has no field for these (for example a color to approve, or a price asked of a supplier). Any that exist are only in task names and notes above', items: [] },
  ] });

  // ---------- Heading ----------
  const missing = BRIEF_COLLECTIONS.filter((k) => !have(k));
  const newest = BRIEF_COLLECTIONS.flatMap((k) => list(k)).reduce((m, x) => (typeof x.updatedAt === 'string' && x.updatedAt > m ? x.updatedAt : m), '');
  const head = [
    ['Report date', day(today)],
    ['Generated', `${stamp(now)} (${now.toISOString()})`],
    ['Report type', kind === 'manual' ? 'Sent by hand from the Hub. It replaces any earlier Daily Brief for this date' : 'Scheduled morning report'],
    ['Source', 'Syzygy Hub, the authoritative source for scheduling, tasks and projects. Todoist and Google Calendar are not'],
    ['Times', 'Eastern Time (America/New_York)'],
    ['Newest change in the Hub', newest ? stamp(new Date(newest)) : 'not recorded'],
    ['Data check', missing.length ? `INCOMPLETE. Could not read: ${missing.map((k) => NAMES[k]).join(', ')}` : 'complete. Everything this report uses was read'],
  ];
  const key = [
    'NO RECORDS: the Hub was read and has nothing here.',
    'DATA UNAVAILABLE: the Hub could not be read, so there may be records that are not shown.',
    'NOT TRACKED: the Hub has no place to record this.',
    '"not recorded": the record exists but that detail is blank.',
    'Priority P1 is the highest and P4 the lowest. P4 is also what a task has when none was chosen.',
  ];
  return { subject: briefSubject(today), date: today, missing, head, key, sections };
}

// ---------- As text and as HTML ----------
const fieldsText = (it) => (it.fields || []).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`).join(' | ');
const stateText = (p) => ({
  ok: count(p.items.length, 'record'), empty: `NO RECORDS${p.note ? `. ${p.note}` : ''}`, missing: `DATA UNAVAILABLE: ${p.note}.`, untracked: `NOT TRACKED: ${p.note}.`,
}[p.state]);

export function briefText(b) {
  const out = [b.subject, '', ...b.head.map(([k, v]) => `${k}: ${v}`), '', 'HOW TO READ THIS', ...b.key.map((k) => `- ${k}`)];
  b.sections.forEach((s, i) => {
    out.push('', '='.repeat(60), `${i + 1}. ${s.title}${s.note ? ` (${s.note})` : ''}`, '='.repeat(60));
    s.parts.forEach((p, j) => {
      out.push('', `${i + 1}.${j + 1} ${p.title}`, ...(p.rule ? [`(${p.rule})`] : []), stateText(p));
      for (const it of p.items) {
        out.push(`- ${it.title}`);
        if (fieldsText(it)) out.push(`    ${fieldsText(it)}`);
        for (const c of it.children || []) out.push(`    * Task: ${c.title}`, `        ${fieldsText(c)}`);
      }
    });
  });
  out.push('', 'END OF REPORT', '');
  return out.join('\n');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function briefHtml(b) {
  const item = (it) => `<li style="margin:0 0 8px"><b>${esc(it.title)}</b>${fieldsText(it) ? `<br>${esc(fieldsText(it))}` : ''}${it.children?.length ? `<ul>${it.children.map((c) => item({ ...c, title: `Task: ${c.title}` })).join('')}</ul>` : ''}</li>`;
  const partHtml = (p, n) => `<h3 style="margin:18px 0 2px;font-size:15px">${n} ${esc(p.title)}</h3>${p.rule ? `<div style="color:#555;font-size:13px">${esc(p.rule)}</div>` : ''}<div>${esc(stateText(p))}</div>${p.items.length ? `<ul style="margin:6px 0 0;padding-left:20px">${p.items.map(item).join('')}</ul>` : ''}`;
  return `<!DOCTYPE html><html><body style="font:14px/1.45 Arial,sans-serif;color:#222;background:#fff"><h1 style="font-size:20px">${esc(b.subject)}</h1>`
    + `<p>${b.head.map(([k, v]) => `<b>${esc(k)}:</b> ${esc(v)}`).join('<br>')}</p><p style="font-size:13px;color:#555"><b>How to read this</b><br>${b.key.map(esc).join('<br>')}</p>`
    + b.sections.map((s, i) => `<h2 style="margin:28px 0 0;padding-top:10px;border-top:2px solid #999;font-size:17px">${i + 1}. ${esc(s.title)}${s.note ? ` <span style="font-weight:normal;font-size:13px">(${esc(s.note)})</span>` : ''}</h2>${s.parts.map((p, j) => partHtml(p, `${i + 1}.${j + 1}`)).join('')}`).join('')
    + '<p>END OF REPORT</p></body></html>';
}
