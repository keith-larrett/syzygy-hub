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

// ---------- Job templates ----------
// Settings hold templates: [{ id, name, phases }]. A template is only names: phases with their tasks
// and whether they bill. No dates, hours or finished marks from the job it was saved from.

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The phases to store in a template, numbered in order. 0 stays for an unbilled first phase (lead and design). */
export function templatePhases(draft) {
  let n = 1;
  return fromDraft(draft).filter((p) => p.on !== false && p.name).map((p) => {
    const billable = p.billable !== false;
    return { n: !billable && p.n === 0 ? 0 : n++, name: p.name, on: true, optional: false, billable, estMinutes: 0, steps: p.steps };
  });
}

/** Add or replace (same name) a template in the list. */
export function putTemplate(list, { id, name, phases }) {
  const at = list.findIndex((t) => same(t.name, name));
  return at < 0 ? [...list, { id, name: name.trim(), phases }] : list.map((t, i) => (i === at ? { ...t, name: name.trim(), phases } : t));
}
export const findTemplate = (list, name) => (list || []).find((t) => same(t.name, name)) || null;

/**
 * Bring a template's phases into a job that already has some. Returns a new draft; the old one is untouched.
 *   mode 'add':     keeps everything and adds the phases and tasks that are missing.
 *   mode 'replace': the list becomes the template's, plus any phase keep(phase) says must stay
 *                   (one with time clocked on it).
 * A phase with the same name as one on the job is that phase: it keeps its number, dates and time.
 * Others get numbers nothing on the job has used, so old time never lands on a new phase.
 */
export function applyTemplate(draft, phases, { mode = 'add', used = [], keep = () => false } = {}) {
  let next = nextPhaseNumber(draft, used);
  const matched = new Set();
  const fresh = []; const merged = new Map(); const order = [];
  for (const t of phases) {
    const cur = draft.find((p) => same(p.name, t.name) && !matched.has(p));
    const titles = t.steps || [];
    let p;
    if (cur) {
      matched.add(cur);
      const has = (title) => cur.items.find((i) => same(i.title, title));
      const items = mode === 'add'
        ? [...cur.items, ...titles.filter((x) => !has(x)).map((title) => ({ title, from: null }))]
        : titles.map((title) => ({ title, from: has(title)?.from || null }));
      p = { ...cur, on: true, items: items.map((i) => ({ ...i })) };
      if (mode === 'replace') {
        p.billable = t.billable !== false;
        if (p.billable && p.n === 0) p.n = next++; // 0 always means unbilled lead and design
      }
      merged.set(cur, p);
    } else {
      const lead = t.n === 0 && t.billable === false && !draft.some((x) => x.n === 0) && !used.includes(0);
      p = { n: lead ? 0 : next++, name: t.name, on: true, optional: false, billable: t.billable !== false, estMinutes: 0, items: titles.map((title) => ({ title, from: null })) };
      fresh.push(p);
    }
    order.push(p);
  }
  const copy = (p) => ({ ...p, items: p.items.map((i) => ({ ...i })) });
  if (mode === 'add') return [...draft.map((p) => merged.get(p) || copy(p)), ...fresh];
  return [...order, ...draft.filter((p) => !matched.has(p) && keep(p)).map(copy)];
}
