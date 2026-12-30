// Editing a job's phases and tasks on the job page. Pure functions, tested in tests/phases.test.js.
//
// A job keeps its plan in job.phases[]: { n, name, on, billable, estMinutes, steps: [task titles], ... }.
// `n` is the phase's identity: time entries, tasks, blocks and costs point at it, so it never changes
// when phases are renamed or reordered, and a deleted phase's number is never given to a new one.
//
// The tasks on the Tasks screen and calendar are docs of their own (lib/plan.js), matched to the
// list by phase and title. While editing, each phase carries `items` instead of `steps`:
// [{ title, done, task }], where `task` is { id, title, phase, done } as it was when editing began,
// or null when no real task exists yet.

/**
 * Preliminaries and Close-out (setup, ordering, invoice, profit review), the first and last phase of
 * a job, are never billed: they aren't shop work. There's no switch for it, so the name decides, on new jobs, older ones and templates alike.
 */
export const isUnbilledPhase = (name) => /^\s*(prelims?|preliminar(y|ies)|close[\s-]*out)\s*$/i.test(name || '');
export function markUnbilled(phases) {
  return phases?.some((p) => p.billable !== false && isUnbilledPhase(p.name))
    ? phases.map((p) => (isUnbilledPhase(p.name) ? { ...p, billable: false } : p)) : phases;
}
/** Rename a phase being edited. Its "not billed" mark follows the name. */
export function renamePhase(p, name) {
  if (isUnbilledPhase(name)) p.billable = false;
  else if (isUnbilledPhase(p.name) && p.n !== 0) p.billable = true;
  p.name = name;
}

const key = (n, title) => `${n}|${title.trim().toLowerCase()}`;
const isLive = (t) => !t.carriedTo; // a carried-over task lives on in its copy

/**
 * The job's phases ready to edit. With `tasks` (the job's real ones), listed tasks are tied to them,
 * and real ones that aren't listed yet join their phase. Those without a phase that's in use go in a
 * last group { n: null, loose: true }, which is never saved as a phase.
 */
export function toDraft(phases = [], tasks = []) {
  const pool = new Map();
  const live = tasks.filter(isLive);
  // Unfinished ones first, so a repeated title shows the one still to do.
  for (const t of [...live].sort((a, b) => Number(!!a.done) - Number(!!b.done))) {
    const k = key(t.phase, t.title);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(t);
  }
  const used = new Set();
  const item = (title, t) => ({ title, done: !!t?.done, task: t ? { id: t.id, title: t.title, phase: t.phase ?? null, done: !!t.done } : null });
  const draft = phases.map(({ steps, ...p }) => ({ ...p, items: (steps || []).map((title) => {
    const t = p.on === false ? null : pool.get(key(p.n, title))?.shift();
    if (t) used.add(t.id);
    return item(title, t);
  }) }));
  const loose = [];
  for (const t of live) {
    if (used.has(t.id)) continue;
    const p = draft.find((x) => x.n === t.phase && x.on !== false);
    (p ? p.items : loose).push(item(t.title, t));
  }
  if (loose.length) draft.push({ n: null, name: 'No phase', on: true, loose: true, items: loose });
  return draft;
}

/**
 * A job's real tasks in the same phases and order as the job page, for lists elsewhere:
 * [{ n, name, billable, estMinutes, loose, list: [task] }]. Phases with nothing to show are left out.
 * `tasks` is all of the job's; `show` picks the ones wanted. A task carried over to another day isn't
 * on the job page, so it goes last in its phase.
 */
export function tasksByPhase(phases = [], tasks = [], show = () => true) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out = toDraft(phases, tasks).filter((p) => p.on !== false)
    .map((p) => ({ n: p.n, name: p.name, billable: p.billable !== false, estMinutes: p.estMinutes || 0, loose: !!p.loose, list: p.items.filter((i) => i.task).map((i) => byId.get(i.task.id)) }));
  for (const t of tasks) {
    if (isLive(t)) continue;
    let p = out.find((x) => !x.loose && x.n === t.phase) || out.find((x) => x.loose);
    if (!p) out.push(p = { n: null, name: 'No phase', billable: true, estMinutes: 0, loose: true, list: [] });
    p.list.push(t);
  }
  return out.map((p) => ({ ...p, list: p.list.filter(show) })).filter((p) => p.list.length);
}

/** Back to the saved shape: blank tasks are dropped, titles trimmed. */
export function fromDraft(draft) {
  return draft.filter((p) => !p.loose).map(({ items, hoursText, ...p }) => ({ ...p, name: p.name.trim(), steps: items.map((i) => i.title.trim()).filter(Boolean) }));
}

/** What the phases' own estimates add up to, leaving out ones that aren't billed. */
export const phaseMinutes = (draft) => draft.filter((p) => p.on !== false && p.billable !== false).reduce((n, p) => n + (p.estMinutes || 0), 0);

