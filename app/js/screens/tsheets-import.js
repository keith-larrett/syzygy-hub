// Import a TSheets timesheet CSV (Settings > Import). Each TSheets job is matched to a hub job,
// or a new one is made (no quote yet; add it later to see the job's rate). Overhead keeps its
// TSheets category; design notes that name a job ("Nikki Vandenbord - Bedroom Built-In") are
// linked to that job as lead and design time. Importing the same file twice never duplicates,
// and entries already in the hub (perhaps with a phase you fixed) are left alone. Hours that look
// like ones typed or clocked in the hub are listed next to them, to skip or bring in one by one.
import { h, clear } from '../lib/h.js';
import { hours, plural, shortDate } from '../lib/format.js';
import * as store from '../data/store.js';
import { phasesFromTemplate } from '../data/template.js';
import { tsheetsRows, convert, slug, guessJob, hubMatches } from '../lib/tsheets.js';
import { jobMatcher, words } from '../lib/history.js';
import { addDays, isRunning, entryMinutes } from '../lib/time.js';
import { targetLabel } from '../data/clock.js';
import { PAST } from '../lib/activities.js';
import { openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

/** Returns false if the text isn't a TSheets export. */
export function openTsheetsImport(text) {
  const rows = tsheetsRows(text);
  if (!rows) return false;
  const conv = convert(rows);
  if (!conv.entries.length) return false;
  const s = store.settings();
  const saved = s.tsheetsJobMap || {};
  const hubJobs = store.jobs().filter((j) => j.legacy?.source !== 'airtable')
    .sort((a, b) => (b.startDate || b.createdAt || '').localeCompare(a.startDate || a.createdAt || ''));
  const label = (j) => `${store.client(j.clientId)?.name || 'No client'} · ${j.name}`;

  // Default choice per TSheets job: what you picked last time, then a job made by an earlier import, then a name match.
  const choice = new Map();
  for (const tj of conv.jobs) {
    const id = (saved[tj.key] && store.job(saved[tj.key]) && saved[tj.key])
      || (store.job(`ts-${tj.key}`) && `ts-${tj.key}`)
      || guessJob(tj, hubJobs, store.clients()) || '';
    choice.set(tj.key, id);
  }

  const jobMin = conv.entries.filter((e) => e.tsJob).reduce((a, e) => a + e.minutes, 0);
  const ohMin = conv.entries.filter((e) => !e.tsJob).reduce((a, e) => a + e.minutes, 0);
  const fresh = conv.entries.filter((e) => !store.timeEntry(e.id));
  const already = conv.entries.length - fresh.length;
  const guessed = conv.entries.filter((e) => e.phaseGuessed).length;

  const table = h('table.table',
    h('thead', h('tr', h('th', 'TSheets job'), h('th.r', 'Hours'), h('th', 'Goes to'))),
    h('tbody', conv.jobs.map((tj) => {
      const ownJobs = hubJobs.filter((j) => j.id !== `ts-${tj.key}`);
      const cur = choice.get(tj.key);
      return h('tr',
        h('td', h('span.title', `${tj.client} · ${tj.name}`), h('span.sub', `${shortDate(tj.first)} – ${shortDate(tj.last)} · ${plural(tj.count, 'entry', 'entries')}`)),
        h('td.r.num', hours(tj.minutes)),
        h('td', h('select.input', { 'aria-label': `Hub job for ${tj.label}`, style: { minWidth: '240px' }, onchange: (e) => { choice.set(tj.key, e.target.value); drawChecks(); } },
          h('option', { value: '', selected: !cur }, `New job: ${tj.client} · ${tj.name}`),
          store.job(`ts-${tj.key}`) ? h('option', { value: `ts-${tj.key}`, selected: cur === `ts-${tj.key}` }, `${label(store.job(`ts-${tj.key}`))} (from TSheets)`) : null,
          ownJobs.map((j) => h('option', { value: j.id, selected: j.id === cur }, label(j))))));
    })));

  // Entries that may already be in the hub. What you tick stays ticked when a job's target changes.
  const mine = store.timeEntries().filter((t) => t.source !== 'tsheets' && !isRunning(t));
  const ticked = new Map();
  let found = new Map();
  const skipped = (e) => found.has(e.id) && !(ticked.get(e.id) ?? !found.get(e.id).skip);
  const toImport = () => fresh.filter((e) => !skipped(e));
  const checks = h('div.ts-checks');
  const go = h('button.btn.primary', { type: 'button', onclick: () => { const list = toImport(); close(); run(list); } });
  const clockAt = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const when = (e) => (e.start && e.end ? `${clockAt(e.start)} to ${clockAt(e.end)}, ${hours(entryMinutes(e))} h` : `${hours(entryMinutes(e))} h, no start or end`);
  const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const oneLine = (t) => String(t || '').replace(/\s*\n\s*/g, ' · ');
  const tsLabel = (e) => {
    if (!e.tsJob) return conv.overhead.find((o) => o.id === e.overhead)?.name || 'Overhead';
    const j = store.job(choice.get(e.tsJob));
    return j ? label(j) : conv.jobs.find((x) => x.key === e.tsJob).label;
  };
  const summary = h('p', { role: 'status', style: { margin: 0 } });
  const drawTotals = () => {
    const list = fresh.filter((e) => found.has(e.id));
    const out = list.filter(skipped);
    summary.textContent = `${out.length} skipped (${hours(out.reduce((a, e) => a + e.minutes, 0))} h), ${list.length - out.length} imported. Tick an entry to bring it in as well.`;
    const n = toImport().length;
    go.textContent = `Import ${plural(n, 'entry', 'entries')}`;
    go.disabled = !n;
  };
  function drawChecks() {
    found = hubMatches(fresh.map((e) => ({ ...e, target: e.tsJob ? choice.get(e.tsJob) || null : 'overhead' })), mine);
    clear(checks);
    if (found.size) {
      checks.append(
        h('h3', { style: { margin: 0 } }, `${plural(found.size, 'entry', 'entries')} may already be in the Hub`), summary,
        h('div.ts-check-list', fresh.filter((e) => found.has(e.id)).sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || '')).map((e) => {
          const f = found.get(e.id);
          const state = h('span.ts-state');
          const word = () => { state.textContent = skipped(e) ? 'Skipped' : 'Imported'; };
          word();
          return h('label.ts-check',
            h('span.ts-tick', h('input', { type: 'checkbox', checked: !skipped(e), 'aria-label': `Import ${tsLabel(e)}, ${dayName(e.date)}, ${when(e)}`, onchange: (ev) => { ticked.set(e.id, ev.target.checked); word(); drawTotals(); } }), state),
            h('span', h('b', `${dayName(e.date)} · ${tsLabel(e)}`),
              h('span.sub', `TSheets: ${when(e)}${e.note ? ` · ${oneLine(e.note)}` : ''}`),
              f.hub.map((t) => h('span.sub', `Hub: ${when(t)} · ${targetLabel(t)}${t.note ? ` · ${oneLine(t.note)}` : ''}`)),
              h('span.sub', f.why === 'overlap' ? (f.skip ? 'Same time of day' : 'Only a small part of the time is shared') : f.skip ? 'Same day and job, hours that fit' : 'Same day and job, but different hours')));
        })));
    }
    drawTotals();
  }

  const { close } = openSheet({
    title: 'Import TSheets time',
    body: h('div', { style: { display: 'grid', gap: '12px' } },
      h('p', { style: { margin: 0 } }, `${plural(conv.entries.length, 'entry', 'entries')} from ${shortDate(conv.from)} to ${shortDate(conv.to)}: ${hours(jobMin)} h on ${plural(conv.jobs.length, 'job')}, ${hours(ohMin)} h overhead (${conv.overhead.map((o) => o.name).join(', ')}).`),
      already ? h('p.muted', { style: { margin: 0 } }, `${already} entries are already in the hub and are left as they are.`) : null,
      h('p.muted', { style: { margin: 0 } }, `Check where each job goes. New jobs come in with the starter phases and no quote; add the quote to see the job's rate. ${guessed} entries get a phase guessed from the note (for example "Spray clear coat" goes to Finishing); fix any on the Time screen. Money isn't affected by phases.`),
      h('div', { style: { overflowX: 'auto' } }, table),
      checks),
    actions: [
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      go,
    ],
  });
  drawChecks();

  function run(list) {
    const now = new Date().toISOString();
    const ops = [];
    const newClients = new Map();
    const findClient = (name) => {
      const W = words(name).filter((w) => w.length >= 3);
      if (!W.length) return null;
      return store.clients().find((c) => {
        const cw = new Set(words(`${c.name} ${c.contactName || ''}`));
        return cw.has(W.at(-1)) && W.filter((w) => cw.has(w)).length / W.length >= 0.5;
      }) || null;
    };
    const synthJobs = []; const synthClients = [];
    const jobFor = new Map();
    const used = new Set(list.map((e) => e.tsJob));
    for (const tj of conv.jobs) {
      if (!used.has(tj.key)) continue; // all its entries were skipped: don't make an empty job
      let id = choice.get(tj.key);
      if (!id) {
        id = `ts-${tj.key}`;
        if (!store.job(id)) {
          let clientId = findClient(tj.client)?.id;
          if (!clientId) {
            clientId = `ts-client-${slug(tj.client)}`;
            if (!store.client(clientId) && !newClients.has(clientId)) {
              newClients.set(clientId, { name: tj.client, source: 'tsheets', since: tj.first, createdAt: now, updatedAt: now });
            }
          }
          const closed = tj.last < addDays(conv.to, -21);
          const data = {
            clientId, name: tj.name, number: tj.number, type: tj.type, status: closed ? 'closed' : 'in-progress',
            quoteCents: null, materialsEstimateCents: 0, phases: phasesFromTemplate(s.phaseTemplate),
            startDate: tj.first, endDate: closed ? tj.last : null, source: 'tsheets', createdAt: now, updatedAt: now,
          };
          ops.push({ type: 'create', coll: 'jobs', id, data });
          synthJobs.push({ id, ...data });
        }
      }
      jobFor.set(tj.key, id);
    }
    for (const [id, c] of newClients) { ops.push({ type: 'create', coll: 'clients', id, data: c }); synthClients.push({ id, ...c }); }

    // Link design-and-estimate notes to jobs (lead and design, phase 0).
    const about = jobMatcher([...store.jobs(), ...synthJobs], [...store.clients(), ...synthClients]);
    let linked = 0;
    for (const e of list) {
      const { id, tsJob, ...data } = e;
      if (tsJob) data.jobId = jobFor.get(tsJob);
      else if (data.aboutLabel) { data.aboutJobId = about(data.aboutLabel, data.date); if (data.aboutJobId) linked++; else data.aboutJobId = null; }
      ops.push({ type: 'create', coll: 'timeEntries', id, data: { ...data, createdAt: now, updatedAt: now } });
    }
    const cats = [...s.overheadCategories];
    for (const o of conv.overhead) if (list.some((e) => e.overhead === o.id) && !cats.some((c) => c.id === o.id)) cats.push({ id: o.id, name: o.name, cat: 'admin', ...(PAST.has(o.id) ? { retired: true } : {}) });
    const map = { ...saved };
    for (const [k, v] of jobFor) map[k] = v;
    ops.push({ type: 'merge', coll: 'settings', id: 'main', data: { overheadCategories: cats, ...(s.activitiesSet ? { activitiesSet: true } : {}), tsheetsJobMap: map } });

    // One undoable step, so a wrong pick can be taken back without touching earlier imports.
    store.batch(ops, `Imported ${plural(list.length, 'time entry', 'time entries')}${synthJobs.length ? `, ${plural(synthJobs.length, 'new job')}` : ''}${linked ? `, ${plural(linked, 'design entry', 'design entries')} linked to jobs` : ''}`);
  }
  return true;
}
