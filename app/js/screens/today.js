// Today (screens 04–06): the day at a glance. The block you're in now with its tasks and the clock,
// the rest of today's blocks, and "needs a look": unfinished tasks from before today, jobs at risk,
// low stock and machines due for maintenance. One or two taps for everything in the shop.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as clock from '../data/clock.js';
import * as stock from '../data/stock.js';
import * as eqx from '../data/equip.js';
import { localDate, addDays, weekStart, summarise, stopwatch, entryMinutes } from '../lib/time.js';
import { blockSpan, taskSlot, doneIn, clockLabel, span, mapsUrl } from '../lib/plan.js';
import { isLow, suggestedOrderQty, qtyText, unitInfo } from '../lib/inventory.js';
import { dueList, everyText } from '../lib/equipment.js';
import { rate, hours, plural } from '../lib/format.js';
import { STATUS_WORD } from '../lib/profit.js';
import { ACTIVE_STATUSES } from '../data/template.js';
import { openBlockSheet, openTaskSheet, blockMenu, taskMenu } from '../ui/plan-editors.js';
import { todoRow } from '../ui/todo-list.js';
import { openClockSheet, openRunningSheet, startRow } from '../ui/time-sheets.js';
import { dueChip } from './equipment.js';
import { deliveriesCard } from '../ui/deliveries.js';
import { sendBriefButton } from '../ui/brief.js';
import { navigate, currentPath } from '../lib/router.js';

let timer = null;
const minuteNow = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const phone = () => window.matchMedia('(max-width: 819px)').matches;

export function renderToday(root) {
  root.classList.add('wide', 'today-content');
  const today = localDate();
  const now = minuteNow();
  const s = store.settings();
  // Redraw every minute so "now" and "left" stay true while the screen sits open in the shop.
  clearInterval(timer);
  timer = setInterval(() => { if (!root.isConnected || currentPath() !== '/today') { clearInterval(timer); return; } if (!document.querySelector('dialog[open], .ctx-menu') && !document.body.classList.contains('dragging') && !root.querySelector('.start-row :focus')) { clear(root); renderToday(root); } }, 60000);

  // ---- Figures ----
  const sum = summarise(store.entriesOn(today), Date.now(), store.billedTime);
  let week = 0;
  for (let d = weekStart(today); d <= today; d = addDays(d, 1)) for (const t of store.entriesOn(d)) week += entryMinutes(t);
  const target = s.weekTargetHours ?? 38;
  const head = h('div.page-head.today-head',
    h('div.grow',
      h('p.eyebrow', `${new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })} · ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`),
      h('h1', 'Today')),
    phone() ? null : sendBriefButton(), // on a phone it's at the end, out of the way
    h('dl.today-figs',
      fig('Clocked today', span(sum.minutes)),
      fig('Billable share', sum.minutes ? `${Math.round((sum.jobMinutes / sum.minutes) * 100)}%` : '—'),
      fig('Week so far', `${hours(week)} / ${target} h`)));

  // ---- Blocks ----
  const blocks = store.blocksOn(today);
  const timed = blocks.filter((b) => !b.allDay).map((b) => { const sp = blockSpan(b); return { blk: b, a: sp.a, e: sp.b }; }).sort((x, y) => x.a - y.a);
  const allDay = blocks.filter((b) => b.allDay);
  const nowBlk = timed.filter((x) => x.a <= now && now < x.e && !x.blk.readOnly).sort((x, y) => (y.blk.jobId ? 1 : 0) - (x.blk.jobId ? 1 : 0))[0] || null;
  const nextBlk = nowBlk ? null : timed.find((x) => x.a > now && !x.blk.readOnly) || null;

  const nowCard = currentCard(nowBlk || nextBlk, { now, isNow: !!nowBlk });
  const rest = restOfToday(timed, allDay, { now, current: nowBlk?.blk.id });
  const look = needsALook(today);

  document.body.classList.toggle('today-clock', !!(store.running() && nowBlk));
  root.append(head, h('div.today-grid', nowCard, rest, look));
}

function fig(label, value) { return h('div', h('dt.eyebrow', label), h('dd.num', value)); }