/** A number no phase has, and that nothing recorded on the job (`used`) points at. Never 0 (lead and design). */
export function nextPhaseNumber(phases, used = []) {
  return Math.max(0, ...phases.map((p) => p.n || 0), ...used.filter((n) => Number.isFinite(n))) + 1;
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
 * What saving the draft means for the job's real tasks.
 *   draft: the edited phases; tasks: the job's tasks as they were when editing began.
 *   booked: the job is going ahead, so every listed task becomes a real one. Before that, only tasks
 *   that are ticked, or in no phase (nothing else would remember them), get one.
 * Returns { change: [{ id, data }], add: [{ item, title, phase, done }], remove: [task] }.
 * Only what this edit changed is in `data`, so changes made elsewhere meanwhile are kept.
 */
export function taskChanges(draft, tasks, { booked = false } = {}) {
  const change = []; const add = []; const kept = new Set();
  const inUse = new Set(draft.filter((p) => p.on !== false && !p.loose).map((p) => p.n));
  for (const p of draft) {
    if (p.on === false) continue;
    for (const item of p.items) {
      const title = item.title.trim();
      if (!title) continue;
      const t = item.task;
      if (!t) {
        if (booked || item.done || p.loose) add.push({ item, title, phase: p.n, done: !!item.done });
        continue;
      }
      kept.add(t.id);
      const data = {};
      if (title !== t.title) data.title = title;
      if (p.loose ? inUse.has(t.phase) : p.n !== t.phase) data.phase = p.n;
      if (!!item.done !== t.done) data.done = !!item.done;
      if (Object.keys(data).length) change.push({ id: t.id, data });
    }
  }
  return { change, add, remove: tasks.filter((t) => isLive(t) && !kept.has(t.id)) };
}

/**
 * Keep the job's list in step when a task is renamed, moved or deleted somewhere else (the Tasks
 * screen). `to` is { title, phase }, or null for a delete. Returns the new phases, or null when the
 * list doesn't change.
 */
export function relistTask(phases = [], from, to) {
  const at = phases.findIndex((p) => p.n === from.phase);
  const i = at < 0 ? -1 : (phases[at].steps || []).findIndex((x) => key(0, x) === key(0, from.title));
  if (i < 0) return null;
  const next = phases.map((p) => ({ ...p, steps: [...(p.steps || [])] }));
  if (to && to.phase === from.phase) next[at].steps[i] = to.title;
  else {
    next[at].steps.splice(i, 1);
    if (to) next.find((p) => p.n === to.phase)?.steps.push(to.title);
  }
  return next;
}

// ---------- Job templates ----------
// Settings hold templates: [{ id, name, phases }]. A template is only names: phases with their tasks
// and whether they bill. No dates, hours or finished marks from the job it was saved from.

const blank = (title) => ({ title, done: false, task: null });
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The phases to store in a template, numbered in order. 0 stays for an unbilled first phase (lead and design). */
export function templatePhases(draft) {
  let n = 1;
  return fromDraft(draft).filter((p) => p.on !== false && p.name.trim()).map((p) => {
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
 *                   (one with time clocked on it) or that has finished tasks.
 * A phase with the same name as one on the job is that phase: it keeps its number, dates and time.
 * Others get numbers nothing on the job has used, so old time never lands on a new phase.
 */
export function applyTemplate(draft, phases, { mode = 'add', used = [], keep = () => false } = {}) {
  let next = nextPhaseNumber(draft, used);
  const matched = new Set();
  const fresh = []; const merged = new Map(); const order = [];
  for (const t of phases) {
    const cur = draft.find((p) => !p.loose && same(p.name, t.name) && !matched.has(p));
    const titles = t.steps || [];
    let p;
    if (cur) {
      matched.add(cur);
      const has = (title) => cur.items.find((i) => same(i.title, title));
      const items = mode === 'add'
        ? [...cur.items, ...titles.filter((x) => !has(x)).map(blank)]
        // Finished tasks stay: they're the record of what was done.
        : [...titles.map((title) => ({ ...blank(title), ...has(title), title })), ...cur.items.filter((i) => i.done && !titles.some((x) => same(x, i.title)))];
      p = { ...cur, on: true, estMinutes: cur.estMinutes || t.estMinutes || 0, items: items.map((i) => ({ ...i })) };
      if (mode === 'replace') {
        p.billable = t.billable !== false;
        if (p.billable && p.n === 0) p.n = next++; // 0 always means unbilled lead and design
      }
      merged.set(cur, p);
    } else {
      const lead = t.n === 0 && t.billable === false && !draft.some((x) => x.n === 0) && !used.includes(0);
      p = { n: lead ? 0 : next++, name: t.name, on: true, optional: false, billable: t.billable !== false, estMinutes: t.estMinutes || 0, items: titles.map(blank) };
      fresh.push(p);
    }
    order.push(p);
  }
  const copy = (p) => ({ ...p, items: p.items.map((i) => ({ ...i })) });
  if (mode === 'add') {
    const all = draft.map((p) => merged.get(p) || copy(p));
    return [...all.filter((p) => !p.loose), ...fresh, ...all.filter((p) => p.loose)];
  }
  return [...order, ...draft.filter((p) => !matched.has(p) && (p.loose || keep(p) || p.items.some((i) => i.done))).map(copy)];
}
