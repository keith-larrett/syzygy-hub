// Todoist import: open tasks from an export file (format 'syzygy-hub-import', kind 'todoist').
// Each Todoist project is mapped to a hub job, a hub project, the Inbox, or skipped; the hub guesses
// from the project's place in Todoist (Personal > CNC, Workshop > 3D Prints, Syzygy Woodworks > client > job).
// Tasks keep their Todoist id (td_…), so importing again updates instead of duplicating.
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

export const isTodoistFile = (d) => d?.format === 'syzygy-hub-import' && d.kind === 'todoist' && Array.isArray(d.tasks);

const PERSONAL = { investing: 'investing', cnc: 'cnc', 'career capital': 'career', 'software development': 'software', woodturning: 'woodturning' };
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
  if (top === 'personal') return `proj:${PERSONAL[second] || 'personal'}`;
  if (top === 'workshop') return 'proj:workshop';
  if (top === 'syzygy woodworks') {
    const last = p.path.at(-1).toLowerCase();
    if (BUSINESS[last] || BUSINESS[second]) return `proj:${BUSINESS[last] || BUSINESS[second]}`;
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

export function openTodoistImport(data) {
  const projects = data.projects.map((p) => ({ ...p, count: data.tasks.filter((t) => t.projectId === p.id && !t.parentId).length, choice: null }));
  const existing = new Map(store.tasks().filter((t) => t.todoistId).map((t) => [t.todoistId, t]));
  for (const p of projects) p.choice = existing.size && data.tasks.some((t) => t.projectId === p.id && existing.has(t.id)) ? ownerValue(existing.get(data.tasks.find((t) => t.projectId === p.id && existing.has(t.id)).id)) : guess(p);
  const blocksToo = h('input', { type: 'checkbox', checked: true });
  const timed = data.tasks.filter((t) => /T\d/.test(t.dueDate || '') && t.duration && t.dueDate.slice(0, 10) >= localDate());

  const jobs = planner.openJobs();
  const options = (cur) => [
    h('option', { value: '', selected: cur === '' }, 'Inbox'),
    h('option', { value: 'skip', selected: cur === 'skip' }, 'Skip (don\'t import)'),
    h('optgroup', { label: 'Projects' }, store.settings().projects.map((x) => h('option', { value: `proj:${x.id}`, selected: cur === `proj:${x.id}` }, x.name))),
    h('optgroup', { label: 'Jobs' }, [...jobs, ...store.jobs().filter((j) => isDone(j) && cur === `job:${j.id}`)].map((j) => h('option', { value: `job:${j.id}`, selected: cur === `job:${j.id}` }, planner.jobName(j.id)))),
  ];
  const rows = h('div', projects.map((p) => h('div.td-map', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 260px)', gap: '12px', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--line)' } },
    h('span', h('span', { style: { fontWeight: 500 } }, p.path.at(-1)), h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, `${p.path.slice(0, -1).join(' › ') || 'Todoist'} · ${plural(p.count, 'task')}`)),
    h('select.input', { 'aria-label': `Where ${p.path.join(' › ')} goes`, onchange: (e) => { p.choice = e.target.value; } }, options(p.choice)))));

  const { close } = openSheet({
    title: 'Import from Todoist',
    body: h('div', { style: { display: 'grid', gap: '14px' } },
      h('p', { style: { margin: 0 } }, `${plural(data.tasks.length, 'open task')} from ${plural(projects.length, 'Todoist project')}. Choose where each project's tasks go. A client job that isn't in the hub yet can go to the Inbox; move them later from the task editor.`),
      existing.size ? h('p.notice', `${plural(existing.size, 'task')} came from Todoist before. Importing again updates them and adds any new ones.`) : null,
      rows,
      timed.length ? h('label', { style: { display: 'flex', gap: '12px', alignItems: 'center', minHeight: '44px' } }, h('span.switch', blocksToo, h('span')),
        h('span', `Also put ${plural(timed.length, 'timed task')} from today on onto the calendar as blocks`, h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, 'Your Todoist time blocks, with their times and durations.'))) : null),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: async () => {
        const n = await run(data, projects, blocksToo.checked);
        close();
        toast(`Imported ${plural(n.tasks, 'task')}${n.blocks ? ` and ${plural(n.blocks, 'block')}` : ''} from Todoist`);
      } }, 'Import'),
    ],
  });
}

function ownerValue(t) { return t.jobId ? `job:${t.jobId}` : t.projectId ? `proj:${t.projectId}` : ''; }

async function run(data, projects, makeBlocks) {
  const choice = new Map(projects.map((p) => [p.id, p.choice]));
  const now = new Date().toISOString();
  const ops = [];
  const kids = new Map();
  for (const t of data.tasks) if (t.parentId) { if (!kids.has(t.parentId)) kids.set(t.parentId, []); kids.get(t.parentId).push(t); }
  let order = Date.now();
  let nTasks = 0; let nBlocks = 0;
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
    const data1 = {
      title: t.content, ...owner, phase: job && (job.phases || []).some((p) => p.n === phase) ? phase : null,
      estMinutes: t.duration ? parseDuration(t.duration.replace(/\s+/g, '')) : null, due, priority: Number(String(t.priority || 'p4').slice(1)) || 4,
      repeat, notes, checklist: (kids.get(t.id) || []).map((k) => ({ text: k.content, done: false })),
      blockId: before?.blockId || null, done: false, doneAt: null, carriedTo: null, carriedFrom: null, order: before?.order ?? order++,
      source: 'todoist', todoistId: t.id, createdAt: before?.createdAt || now, updatedAt: now,
    };
    // A timed Todoist task becomes a block too (from today on).
    if (makeBlocks && /T\d/.test(t.dueDate || '') && t.duration && due >= localDate() && !before?.blockId) {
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
  return { tasks: nTasks, blocks: nBlocks };
}

export { clear };
