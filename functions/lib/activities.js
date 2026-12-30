// Activities: the work and personal time that isn't a job (Email and Admin, Lunch, ...). Pure, no DOM.
//
// There is one list, settings.overheadCategories. It began as the overhead categories TSheets time is
// filed under, so an activity's id is what a time entry holds in `overhead`:
//   { id, name, cat (calendar colour), minutes (usual length of a block),
//     tracked (false: personal, only ever scheduled), notShop (tracked, but left out of the overhead
//     share), retired (no longer offered; its past time still counts), parts: [{ id, name, retired }] }
// `parts` are its sub-categories, e.g. App Development by app. Ids never change, so renaming or moving
// one leaves its time where it is; one that has time can be retired, or deleted once its time is moved. Blocks hold activityId and partId;
// time entries hold overhead and partId.
import { entryMinutes, isBilled, DEFAULT_OVERHEAD } from './time.js';

const EMAIL = 'email-and-admin';
const DESIGN = 'designs-estimates-and-planning';
/** Two activities that used to be one, "Shallow Work". */
const SPLIT = [
  { id: EMAIL, name: 'Email and Admin', cat: 'admin', minutes: 15 },
  { id: DESIGN, name: 'Designs, Estimates and Planning', cat: 'design', minutes: 60 },
];
const PERSONAL = [
  { id: 'lunch', name: 'Lunch', cat: 'pers', minutes: 30, tracked: false },
  { id: 'reading', name: 'Reading', cat: 'read', minutes: 30, tracked: false },
  { id: 'exercise', name: 'Exercise', cat: 'exer', minutes: 60, tracked: false },
];
const APPS = [{ id: 'syzygy-hub', name: 'Syzygy Hub' }, { id: 'daily-rituals', name: 'Daily Rituals' }, { id: 'marquetry-genie', name: 'Marquetry Genie' }];
/** Categories from TSheets that hold past time only. */
export const PAST = new Set(['shallow-work', 'general']);

/**
 * The overhead categories from before there were activities, as activities. Everything already there
 * keeps its id and name, so past time stays where it was filed. Done on reading, until the list is
 * next saved (settings.activitiesSet).
 */
export function fromCategories(saved = DEFAULT_OVERHEAD) {
  const had = (a) => ({ ...a, ...saved.find((c) => c.id === a.id) });
  const known = new Set([...SPLIT, ...PERSONAL].map((a) => a.id));
  const rest = saved.filter((c) => !known.has(c.id)).map((c) => {
    if (PAST.has(c.id)) return { ...c, retired: true };
    const a = { minutes: 60, ...c };
    if (c.id === 'app-development') a.parts ||= APPS;
    if (c.id === 'career-capital' && c.cat === 'design') a.cat = 'cnc'; // Designs has that colour now
    return a;
  });
  return [...SPLIT.map(had), ...rest.filter((c) => !c.retired), ...PERSONAL.map(had), ...rest.filter((c) => c.retired)];
}

export const isTracked = (a) => !!a && a.tracked !== false;
/** Activities to choose from. One that's already chosen (`keep`) is always listed. */
export const offered = (list, { tracked = false, keep = null } = {}) => list.filter((a) => a.id === keep || (!a.retired && (!tracked || isTracked(a))));
export const partOf = (a, partId) => (partId && a?.parts?.find((p) => p.id === partId)) || null;
/** Sub-categories to choose from. One that's already chosen (`keep`) is always listed. */
export const liveParts = (a, keep = null) => (a?.parts || []).filter((p) => !p.retired || p.id === keep);
/** "App Development · Daily Rituals" */
export function activityLabel(a, partId) {
  const p = partOf(a, partId);
  return p ? `${a.name} · ${p.name}` : a?.name || '';
}
/** Copy of a list (activities, or one's parts) with `id` moved to just before or after `target`. */
export function placeBeside(list, id, target, after = false) {
  const it = list.find((x) => x.id === id);
  const rest = list.filter((x) => x.id !== id);
  const at = rest.findIndex((x) => x.id === target);
  if (!it || at < 0) return list;
  rest.splice(at + (after ? 1 : 0), 0, it);
  return rest;
}
/** An activity with one more sub-category. A name that was deleted before comes back with its time. */
export function addPart(a, name, idFor) {
  const parts = a.parts || [];
  const old = parts.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (old) return { ...a, parts: parts.map((p) => (p === old ? { id: p.id, name } : p)) };
  const base = idFor(name) || 'part';
  let id = base; for (let i = 2; parts.some((p) => p.id === id); i++) id = `${base}-${i}`;
  return { ...a, parts: [...parts, { id, name }] };
}
/** An activity without a sub-category. If anything is filed under it (`used`) it's kept, but not offered. */
export const dropPart = (a, partId, used) => ({ ...a, parts: used ? a.parts.map((p) => (p.id === partId ? { ...p, retired: true } : p)) : a.parts.filter((p) => p.id !== partId) });