// ---------- The block you're in ----------
function currentCard(x, { now, isNow }) {
  const r = store.running();
  if (!x) {
    return h('section.card.today-now.empty-now',
      h('p.eyebrow', 'Now'),
      h('h2.disp', 'Nothing on the calendar right now'),
      h('p.muted', 'Plan a block, or just start the clock.'),
      h('div.today-now-foot',
        r ? clockButtons(r) : h('button.btn.primary.lg', { type: 'button', onclick: () => openClockSheet() }, icon('play', { size: 20 }), 'Clock in'),
        h('a.btn', { href: '#/calendar' }, icon('calendar', { size: 18 }), 'Open calendar')));
  }
  const b = x.blk;
  const tasks = store.tasksInBlock(b.id);
  const job = b.jobId && store.job(b.jobId);
  const client = job && store.client(job.clientId);
  const left = x.e - now;
  const sub = [client?.name, b.phase != null && job ? `Phase ${b.phase} ${planner.phaseName(b.jobId, b.phase)}` : null, !job && b.title !== planner.blockKind(b) ? planner.blockKind(b) : null].filter(Boolean).join(' · ');
  const onThis = planner.clockIsOn(b, r);
  const canClock = !!planner.clockTargetFor(b);
  return h(`section.card.today-now.cat-${b.cat || 'job'}`, { oncontextmenu: (e) => { e.preventDefault(); blockMenu(b, { x: e.clientX, y: e.clientY }); } },
    h('div.today-now-top',
      h('span.now-tag', isNow ? 'Now' : 'Next'),
      h('span.num', `${clockLabel(x.a)}–${clockLabel(x.e)} · ${isNow ? `${span(left)} left` : `in ${span(x.a - now)}`}`),
      h('span.grow'),
      h('span.cat-word', h('i.cat-dot'), job ? planner.categoryLabel(b.cat) : planner.blockKind(b))),
    h('h2.today-now-title', b.title || planner.categoryLabel(b.cat)),
    sub || job ? h('p.today-now-sub', sub, job ? [' · ', h('a', { href: `#/jobs/${job.id}` }, 'Open job')] : null) : null,
    h('div.card.today-tasks',
      tasks.map((t) => taskRow(t, { clock: !job, blk: b })),
      h('button.add-row', { type: 'button', onclick: () => openTaskSheet({ draft: { jobId: b.jobId, phase: b.phase ?? null, projectId: b.projectId || null, due: b.jobId ? b.date : null, blockId: b.id } }) }, icon('plus', { size: 18 }), 'Add a task to this block')),
    b.address ? h('a.today-addr', { href: mapsUrl(b.address), target: '_blank', rel: 'noopener' }, icon('pin', { size: 18 }), b.address.split('\n')[0]) : null,
    h('div.today-now-foot',
      r ? clockButtons(r, { onThis })
        : !canClock ? null : h('button.btn.primary.lg.clock-go', { type: 'button', onclick: () => planner.startClockFor(b.id) }, icon('play', { size: 20 }), `Start clock${job ? ` on ${job.name}` : ''}`),
      h('button.btn.lg', { type: 'button', onclick: () => openBlockSheet(b) }, 'Edit block')));
}

function clockButtons(r, { onThis = true } = {}) {
  return [
    startRow(r),
    h('button.btn.lg.stop-clock', { type: 'button', onclick: () => clock.stop(), title: `Stop: ${clock.targetLabel(r)}` },
      icon('stop', { size: 18 }), onThis ? 'Stop clock ' : `Stop ${clock.targetLabel(r)} `, h('span.num', { 'data-start': r.start }, stopwatch(Date.now() - Date.parse(r.start)))),
    h('button.btn.lg', { type: 'button', onclick: () => openClockSheet() }, icon('switch', { size: 18 }), 'Switch'),
    h('button.btn.lg', { type: 'button', title: 'Change the start time or the job', onclick: openRunningSheet }, icon('edit', { size: 18 }), 'Edit clock'),
  ];
}

// A task can show twice here (in its block's card and in Rest of today). The screen isn't redrawn while
// a box has the focus, so let go of it: both copies follow, and Ctrl-Z works straight away.
const tick = (t, b) => (e) => { const on = e.target.checked; e.target.blur(); planner.setDoneIn(t.id, b?.id, on); };

/** `clock`: a Start button on the task itself, in blocks whose tasks are for different jobs. */
function taskRow(t, { clock: withClock = false, blk = null } = {}) {
  const done = doneIn(t, blk);
  return h(`div.today-task${done ? '.done' : ''}`, { oncontextmenu: (e) => { e.preventDefault(); taskMenu(t, { x: e.clientX, y: e.clientY }, { blk }); } },
    h('input', { type: 'checkbox', checked: done, 'aria-label': `${t.title} done`, onchange: tick(t, blk) }),
    h('button.today-task-text', { type: 'button', onclick: () => openTaskSheet({ id: t.id }) },
      h('span', t.title), h('span.muted', [t.jobId ? planner.jobName(t.jobId, { short: true }) : planner.ownerLabel(t), t.phase != null ? `Ph ${t.phase}` : null, t.estMinutes ? span(t.estMinutes) : null].filter(Boolean).join(' · '))),
    withClock && !done && planner.taskClockTarget(t, blk) ? h('button.icon-btn', { type: 'button', title: 'Start the clock on this task', 'aria-label': `Start the clock on ${t.title}`, disabled: store.running()?.taskId === t.id, onclick: () => planner.startTaskClock(t, blk) }, icon('play', { size: 18 })) : null);
}

