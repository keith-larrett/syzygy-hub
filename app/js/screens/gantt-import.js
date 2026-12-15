// Import from the old Gantt app (syzygywoodworks.com/apps/gantt). The hub reads the old app's saved
// projects straight from its sync file on the same website (or from its Backup .json file), and
// puts each project's dates onto a hub job: an existing job it matches, a new job, or skip.
// "After finish of" links come across, so dependent jobs keep following. One undoable step.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import { newId } from '../lib/ids.js';
import { resolveOldGantt, oldStatus } from '../lib/schedule.js';
import { phasesFromTemplate } from '../data/template.js';
import { plural } from '../lib/format.js';
import { openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

const SYNC = '../gantt/gantt-sync.php?key=syzygy_projects_v2';
export const isGanttBackup = (d) => Array.isArray(d) && d.length > 0 && d.every((p) => p && 'project' in p && 'client' in p && 'start' in p && 'end' in p);

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['and', 'the'].includes(w));

/** Best hub job for an old Gantt project (client and project name), or null. */
function matchJob(p) {
  let best = null; let bestScore = 0;
  const pw = words(p.project); const cwOld = words(p.client);
  for (const j of store.jobs()) {
    const c = store.client(j.clientId);
    const cw = new Set(words(c?.name));
    const jw = new Set([...words(j.name), ...words(j.legacyName)]);
    const cs = cwOld.filter((w) => cw.has(w)).length;
    const js = pw.filter((w) => jw.has(w)).length;
    if (!cs || (!js && pw.length)) continue;
    let score = cs * 2 + js * 3;
    if (pw.length && js === pw.length && jw.size === js) score += 2; // whole name matches
    if (j.status !== 'closed') score += 1;
    if (j.plan?.ganttId === p.id) score += 100;
    if (score > bestScore || (score === bestScore && (j.startDate || '') > (best?.startDate || ''))) { best = j; bestScore = score; }
  }
  return bestScore >= 5 ? best : null;
}
function matchClient(name) {
  const n = String(name || '').trim().toLowerCase();
  return store.clients().find((c) => c.name?.trim().toLowerCase() === n) || null;
}

/** Fetch the old app's projects from its sync file, then open the import sheet. */
export async function openGanttImport() {
  let data = null;
  try {
    const res = await fetch(SYNC, { cache: 'no-store' });
    const body = await res.json();
    if (body?.ok && Array.isArray(body.data)) data = body.data;
  } catch { /* falls through to the file picker */ }
  if (data && isGanttBackup(data)) { openGanttSheet(data); return; }
  const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'gantt-file' });
  const err = h('p.err', { role: 'alert', style: { color: 'var(--bad)', margin: 0 } });
  const { close } = openSheet({
    title: 'Import old Gantt',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', { style: { margin: 0 } }, 'The hub couldn\'t read the old Gantt app from here (it can when the hub runs on syzygywoodworks.com). In the old Gantt app, click ⬇ Backup, then choose that file.'),
      file, h('label.btn.primary', { for: 'gantt-file', tabindex: '0' }, icon('upload', { size: 18 }), 'Choose the backup file'), err),
  });
  file.addEventListener('change', async () => {
    try {
      const d = JSON.parse(await file.files[0].text());
      if (!isGanttBackup(d)) { err.textContent = 'That isn\'t a backup from the old Gantt app.'; return; }
      close(); openGanttSheet(d);
    } catch { err.textContent = 'That file is not valid JSON.'; }
  });
}