/** Is something filed under (id, part) part of this activity, or of just its sub-category `partId`? */
export const isFiledUnder = (id, part, activityId, partId = null) => id === activityId && (!partId || part === partId);
/** The list without an activity, or without one sub-category of it. */
export const withoutActivity = (list, id, partId = null) => (partId ? list.map((a) => (a.id === id ? dropPart(a, partId, false) : a)) : list.filter((a) => a.id !== id));
/** Where time can move when an activity (or its sub-category `partId`) is deleted: [{ activityId, partId, label }]. */
export function moveTargets(list, id, partId = null) {
  return offered(list, { tracked: true, keep: partId ? id : null }).filter((a) => partId || a.id !== id)
    .flatMap((a) => [{ activityId: a.id, partId: null, label: a.name },
      ...liveParts(a).filter((p) => a.id !== id || p.id !== partId).map((p) => ({ activityId: a.id, partId: p.id, label: activityLabel(a, p.id) }))]);
}

/** The activity time goes to when nothing says otherwise. */
export const defaultActivity = (list) => list.find((a) => a.id === EMAIL && !a.retired) || list.find((a) => isTracked(a) && !a.retired) || list.find(isTracked) || null;

/**
 * Which activity a block without a job is for. Blocks from before activities have a name and a
 * calendar category instead: "Lunch" is Lunch, anything else goes to the activity of that category.
 */
export function activityOfBlock(list, b) {
  const own = b.activityId && list.find((a) => a.id === b.activityId);
  if (own) return own;
  const name = (b.title || '').trim().toLowerCase();
  const tracked = [...list].filter(isTracked).sort((x, y) => Number(!!x.retired) - Number(!!y.retired));
  return list.find((a) => a.name.trim().toLowerCase() === name) || tracked.find((a) => a.cat === b.cat) || defaultActivity(list);
}

/**
 * Deep Work and Shallow Work. Deep is time that bills to a paying job; everything else tracked is
 * Shallow: activities, a job's Preliminaries and Closeout, and older jobs typed Career Capital or Shallow Work.
 *   jobOf(id): the job. Returns { deep, shallow, total, types }, types largest first:
 *   [{ id, name, minutes, parts: [{ id, name, minutes }] }]
 */
export function workSplit(entries, { list, jobOf, from = null, to = null, now = Date.now() }) {
  const out = { deep: 0, shallow: 0, total: 0, types: [] };
  const types = new Map();
  for (const t of entries) {
    if ((from && t.date < from) || (to && t.date > to)) continue;
    const m = entryMinutes(t, now);
    if (!m) continue;
    const job = t.jobId ? jobOf(t.jobId) : null;
    const kind = job?.jobType;
    out.total += m;
    if (isBilled(t, job) && kind !== 'career' && kind !== 'shallow') { out.deep += m; continue; }
    out.shallow += m;
    let id; let name;
    if (!t.jobId) {
      id = t.overhead || 'other';
      name = id === 'shallow-work' ? 'Shallow Work, not split' : list.find((a) => a.id === id)?.name || id;
    } else if (kind === 'career') { id = 'career-capital'; name = list.find((a) => a.id === id)?.name || 'Career Capital'; }
    else if (kind === 'shallow') { id = 'shallow-jobs'; name = 'Shallow Work jobs'; }
    else { id = 'job-unbilled'; name = 'Preliminaries and Closeout'; }
    if (!types.has(id)) types.set(id, { id, name, minutes: 0, parts: new Map() });
    const x = types.get(id);
    x.minutes += m;
    const a = !t.jobId && list.find((y) => y.id === id);
    if (a?.parts?.length) {
      const p = partOf(a, t.partId);
      const k = p?.id || '';
      const cur = x.parts.get(k) || { id: k, name: p?.name || 'Not given', minutes: 0 };
      cur.minutes += m; x.parts.set(k, cur);
    }
  }
  const big = (a, b) => b.minutes - a.minutes;
  out.types = [...types.values()].map((x) => ({ ...x, parts: [...x.parts.values()].sort(big) })).sort(big);
  return out;
}