// ---------- Rest of today ----------
/** The tasks inside a block, as on the calendar: in time order, then the ones without a time. */
function blockTasks(b) {
  const sp = blockSpan(b);
  const list = store.tasksInBlock(b.id).map((t) => ({ t, s: taskSlot(t, sp) }))
    .sort((x, y) => (x.s?.a ?? Infinity) - (y.s?.a ?? Infinity) || 0);
  if (!list.length) return null;
  return h('ul.today-blk-tasks', list.map(({ t, s }) => {
    // In a block that isn't for one job, say whose task it is.
    const whose = !b.jobId && t.jobId ? planner.jobName(t.jobId, { short: true }) : '';
    const when = s ? `${clockLabel(s.a)}–${clockLabel(s.b)}` : t.estMinutes ? span(t.estMinutes) : '';
    const done = doneIn(t, b);
    return h(`li.today-sub${done ? '.done' : ''}`, { oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); taskMenu(t, { x: e.clientX, y: e.clientY }, { blk: b }); } },
      h('label.today-sub-check', h('input', { type: 'checkbox', checked: done, 'aria-label': `Done: ${t.title}`, onchange: tick(t, b) })),
      h('button.today-sub-text', { type: 'button', onclick: () => openTaskSheet({ id: t.id }) },
        h('span', whose ? `${whose}: ${t.title}` : t.title), when ? h('span.num.muted', when) : null));
  }));
}

function restOfToday(timed, allDay, { now, current }) {
  const site = timed.find((x) => x.blk.address && x.e >= now && (x.blk.fixed || x.blk.jobId) && x.blk.id !== current);
  const rows = timed.map((x) => {
    const b = x.blk; const past = x.e <= now;
    return h(`div.today-row${b.id === current ? '.on' : ''}${past ? '.past' : ''}`,
      h('span.num.today-time', clockLabel(x.a)),
      h(`div.today-blk.cat-${b.cat || 'admin'}${b.readOnly ? '.ro' : ''}`, { oncontextmenu: (e) => { e.preventDefault(); blockMenu(b, { x: e.clientX, y: e.clientY }); } },
        h('button.today-blk-head', { type: 'button', onclick: () => openBlockSheet(b) },
          h('i.cat-dot', { 'aria-hidden': 'true' }),
          h('span.grow', b.title || planner.categoryLabel(b.cat)),
          h('span.num.muted', `${clockLabel(x.a)}–${clockLabel(x.e)}`),
          // Only what was marked done gets a check: a time that has passed says nothing about the work.
          planner.blockDone(b) ? h('span', { title: 'Done' }, icon('check', { size: 16, label: 'Done' })) : null),
        blockTasks(b)));
  });
  return h('section.card.pad.today-rest',
    h('div.card-head', h('h2.disp', 'Rest of today'), h('a.linkish', { href: '#/calendar' }, 'Open calendar')),
    allDay.length ? h('div.today-allday', allDay.map((b) => h('button.chip', { type: 'button', onclick: () => openBlockSheet(b) }, b.title))) : null,
    rows.length ? h('div.today-list', rows) : h('p.muted', 'Nothing else on the calendar today.'),
    site ? h('div.today-site', icon('pin', { size: 20 }),
      h('div.grow', h('strong', `${clockLabel(site.a)} ${site.blk.jobId ? 'site ' : ''}· ${site.blk.jobId ? store.client(store.job(site.blk.jobId)?.clientId)?.name || site.blk.title : site.blk.title}`), h('span.muted', site.blk.address.replace(/\n/g, ' · '))),
      h('a.btn', { href: mapsUrl(site.blk.address), target: '_blank', rel: 'noopener' }, 'Maps')) : null);
}

