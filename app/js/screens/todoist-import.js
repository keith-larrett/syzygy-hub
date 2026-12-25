// Todoist import: open tasks from an export file (format 'syzygy-hub-import', kind 'todoist').
// Each Todoist project is mapped to a hub job, an idea list (made when it isn't there yet), To-Do with no
// list, or skipped; the hub guesses from the project's place in Todoist (Personal > CNC, Workshop > 3D
// Prints, Syzygy Woodworks > client > job).
// Tasks keep their Todoist id (td_…). Importing again adds new ones and never undoes work done here: a
// task that's already in the hub only moves to its list if it hasn't been sorted since v0.11.0, and isn't on
// a job. Lists are followed by where their tasks are now, so new names, groups and order stay.
// Todoist's all-day tasks that rolled from day to day go on To-Do without a date; undated ones are ideas.
// Timed tasks with a duration (your Todoist time blocks) can also become calendar blocks.
import { h, clear } from '../lib/h.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { localDate } from '../lib/time.js';
import { guessPhase } from '../lib/time.js';
import { parseDuration, isoAt } from '../lib/plan.js';
import { plural } from '../lib/format.js';
import { openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';
import { isDone } from '../lib/job-lists.js';
import { settle } from '../lib/todo.js';
import { slug } from '../lib/tsheets.js';

export const isTodoistFile = (d) => d?.format === 'syzygy-hub-import' && d.kind === 'todoist' && Array.isArray(d.tasks);

const PERSONAL = { investing: 'investing', cnc: 'cnc', 'career capital': 'career', 'software development': 'software', woodturning: 'woodturning' };
const GROUP_OF = { personal: 'Personal', workshop: 'Workshop' };
const BUSINESS = { 'app development': 'software', designs: 'business', estimates: 'business', appointments: 'business', miscellaneous: 'business', 'palm coast signs': 'business', 'marketing and promotion': 'marketing', 'website/google business': 'marketing' };

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['and', 'the'].includes(w));

/** Best hub job for a Todoist client/job project path, or null. */
function matchJob(path) {
  const [client, job] = [path[1], path[2]];
  let best = null; let bestScore = 0;
  for (const j of store.jobs()) {
    const c = store.client(j.clientId);
    const cw = new Set(words(c?.name));
    const jw = new Set(words(j.name));
    let score = words(client).filter((w) => cw.has(w)).length * 2;
    if (job) score += words(job).filter((w) => jw.has(w)).length * 3;
    if (!score) continue;
    if (!isDone(j)) score += 1;
    if (score > bestScore || (score === bestScore && (j.startDate || '') > (best?.startDate || ''))) { best = j; bestScore = score; }
  }
  return bestScore >= (job ? 4 : 2) ? best : null;
}

function guess(p) {
  const [top, second] = p.path.map((x) => x.toLowerCase());
  const lists = planner.lists();
  const known = (id) => lists.some((l) => l.id === id);
  if (GROUP_OF[top]) {
    if (!second) return known(top) ? `proj:${top}` : `new:${p.id}`;
    const same = lists.find((l) => l.name.trim().toLowerCase() === p.path.at(-1).trim().toLowerCase());
    if (same) return `proj:${same.id}`;
    return top === 'personal' && known(PERSONAL[second]) ? `proj:${PERSONAL[second]}` : `new:${p.id}`;
  }
  if (top === 'syzygy woodworks') {
    const last = p.path.at(-1).toLowerCase();
    if (known(BUSINESS[last] || BUSINESS[second])) return `proj:${BUSINESS[last] || BUSINESS[second]}`;
    const j = matchJob(p.path);
    return j ? `job:${j.id}` : '';
  }
  return '';
}

const REPEAT = [
  [/^every (day|morning|night)$/i, 'daily'], [/^every weekday/i, 'weekdays'], [/^every other /i, 'biweekly'],
  [/^every (week|mon|tue|wed|thu|fri|sat|sun)/i, 'weekly'], [/^every 3 months?$/i, 'quarterly'],
  [/^every (month|1st|\d+(st|nd|rd|th))/i, 'monthly'], [/^every (year|\d{1,2}\/\d{1,2})/i, 'yearly'],
];
const repeatOf = (s) => (s ? REPEAT.find(([re]) => re.test(s))?.[1] || '' : '');

