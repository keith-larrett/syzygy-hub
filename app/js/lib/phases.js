// Editing a job's phases and tasks on the job form. Pure functions, tested in tests/phases.test.js.
//
// A job keeps its plan in job.phases[]: { n, name, on, billable, steps: [task titles], ... }.
// `n` is the phase's identity: time entries, tasks, blocks and costs point at it, so it never changes
// when phases are renamed or reordered, and a deleted phase's number is never given to a new one.
// While editing, each phase carries `items` instead of `steps`: [{ title, from }], where `from` is
// { n, title } as saved, or null for a task added in this edit.

const key = (n, title) => `${n}|${title.trim().toLowerCase()}`;

export function toDraft(phases = []) {
  return phases.map(({ steps, ...p }) => ({ ...p, items: (steps || []).map((title) => ({ title, from: { n: p.n, title } })) }));
}

/** Back to the saved shape: blank tasks are dropped, titles trimmed. */
export function fromDraft(draft) {
  return draft.map(({ items, ...p }) => ({ ...p, name: p.name.trim(), steps: items.map((i) => i.title.trim()).filter(Boolean) }));
}

/** A number no phase has, and that nothing recorded on the job (`used`) points at. Never 0 (lead and design). */
export function nextPhaseNumber(phases, used = []) {
  return Math.max(0, ...phases.map((p) => p.n), ...used.filter((n) => Number.isFinite(n))) + 1;
}

/** Move a phase next to another: after it when dragged down, before it when dragged up. */
export function movePhase(draft, from, to) {
  if (from === to || !draft[from] || !draft[to]) return;
  const [p] = draft.splice(from, 1);
  draft.splice(to, 0, p);
}

/** Move a task to position `at` of a phase (null = the end). Positions are as they were before the move. */
export function moveItem(fromPhase, item, toPhase, at = null) {
  const i = fromPhase.items.indexOf(item);
  if (i < 0) return;
  fromPhase.items.splice(i, 1);
  toPhase.items.splice(at == null ? toPhase.items.length : at, 0, item);
}

/**
 * What saving the draft means for the job's real tasks (the ones on the Tasks screen and calendar).
 * A phase's tasks become real ones with "Add starter tasks"; they match by phase and title.
 *   before: the job's saved phases; draft: the edited ones; tasks: the job's tasks.
 * Returns { change: [{ task, title, phase }], add: [{ title, phase }], remove: [task] }.
 * Finished and carried-over tasks are history and never change. New ones are only added to a job
 * that already has its starter tasks.
 */
export function taskChanges(before, draft, tasks) {
  const open = tasks.filter((t) => !t.done && !t.carriedTo);
  const now = draft.flatMap((p) => p.items.filter((i) => i.title.trim()).map((i) => ({ phase: p.n, title: i.title.trim(), from: i.from })));
  const nowKeys = new Set(now.map((x) => key(x.phase, x.title)));
  const change = []; const remove = [];
  for (const k of new Set((before || []).flatMap((p) => (p.steps || []).map((s) => key(p.n, s))))) {
    if (nowKeys.has(k)) continue;
    const to = now.find((x) => x.from && key(x.from.n, x.from.title) === k);
    for (const task of open) {
      if (task.phase == null || key(task.phase, task.title) !== k) continue;
      if (to) change.push({ task, title: to.title, phase: to.phase });
      else remove.push(task);
    }
  }
  const have = new Set(tasks.filter((t) => t.phase != null).map((t) => key(t.phase, t.title)));
  const add = [];
  if (tasks.some((t) => t.source === 'template')) {
    for (const x of now) {
      if (x.from || have.has(key(x.phase, x.title))) continue;
      have.add(key(x.phase, x.title));
      add.push({ title: x.title, phase: x.phase });
    }
  }
  return { change, add, remove };
}
