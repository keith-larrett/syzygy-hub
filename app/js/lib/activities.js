// Activities: the work and personal time that isn't a job (Email and Admin, Lunch, ...). Pure, no DOM.
//
// There is one list, settings.overheadCategories. It began as the overhead categories TSheets time is
// filed under, so an activity's id is what a time entry holds in `overhead`:
//   { id, name, cat (calendar colour), minutes (usual length of a block),
//     tracked (false: personal, only ever scheduled), notShop (tracked, but left out of the overhead
//     share), retired (no longer offered; its past time still counts), parts: [{ id, name }] }
// `parts` splits an activity further, e.g. App Development by app. Blocks hold activityId and partId;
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
const PAST = new Set(['shallow-work', 'general']);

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
/** "App Development · Daily Rituals" */
export function activityLabel(a, partId) {
  const p = partOf(a, partId);
  return p ? `${a.name} · ${p.name}` : a?.name || '';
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
 * Shallow: activities, a job's Preliminaries and Closeout, and jobs typed Career Capital or Shallow Work.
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
