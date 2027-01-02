// ScratchPad files: their rows (on ScratchPad, a job and a client), the client and job fields, and
// importing the .json files of the three old apps.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { navigate } from '../lib/router.js';
import { shortDate, plural } from '../lib/format.js';
import { isDone } from '../lib/job-lists.js';
import { copyName } from '../lib/copy-job.js';
import { APPS, appOf, readData, detectApp, summary, writtenFor, exportData, fileName, freeName } from '../lib/scratch.js';
import { openMenu, menuFrom } from './menu.js';
import { openSheet } from './sheet.js';

export const filePath = (f) => `/scratchpad/${f.app}/${f.id}`;
export const newestFirst = (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '');

/** The job and client a file is on now. A job deleted since leaves it with the client. */
export function placeOf(f) {
  const job = store.job(f.jobId);
  return { job, client: store.client(job ? job.clientId : f.clientId) };
}

// ---------- Rows ----------
/** `place`: say which client it's for, where the list doesn't already. */
export function fileRow(f, { place = false } = {}) {
  const data = readData(f.app, f.data);
  const { job, client } = placeOf(f);
  const about = [summary(f.app, data), place ? client?.name || (!job && writtenFor(f.app, data)) || null : null, `changed ${shortDate(f.updatedAt)}`].filter(Boolean).join(' · ');
  return h('div.scratch-row', { oncontextmenu: (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, fileMenu(f)); } },
    h('a.scratch-link', { href: `#${filePath(f)}` }, h('strong', f.name), h('span.muted', about)),
    h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${f.name}`, 'aria-haspopup': 'menu', onclick: (e) => menuFrom(e.currentTarget, fileMenu(f)) }, icon('more')));
}

/** `onDelete` runs before the file goes, `onOpen` false leaves out Open. */
export function fileMenu(f, { open = true, onDelete } = {}) {
  return [
    open ? { label: 'Open', icon: 'edit', onClick: () => navigate(filePath(f)) } : null,
    { label: 'Duplicate', icon: 'duplicate', onClick: () => {
      const { id, createdAt, updatedAt, ...rest } = f;
      const name = copyName(f.name, store.scratchFiles().map((x) => x.name));
      navigate(filePath({ app: f.app, id: store.create('scratchFiles', { ...rest, name }, `Added ${name}`) }));
    } },
    { label: 'Download a copy', icon: 'download', onClick: () => download(f) },
    { label: 'Delete', icon: 'trash', danger: true, onClick: () => { onDelete?.(); store.remove('scratchFiles', f.id, `Deleted ${f.name}`); } },
  ];
}

function download(f) {
  const { job, client } = placeOf(f);
  const data = exportData(f.app, readData(f.app, f.data), { client: client?.name, job: job?.name });
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: fileName(f.name) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The ScratchPad tab of a job. */
export function jobFiles(job) {
  const files = store.scratchForJob(job.id).sort(newestFirst);
  return h('div.scratch-groups', APPS.map((a) => {
    const mine = files.filter((f) => f.app === a.id);
    return h('section.card.pad',
      h('div.card-head', h('h2.section-title', a.label), h('a.btn', { href: `#/scratchpad/${a.id}/new?job=${job.id}` }, icon('plus', { size: 18 }), `New ${a.one}`)),
      mine.length ? mine.map((f) => fileRow(f)) : h('p.muted', { style: { margin: 0 } }, 'None on this job yet.'));
  }), h('div', importButton({ jobId: job.id, clientId: job.clientId })));
}

/** Files saved to a client but not to a job, on the client's page. */
export function clientFiles(client) {
  const files = store.scratchFiles().filter((f) => !store.job(f.jobId) && f.clientId === client.id).sort(newestFirst);
  if (!files.length) return null;
  return h('div.card.pad', { style: { marginTop: '20px' } }, h('p.eyebrow', { style: { marginBottom: '8px' } }, 'ScratchPad files not on a job yet'), files.map((f) => fileRow(f)));
}