export function openGanttSheet(raw) {
  const wd = store.settings().workDays || [1, 2, 3, 4, 5];
  const projects = resolveOldGantt(raw, wd).map((p, i) => {
    const m = matchJob(p);
    return { ...p, order: i, choice: m ? `job:${m.id}` : p.status === 'Complete' ? 'skip' : 'new' };
  });
  const openJobs = store.jobs().filter((j) => j.status !== 'closed').sort((a, b) => a.name.localeCompare(b.name));
  const options = (cur) => [
    h('option', { value: 'new', selected: cur === 'new' }, 'New job'),
    h('option', { value: 'skip', selected: cur === 'skip' }, 'Skip'),
    h('optgroup', { label: 'Jobs in the hub' }, [...openJobs, ...store.jobs().filter((j) => j.status === 'closed' && cur === `job:${j.id}`)].map((j) => h('option', { value: `job:${j.id}`, selected: cur === `job:${j.id}` }, `${j.name} · ${store.client(j.clientId)?.name || ''}`))),
  ];
  const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
  const byId = new Map(projects.map((p) => [p.id, p]));
  const rows = h('div', projects.map((p) => h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 240px)', gap: '12px', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--line)' } },
    h('span', h('span', { style: { fontWeight: 500 } }, `${p.client} · ${p.project}`),
      h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, `${fmt(p.start)} to ${fmt(p.end)} · ${p.status}${p.dependsOn && byId.get(p.dependsOn) ? ` · after ${byId.get(p.dependsOn).project}` : ''}${p.subTasks?.length ? ` · ${plural(p.subTasks.length, 'task')}` : ''}`)),
    h('select.input', { 'aria-label': `Where ${p.client} · ${p.project} goes`, onchange: (e) => { p.choice = e.target.value; } }, options(p.choice)))));
  const { close } = openSheet({
    title: 'Import old Gantt',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', { style: { margin: 0 } }, `${plural(projects.length, 'project')} in the old Gantt app. Each one's dates go onto a hub job. Jobs the hub already has are matched by client and name; check the matches, then import. "After finish of" links come across, so those jobs keep following.`),
      h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'New jobs get the 13 starter phases, no quote and the old app\'s status. Completed projects are skipped unless they match a hub job. The old app isn\'t changed.'),
      rows),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { const n = run(projects, wd); close(); toast(`Imported ${plural(n, 'project')} from the old Gantt`); } }, 'Import'),
    ],
  });
}

function run(projects, wd) {
  const s = store.settings();
  const ops = [];
  const jobFor = new Map();
  const newClients = new Map();
  // First pass: which hub job each project lands on (so links can point at new jobs too).
  for (const p of projects) {
    if (p.choice === 'skip') continue;
    if (p.choice.startsWith('job:')) { jobFor.set(p.id, p.choice.slice(4)); continue; }
    jobFor.set(p.id, newId());
  }
  let n = 0;
  for (const p of projects) {
    const id = jobFor.get(p.id);
    if (!id) continue;
    const after = p.dependsOn && !p.concurrent ? jobFor.get(p.dependsOn) || null : null;
    const plan = { start: p.start, end: p.end, after, afterType: p.dependsOnType === 'start' ? 'start' : 'finish', order: p.order, ganttId: p.id };
    if (p.choice === 'new') {
      let client = matchClient(p.client);
      let clientId = client?.id || newClients.get(p.client.trim().toLowerCase());
      if (!clientId) {
        clientId = newId();
        newClients.set(p.client.trim().toLowerCase(), clientId);
        ops.push({ type: 'create', coll: 'clients', id: clientId, data: { name: p.client.trim(), contactName: '', email: '', phone: '', address: '', notes: '', source: 'gantt' } });
      }
      ops.push({ type: 'create', coll: 'jobs', id, data: {
        clientId, name: p.project.trim(), type: s.jobTypes?.[0] || 'Built-ins', status: oldStatus(p.status), quoteCents: null, materialsEstimateCents: null,
        startDate: p.start, address: '', phases: phasesFromTemplate(s.phaseTemplate), notes: p.notes || '', plan, source: 'gantt',
      } });
    } else {
      const j = store.job(id);
      ops.push({ type: 'merge', coll: 'jobs', id, data: { plan: { ...(j?.plan || {}), ...plan }, ...(j?.notes || !p.notes ? {} : { notes: p.notes }) } });
    }
    // The old app's tasks on an open project become the job's tasks, due on their start date.
    if (p.status !== 'Complete') {
      const have = new Set(store.tasksForJob(id).map((t) => t.ganttTaskId));
      for (const t of p.subTasks || []) {
        if (have.has(t.id)) continue;
        ops.push({ type: 'create', coll: 'tasks', data: { title: t.name, jobId: id, projectId: null, phase: null, estMinutes: null, due: t.start, priority: 4, repeat: '', notes: t.notes || '', checklist: [], blockId: null, done: t.status === 'Complete', doneAt: null, carriedTo: null, carriedFrom: null, order: Date.now() + n, source: 'gantt', ganttTaskId: t.id } });
      }
    }
    n++;
  }
  if (ops.length) store.batch(ops, `Imported ${plural(n, 'project')} from the old Gantt`);
  return n;
}

export { clear };