/** Has this task been sorted into To-Do or a list, by an import since v0.11.0 or by hand? */
const isSorted = (t) => t.todo != null;
/** The list most of a Todoist project's tasks are in now, whatever it's called since. */
function listNow(p, data, existing) {
  const n = new Map();
  for (const x of data.tasks) {
    const t = x.projectId === p.id && existing.get(x.id);
    if (t && isSorted(t) && planner.project(t.projectId)) n.set(t.projectId, (n.get(t.projectId) || 0) + 1);
  }
  const best = [...n].sort((a, b) => b[1] - a[1])[0];
  return best ? `proj:${best[0]}` : null;
}

export function openTodoistImport(data) {
  const projects = data.projects.map((p) => ({ ...p, count: data.tasks.filter((t) => t.projectId === p.id && !t.parentId).length, choice: null }));
  const existing = new Map(store.tasks().filter((t) => t.todoistId).map((t) => [t.todoistId, t]));
  for (const p of projects) {
    // One that went to a job last time still goes there.
    const jobId = data.tasks.filter((t) => t.projectId === p.id).map((t) => existing.get(t.id)?.jobId).find((id) => id && store.job(id));
    p.choice = jobId ? `job:${jobId}` : listNow(p, data, existing) || guess(p);
  }
  const blocksToo = h('input', { type: 'checkbox', checked: true });
  const timed = data.tasks.filter((t) => /T\d/.test(t.dueDate || '') && t.duration && t.dueDate.slice(0, 10) >= localDate());

  const jobs = planner.openJobs();
  const options = (cur, p) => [
    h('option', { value: `new:${p.id}`, selected: cur === `new:${p.id}` }, `New list: ${p.path.at(-1)}`),
    h('option', { value: '', selected: cur === '' }, 'To-Do, no list'),
    h('option', { value: 'skip', selected: cur === 'skip' }, 'Skip (don\'t import)'),
    h('optgroup', { label: 'Lists' }, planner.lists().map((x) => h('option', { value: `proj:${x.id}`, selected: cur === `proj:${x.id}` }, x.name))),
    h('optgroup', { label: 'Jobs' }, [...jobs, ...store.jobs().filter((j) => isDone(j) && cur === `job:${j.id}`)].map((j) => h('option', { value: `job:${j.id}`, selected: cur === `job:${j.id}` }, planner.jobName(j.id)))),
  ];
  const rows = h('div', projects.map((p) => h('div.td-map', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 260px)', gap: '12px', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--line)' } },
    h('span', h('span', { style: { fontWeight: 500 } }, p.path.at(-1)), h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, `${p.path.slice(0, -1).join(' › ') || 'Todoist'} · ${plural(p.count, 'task')}`)),
    h('select.input', { 'aria-label': `Where ${p.path.join(' › ')} goes`, onchange: (e) => { p.choice = e.target.value; } }, options(p.choice, p)))));

  const { close } = openSheet({
    title: 'Import from Todoist',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p', { style: { margin: 0 } }, `${plural(data.tasks.length, 'open task')} from ${plural(projects.length, 'Todoist project')}. Choose where each project's tasks go. Undated tasks wait in their list as ideas. Dated ones go on To-Do.`),
      existing.size ? h('p.notice', `${plural(existing.size, 'task')} came from Todoist before. They keep what you've changed here, including their list. Any new ones are added.`) : null,
      rows,
      timed.length ? h('label', { style: { display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' } }, h('span.switch', blocksToo, h('span')),
        h('span', `Also put ${plural(timed.length, 'timed task')} from today on onto the calendar as blocks`, h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, 'Your Todoist time blocks, with their times and durations.'))) : null),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: async () => {
        const n = await run(data, projects, blocksToo.checked);
        close();
        toast(`Imported ${plural(n.tasks, 'task')}${n.blocks ? ` and ${plural(n.blocks, 'block')}` : ''} from Todoist${n.moved ? `. ${plural(n.moved, 'task')} moved to ${n.moved === 1 ? 'its' : 'their'} list` : ''}`);
      } }, 'Import'),
    ],
  });
}