// ---------- Client and job ----------
/** Two fields that go together: a job brings its client, and a client narrows the jobs. `at` is changed in place. */
export function placeFields(at, onChange = () => {}) {
  const box = h('div.place-fields');
  const opt = (v, label, cur) => h('option', { value: v, selected: v === (cur || '') }, label);
  function draw(focus) {
    const clients = store.clients().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const name = (j) => (at.clientId ? j.name : planner.jobName(j.id));
    const open = planner.openJobs().filter((j) => !at.clientId || j.clientId === at.clientId);
    // Every finished job in one list would be hundreds: they show once a client is picked.
    const done = store.jobs().filter((j) => isDone(j) && (at.clientId ? j.clientId === at.clientId : j.id === at.jobId)).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
    const client = h('select.input', { 'data-k': 'client', onchange: () => {
      at.clientId = client.value || null;
      if (at.jobId && store.job(at.jobId)?.clientId !== at.clientId) at.jobId = null;
      draw('client'); onChange();
    } }, opt('', 'No client', at.clientId), clients.map((c) => opt(c.id, c.name || 'Unnamed client', at.clientId)));
    const job = h('select.input', { 'data-k': 'job', onchange: () => {
      at.jobId = job.value || null;
      if (at.jobId) at.clientId = store.job(at.jobId).clientId || null;
      draw('job'); onChange();
    } }, opt('', 'No job yet', at.jobId), open.map((j) => opt(j.id, name(j), at.jobId)),
      done.length ? h('optgroup', { label: 'Finished' }, done.map((j) => opt(j.id, name(j), at.jobId))) : null);
    clear(box).append(h('label.field', 'Client', client), h('label.field', 'Job', job));
    if (focus) box.querySelector(`[data-k="${focus}"]`).focus();
  }
  draw();
  return box;
}

// ---------- Import ----------
export function importButton(at = {}) {
  const input = h('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true, onchange: async () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) importSheet(await Promise.all(files.map(readFile)), at);
  } });
  return h('span', h('button.btn', { type: 'button', onclick: () => input.click() }, icon('upload', { size: 18 }), 'Import .json files'), input);
}

async function readFile(file) {
  const name = file.name.replace(/\.json$/i, '');
  try {
    const raw = JSON.parse(await file.text());
    const app = detectApp(raw);
    if (!app) return { file: file.name };
    const data = readData(app, raw);
    // A layout's own name can have characters a file name can't, as in "Tops/Decks".
    return { file: file.name, app, data, name: (app === 'spacing' && data.partCombination.trim()) || name };
  } catch { return { file: file.name }; }
}

function importSheet(read, { jobId = null, clientId = null }) {
  const at = { jobId, clientId };
  const good = read.filter((r) => r.app);
  const bad = read.filter((r) => !r.app);
  const same = (r) => store.scratchFiles().find((f) => f.app === r.app && JSON.stringify(readData(f.app, f.data)) === JSON.stringify(r.data));
  for (const r of good) { r.already = same(r); r.on = !r.already; }
  const go = h('button.btn.primary', { type: 'button', onclick: run });
  const label = () => { const n = good.filter((r) => r.on).length; go.textContent = n ? `Import ${plural(n, 'file')}` : 'Import'; go.disabled = !n; };
  const said = [...new Set(good.map((r) => writtenFor(r.app, r.data)).filter(Boolean))];
  const { close } = openSheet({
    title: 'Import into ScratchPad',
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      good.length ? h('div', h('p', { style: { margin: '0 0 10px' } }, good.length > 1 ? 'Which client and job are these for?' : 'Which client and job is this for?', said.length ? h('span.muted', ` The ${good.length > 1 ? 'files say' : 'file says'} ${said.join('; ')}.`) : null), placeFields(at)) : null,
      good.length ? h('div', good.map((r) => h('div.import-row',
        h('input.tick-box', { type: 'checkbox', checked: r.on, 'aria-label': `Import ${r.file}`, onchange: (e) => { r.on = e.target.checked; label(); } }),
        h('label.field', appOf(r.app).label, h('input.input', { value: r.name, oninput: (e) => { r.name = e.target.value; } }),
          h('span.hint', summary(r.app, r.data)),
          r.already ? h('span.hint.warn-line', icon('warn', { size: 16 }), `Already saved as ${r.already.name}`) : null)))) : null,
      bad.length ? h('div', { role: 'alert' }, h('p', { style: { margin: 0 } }, icon('warn', { size: 16 }), ` Can't import ${bad.map((r) => r.file).join(', ')}. Only .json files saved by FixtureSpacingCalculator, CutListTracker and LumberTracker work here.`)) : null),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, good.length ? 'Cancel' : 'Close'), good.length ? go : null].filter(Boolean),
  });
  label();

  function run() {
    const taken = store.scratchFiles().filter((f) => (f.jobId || null) === at.jobId).map((f) => f.name);
    const ops = good.filter((r) => r.on).map((r) => {
      const name = freeName(r.name.trim() || fileName(r.file).replace(/\.json$/, ''), taken);
      taken.push(name);
      return { type: 'create', coll: 'scratchFiles', data: { app: r.app, name, ...at, data: r.data } };
    });
    close();
    store.batch(ops, `Imported ${plural(ops.length, 'file')}`);
    // Land where they can be seen.
    if (location.hash.startsWith('#/scratchpad') && !ops.some((o) => location.hash === `#/scratchpad/${o.data.app}`)) navigate(`/scratchpad/${ops[0].data.app}`);
  }
}
