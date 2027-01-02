// Merge one job into another as one undo step (the maths is in lib/merge-jobs.js).
import * as store from './store.js';
import { planMerge } from '../lib/merge-jobs.js';

/** What merging `fromId` into `keepId` would do, or null when either is gone. Nothing is written. */
export function previewMerge(keepId, fromId, name) {
  const keep = store.job(keepId); const from = store.job(fromId);
  if (!keep || !from || keepId === fromId) return null;
  const of = (id) => ({
    timeEntries: store.entriesForJob(id), leadEntries: store.leadEntriesFor(id), stockMoves: store.movesForJob(id), jobCosts: store.costsForJob(id),
    tasks: store.tasksForJob(id), blocks: store.allBlocks().filter((b) => b.jobId === id), deliveries: store.deliveries().filter((d) => d.jobId === id), scratchFiles: store.scratchForJob(id),
  });
  const mine = of(keepId); const theirs = of(fromId);
  const used = [mine.timeEntries, mine.stockMoves, mine.jobCosts, mine.tasks, mine.blocks].flat().map((x) => x.phase).concat(mine.leadEntries.length ? 0 : []);
  const plan = planMerge({ keep, from, name: name?.trim() || keep.name, jobs: store.jobs(), mine: { tasks: mine.tasks, used }, theirs, myBlocks: mine.blocks, jobMap: store.settings().tsheetsJobMap });
  const both = Object.fromEntries(['timeEntries', 'stockMoves', 'jobCosts'].map((k) => [k, [...mine[k], ...plan.records[k]]]));
  return { ...plan, keep, from, theirs, both };
}

export function mergeJobs(keepId, fromId, name) {
  const p = previewMerge(keepId, fromId, name);
  if (!p) return false;
  store.batch(p.ops, `Merged ${p.from.name} into ${p.job.name}`);
  return true;
}