async function run(data, projects, makeBlocks) {
  const choice = new Map(projects.map((p) => [p.id, p.choice]));
  const now = new Date().toISOString();
  const ops = [];
  // Lists to make, in their Todoist group.
  const lists = planner.lists();
  let made = 0;
  // A new list goes where the other lists from the same part of Todoist are now, in case that group was renamed.
  const groupOf = (p) => {
    const usual = GROUP_OF[p.path[0].toLowerCase()] || 'Business';
    const near = projects.filter((x) => x.path[0] === p.path[0] && x.choice?.startsWith('proj:')).map((x) => planner.project(x.choice.slice(5))?.group).filter(Boolean);
    return !near.length || near.includes(usual) ? usual : near[0];
  };
  for (const p of projects) {
    if (!p.choice.startsWith('new:') || !p.count) continue;
    const name = p.path.at(-1);
    const base = slug(name) || 'list';
    let id = base; for (let i = 2; lists.some((l) => l.id === id); i++) id = `${base}-${i}`;
    const group = groupOf(p);
    const activityId = GROUP_OF[p.path[0].toLowerCase()] === 'Workshop' && store.activity('workshop-improvement') ? 'workshop-improvement' : null;
    lists.push({ id, name, group, cat: { Workshop: 'shop', Personal: 'pers' }[GROUP_OF[p.path[0].toLowerCase()]] || 'admin', activityId, partId: null });
    choice.set(p.id, `proj:${id}`);
    made++;
  }
  if (made) ops.push({ type: 'merge', coll: 'settings', id: 'main', data: { projects: lists } });
  const kids = new Map();
  for (const t of data.tasks) if (t.parentId) { if (!kids.has(t.parentId)) kids.set(t.parentId, []); kids.get(t.parentId).push(t); }
  let order = Date.now();
  let nTasks = 0; let nBlocks = 0; let nMoved = 0;
  for (const t of data.tasks) {
    if (t.parentId) continue; // subtasks become the parent's checklist
    const c = choice.get(t.projectId) ?? '';
    if (c === 'skip') continue;
    const owner = c.startsWith('job:') ? { jobId: c.slice(4), projectId: null } : c.startsWith('proj:') ? { jobId: null, projectId: c.slice(5) } : { jobId: null, projectId: null };
    const job = owner.jobId && store.job(owner.jobId);
    const phase = job ? guessPhase(`${t.section || ''}\n${t.content}`) : null;
    const repeat = repeatOf(t.recurring);
    const notes = [t.description || '', t.recurring && !repeat ? `Todoist repeat: ${t.recurring}` : ''].filter(Boolean).join('\n\n');
    const due = t.dueDate ? t.dueDate.slice(0, 10) : null;
    const id = `td_${t.id}`;
    const before = store.task(id);
    if (before) {
      if (!before.jobId && !isSorted(before) && !owner.jobId && owner.projectId && before.projectId !== owner.projectId) {
        // To its list. Whether it's on To-Do follows from its Todoist date, unless that was already set here.
        const todo = before.todo ?? (!!due || !!before.due || !!before.blockId);
        ops.push({ type: 'merge', coll: 'tasks', id, data: { ...settle(before, { projectId: owner.projectId, todo }), updatedAt: now } });
        nMoved++;
      }
      continue;
    }
    const rolling = !owner.jobId && due && due <= localDate() && !t.recurring;
    const data1 = {
      title: t.content, ...owner, phase: job && (job.phases || []).some((p) => p.n === phase) ? phase : null,
      estMinutes: t.duration ? parseDuration(t.duration.replace(/\s+/g, '')) : null, due: rolling || (!owner.jobId && /T\d/.test(t.dueDate || '') && !t.recurring) ? null : due, ...(owner.jobId ? {} : { todo: !!due || !owner.projectId }), priority: Number(String(t.priority || 'p4').slice(1)) || 4,
      repeat, notes, checklist: (kids.get(t.id) || []).map((k) => ({ text: k.content, done: false })),
      blockId: null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: order++,
      source: 'todoist', todoistId: t.id, createdAt: now, updatedAt: now,
    };
    // A timed Todoist task becomes a block too (from today on).
    if (makeBlocks && /T\d/.test(t.dueDate || '') && t.duration && due >= localDate()) {
      const d = new Date(t.dueDate);
      const a = d.getHours() * 60 + d.getMinutes();
      const len = parseDuration(t.duration.replace(/\s+/g, '')) || 60;
      const bid = `tdb_${t.id}`;
      ops.push({ coll: 'blocks', id: bid, data: { ...planner.blockData({ title: t.content, ...owner, phase: data1.phase, date: due, a, b: a + len }), start: isoAt(due, a), end: isoAt(due, a + len), createdAt: now, updatedAt: now } });
      data1.blockId = bid;
      nBlocks++;
    }
    ops.push({ coll: 'tasks', id, data: data1 });
    nTasks++;
  }
  await store.importDocs(ops);
  return { tasks: nTasks, blocks: nBlocks, moved: nMoved };
}

export { clear };
