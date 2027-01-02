// "Merge with another job": pick the other job, see what will move and what the numbers become, then merge.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { money, hours, rate, plural, shortDate } from '../lib/format.js';
import * as store from '../data/store.js';
import { previewMerge, mergeJobs } from '../data/merge.js';
import { jobActuals, jobProfit } from '../lib/profit.js';
import { isDone, statusLabel } from '../lib/job-lists.js';
import { jobSpan } from '../lib/schedule.js';
import { entryMinutes } from '../lib/time.js';
import { openSheet } from './sheet.js';
import { toast } from './toast.js';

/** The client's other jobs, open ones first, then newest. */
export function mergeChoices(job) {
  return store.jobsForClient(job.clientId).filter((j) => j.id !== job.id)
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (b.startDate || '').localeCompare(a.startDate || '') || a.name.localeCompare(b.name));
}

export function openMergeSheet(jobId, { onMerged }) {
  const me = store.job(jobId);
  const others = mergeChoices(me);
  let otherId = others.length === 1 ? others[0].id : null;
  let keepId = jobId;
  let name = null; // typed by hand; until then the kept job's name
  const fromId = () => (keepId === jobId ? otherId : jobId);

  const pick = h('select.input', { onchange: () => { otherId = pick.value || null; keepId = jobId; name = null; draw(); } },
    h('option', { value: '', disabled: true, selected: !otherId }, 'Choose a job'),
    others.map((j) => h('option', { value: j.id, selected: j.id === otherId }, `${j.name} · ${statusLabel(j.status)}${j.quoteCents == null ? '' : ` · ${money(j.quoteCents)}`}`)));
  const rest = h('div.merge-rest');
  const go = h('button.btn.primary', { type: 'button', onclick: () => {
    if (!mergeJobs(keepId, fromId(), name)) { toast('One of the jobs is no longer there.'); return; }
    close();
    onMerged(keepId);
  } }, icon('merge', { size: 18 }), 'Merge jobs');

  function draw() {
    clear(rest);
    go.disabled = !otherId;
    if (!otherId) return;
    const other = store.job(otherId);
    const keepRow = (j) => h('label.cf-row', h('input', { type: 'radio', name: 'merge-keep', checked: j.id === keepId, onchange: () => { keepId = j.id; name = null; draw(); rest.querySelector('input:checked')?.focus(); } }), h('span', j.name));
    const title = h('input.input', { value: name ?? store.job(keepId).name, oninput: () => { name = title.value; showPreview(); } });
    const preview = h('div.merge-rest');
    const showPreview = () => { clear(preview).append(...previewParts(previewMerge(keepId, fromId(), name))); };
    rest.append(
      h('fieldset.cf-pick', h('legend', 'Which job stays?'), keepRow(me), keepRow(other)),
      h('label.field', 'Name of the merged job', title),
      preview);
    showPreview();
  }

  const { close, el } = openSheet({
    title: 'Merge two jobs',
    body: h('div.merge-rest',
      h('label.field', `Merge ${me.name} with`, pick),
      rest),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), go],
  });
  el.classList.add('merge-sheet');
  draw();
}

function previewParts(p) {
  if (!p) return [h('p.muted', 'One of the jobs is no longer there.')];
  const { keep, from, job, theirs } = p;
  const s = store.settings();
  const figs = [store.profitFor(keep), store.profitFor(from), jobProfit(job, jobActuals(job, p.both), s)];
  const jobs = [keep, from, job];
  const row = (label, cells) => h('tr', h('th', { scope: 'row' }, label), cells.map((c) => h('td.r.num', c)));
  const table = h('table.table.merge-table',
    h('thead', h('tr', h('th', h('span.sr-only', 'Figure')), h('th.r', { scope: 'col' }, keep.name), h('th.r', { scope: 'col' }, from.name), h('th.r', { scope: 'col' }, 'Together'))),
    h('tbody',
      row('Quote', jobs.map((j) => money(j.quoteCents))),
      row('Time estimate', figs.map((f) => (f.estMinutes ? `${hours(f.estMinutes)} h` : '—'))),
      row('Material estimate', jobs.map((j) => money(j.materialsEstimateCents))),
      row('Hours so far', figs.map((f) => `${hours(f.minutes)} h`)),
      row('Materials so far', figs.map((f) => money(f.materialsCents))),
      row(isDone(job) ? 'Final rate' : 'Projected rate', figs.map((f) => rate(f.projectedRate)))));

  const time = [...theirs.timeEntries, ...theirs.leadEntries];
  const moving = [
    time.length ? `${plural(time.length, 'time entry', 'time entries')} (${hours(time.reduce((n, t) => n + entryMinutes(t), 0))} h)` : null,
    theirs.stockMoves.length ? plural(theirs.stockMoves.length, 'stock pull or return', 'stock pulls and returns') : null,
    theirs.jobCosts.length ? plural(theirs.jobCosts.length, 'other cost') : null,
    theirs.tasks.length ? plural(theirs.tasks.length, 'task') : null,
    theirs.blocks.filter((b) => !b.deleted).length ? plural(theirs.blocks.filter((b) => !b.deleted).length, 'calendar block') : null,
    theirs.deliveries.length ? plural(theirs.deliveries.length, 'delivery', 'deliveries') : null,
    theirs.scratchFiles.length ? plural(theirs.scratchFiles.length, 'ScratchPad file') : null,
    from.changeOrders?.length ? plural(from.changeOrders.length, 'change order') : null,
    from.notes?.trim() ? 'its notes' : null,
  ].filter(Boolean);
  const dates = (j) => { const sp = jobSpan(j); return sp ? `${shortDate(sp.start)} to ${shortDate(sp.end)}` : ''; };
  const facts = [
    moving.length ? `Moves over from ${from.name}: ${moving.join(', ')}.` : `Nothing is recorded on ${from.name} yet, so only its quote, estimates and phases move over.`,
    `Phases with the same name become one, with the tasks and hours of both.${p.added.length ? ` Added: ${p.added.join(', ')}.` : ''}`,
    p.renamed ? `${plural(p.renamed, 'task')} on both jobs ${p.renamed === 1 ? 'gets' : 'get'} “(${from.name})” after the title, so you can tell them apart.` : null,
    keep.status !== from.status ? `The status stays ${statusLabel(keep.status)}. ${from.name} is ${statusLabel(from.status)}.` : null,
    p.schedule === 'keep' ? `The Schedule keeps the dates of ${keep.name}, ${dates(keep)}.${jobSpan(from) ? ` The bar for ${from.name} (${dates(from)}) comes off.` : ''}` : p.schedule === 'from' ? `The Schedule uses the dates of ${from.name}, ${dates(from)}.` : null,
    p.unlinked.length ? `${p.unlinked.join(', ')} ${p.unlinked.length === 1 ? 'keeps its' : 'keep their'} dates but no longer ${p.unlinked.length === 1 ? 'follows' : 'follow'} another job.` : null,
    `${from.name} then comes off your jobs list. You can undo this right after merging, but not once the hub has been closed or reloaded.`,
  ].filter(Boolean);
  return [h('div', { style: { overflowX: 'auto' } }, table), h('ul.merge-facts', facts.map((f) => h('li', f)))];
}