// ---------- Needs a look ----------
function needsALook(today) {
  const cards = [];
  // The top of To-Do: what's due, then by priority.
  const todo = planner.todoList();
  if (todo.count) {
    cards.push(h('section.card.pad.today-look',
      h('div.card-head', h('h2.disp', 'To-Do'), h('a.linkish', { href: '#/tasks' }, todo.count > 6 ? `All ${todo.count}` : 'Open')),
      todo.groups.flatMap((g) => g.list).slice(0, 6).map((t) => todoRow(t, { showPriority: true, drag: false }))));
  }
  // Unfinished from before today (not done, not already copied on).
  const unfinished = store.tasks().filter((t) => t.jobId && !t.done && !t.carriedTo && t.due && t.due < today).sort((a, b) => b.due.localeCompare(a.due)).slice(0, 8);
  if (unfinished.length) {
    cards.push(h('section.card.pad.today-look',
      h('div.card-head', h('h2.disp', 'Unfinished from before'), h('span.chip.st-warn', icon('warn'), String(unfinished.length))),
      unfinished.map((t) => h('div.look-row',
        h('input', { type: 'checkbox', 'aria-label': `${t.title} done`, onchange: () => planner.setTaskDone(t.id, true) }),
        h('button.look-text', { type: 'button', onclick: () => openTaskSheet({ id: t.id }) }, h('span', t.title), h('span.muted', `${planner.ownerLabel(t)} · ${new Date(`${t.due}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`)),
        h('span.look-btns',
          h('button.btn.small', { type: 'button', title: 'Copy to today (the original stays, carried over)', onclick: () => planner.copyTaskTo(t.id, today) }, 'Today'),
          h('button.btn.small', { type: 'button', title: 'Copy to tomorrow morning', onclick: () => planner.copyTaskToTomorrow(t.id) }, icon('undo', { size: 14 }), 'Tomorrow')))),
      h('a.linkish', { href: '#/tasks' }, 'All tasks')));
  }
  // Jobs at risk: active jobs below or close to the shop rate, or losing money.
  const risky = store.jobs().filter((j) => ACTIVE_STATUSES.has(j.status) && j.quoteCents != null)
    .map((j) => ({ j, p: store.profitFor(j) })).filter(({ p }) => p.status === 'bad' || p.status === 'warn' || p.losing)
    .sort((a, b) => (a.p.projectedRate ?? 0) - (b.p.projectedRate ?? 0)).slice(0, 5);
  const noQuote = store.jobs().filter((j) => ACTIVE_STATUSES.has(j.status) && j.quoteCents == null).length;
  if (risky.length || noQuote) {
    cards.push(h('section.card.pad.today-look',
      h('div.card-head', h('h2.disp', 'Jobs at risk')),
      risky.map(({ j, p }) => h('a.look-row.look-link', { href: `#/profit/${j.id}` },
        h('span.grow', h('span', planner.jobName(j.id)), h('span.muted', p.overEstimate ? `${hours(p.minutes - p.estMinutes)} h over estimate` : p.estMinutes ? `${hours(p.minutes)} of ${hours(p.estMinutes)} h estimate used` : 'No estimate yet')),
        h('span.num', rate(p.projectedRate)),
        h(`span.chip.st-${p.status || 'bad'}`, icon(p.status === 'warn' ? 'warn' : 'down'), STATUS_WORD[p.status] || 'Losing'))),
      noQuote ? h('p.muted.small', { style: { margin: '8px 0 0' } }, `${plural(noQuote, 'active job')} with no quote yet, so the hub can't tell. `, h('a', { href: '#/jobs' }, 'Add quotes')) : null));
  }
  // Maintenance due.
  const due = dueList(store.equipment(), today).slice(0, 5);
  if (due.length) {
    cards.push(h('section.card.pad.today-look',
      h('div.card-head', h('h2.disp', 'Maintenance due'), h('a.linkish', { href: '#/equipment' }, 'Equipment')),
      due.map(({ eq, task, due: d }) => h('div.look-row',
        h('a.grow.look-text', { href: `#/equipment/${eq.id}` }, h('span', `${eq.name}: ${task.name}`), h('span.muted', everyText(task))),
        dueChip(d),
        h('button.btn.small', { type: 'button', title: 'Done today (logs a Service entry)', onclick: () => eqx.markDone(eq.id, task.id) }, icon('check', { size: 14 }), 'Done')))));
  }
  // Low stock.
  const low = store.items().filter((i) => !i.archived && isLow(i)).slice(0, 6);
  if (low.length) {
    const listed = new Set(store.purchaseOrders().filter((p) => p.status === 'list').flatMap((p) => (p.lines || []).map((l) => l.itemId)));
    cards.push(h('section.card.pad.today-look',
      h('div.card-head', h('h2.disp', 'Low stock'), h('a.linkish', { href: '#/purchasing' }, 'Shopping list')),
      low.map((i) => h('div.look-row',
        h('a.grow.look-text', { href: `#/inventory/${i.id}` }, h('span', i.name)),
        h('span.num', `${qtyText(i.onHand || 0)} / ${qtyText(Number(i.lowAt))} ${unitInfo(i.unit).id}`),
        listed.has(i.id) ? h('span.chip', icon('check'), 'On list') : h('button.btn.small', { type: 'button', onclick: () => stock.addToList(i.id, suggestedOrderQty(i)) }, 'Add to list')))));
  }
  if (!cards.length) cards.push(h('section.card.pad.today-look', h('h2.disp', 'All clear'), h('p.muted', { style: { margin: 0 } }, 'Nothing unfinished, no jobs at risk, nothing low and no maintenance due.')));
  return h('div.today-side', deliveriesCard(today), cards, phone() ? h('div.brief-now', sendBriefButton()) : null);
}

export { navigate, phone };
