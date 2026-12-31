// Delivery actions. A delivery and the time set aside to unload it are saved together, as one undo step.
// That time is an ordinary activity block, so it's overhead: never billed to a job.
import * as store from './store.js';
import * as planner from './planner.js';
import * as clock from './clock.js';
import { newId } from '../lib/ids.js';
import { localDate, atMinute } from '../lib/time.js';
import { blockSpan, isoAt } from '../lib/plan.js';
import { offered, isTracked } from '../lib/activities.js';

const OWN = { id: 'deliveries', name: 'Deliveries', cat: 'shop', minutes: 30 };
/** In place of an activity's id: make the Deliveries activity. */
export const NEW_ACTIVITY = 'new';
const blockTitle = (what) => `Delivery: ${what}`;

/** Activities unloading time can count for, and the one to start on. */
export function activityChoices(current = null) {
  const list = offered(store.activities(), { tracked: true, keep: current });
  const has = (id) => list.some((a) => a.id === id);
  const own = list.find((a) => a.id === OWN.id || a.name.trim().toLowerCase() === 'deliveries');
  const last = store.settings().deliveryActivity;
  return { list, canAdd: !own, start: current && has(current) ? current : has(last) ? last : own?.id || NEW_ACTIVITY };
}
/** The list of activities with Deliveries in it, after the other business ones. */
function withOwn() {
  const list = store.activities().filter((a) => a.id !== OWN.id); // one no longer used comes back
  const old = store.activity(OWN.id);
  const { retired, ...back } = old || OWN;
  const at = list.findLastIndex((a) => isTracked(a) && !a.retired) + 1;
  return [...list.slice(0, at), back, ...list.slice(at)];
}

/**
 * Save a delivery. id: null for a new one. time: { a, minutes, activityId } sets time aside to unload it
 * on the day it's expected, null takes that time off the calendar.
 */
export function save(id, fields, time) {
  const old = id && store.delivery(id);
  const { ops, deliveryId } = saveOps(id, fields, time);
  store.batch(ops, old ? `Saved delivery: ${fields.what}` : `Delivery added: ${fields.what}`);
  return deliveryId;
}
/** Add several deliveries as one undo step: [{ fields, time }], as for save. */
export function addMany(list, label) {
  store.batch(list.flatMap(({ fields, time }) => saveOps(null, fields, time).ops), label);
}
function saveOps(id, fields, time) {
  const old = id && store.delivery(id);
  const blk = old && store.block(old.blockId);
  const deliveryId = id || newId();
  const ops = [];
  let blockId = blk?.id || null;
  if (time) {
    let { activityId } = time;
    const settings = {};
    if (activityId === NEW_ACTIVITY) {
      activityId = OWN.id;
      Object.assign(settings, { overheadCategories: withOwn(), activitiesSet: true });
    }
    if (store.settings().deliveryActivity !== activityId) settings.deliveryActivity = activityId;
    if (Object.keys(settings).length) ops.push({ type: 'merge', coll: 'settings', id: 'main', data: settings });
    const { cat } = store.activity(activityId) || OWN;
    const { date } = fields; const { a } = time; const b = a + time.minutes;
    if (blk) {
      const sp = blockSpan(blk);
      const data = {
        ...(blk.allDay || blk.date !== date || sp.a !== a || sp.b !== b ? { allDay: false, date, start: isoAt(date, a), end: isoAt(date, b) } : {}),
        ...(blk.activityId !== activityId ? { activityId, partId: null, cat } : {}),
        ...(blk.title === blockTitle(old.what) && old.what !== fields.what ? { title: blockTitle(fields.what) } : {}),
      };
      if (Object.keys(data).length) ops.push({ type: 'merge', coll: 'blocks', id: blk.id, data });
    } else {
      blockId = newId();
      // Fixed: the truck comes when it comes, so pushing the day later never moves it.
      ops.push({ type: 'create', coll: 'blocks', id: blockId, data: planner.blockData({ title: blockTitle(fields.what), cat, date, a, b, activityId, partId: null, fixed: true, deliveryId }) });
    }
  } else if (blk) { ops.push(...planner.deleteOps([blk])); blockId = null; }
  const data = { ...fields, blockId };
  ops.push(old ? { type: 'merge', coll: 'deliveries', id, data } : { type: 'create', coll: 'deliveries', id: deliveryId, data: { done: false, deliveredOn: null, ...data } });
  return { ops, deliveryId };
}

/** Check a delivery off, or back on. Time set aside to unload it is done too, unless that's on a later day. */
export function setDelivered(id, done = true) {
  const d = store.delivery(id);
  if (!d) return;
  const blk = store.block(d.blockId);
  const ops = [{ type: 'merge', coll: 'deliveries', id, data: { done, deliveredOn: done ? localDate() : null } }];
  if (blk && !!blk.done !== done && (!done || blk.date <= localDate())) ops.push({ type: 'merge', coll: 'blocks', id: blk.id, data: { done } });
  store.batch(ops, `${done ? 'Delivered' : 'Not delivered'}: ${d.what}`);
}

/** Delete a delivery and the time set aside to unload it. */
export function remove(id) {
  const d = store.delivery(id);
  if (!d) return;
  const blk = store.block(d.blockId);
  store.batch([...(blk ? planner.deleteOps([blk]) : []), { type: 'delete', coll: 'deliveries', id }], `Deleted delivery: ${d.what}`);
}

/**
 * What's left to do once something has arrived: { po, block, minutes, early }. po: its order, still to be
 * received. block: unloading time that hasn't been clocked. early: that block is on a later day.
 */
export function afterDelivery(d) {
  const po = d.poId && store.purchaseOrder(d.poId);
  const blk = store.block(d.blockId);
  const counted = blk && store.timeEntries().some((t) => t.deliveryId === d.id);
  const sp = blk && blockSpan(blk);
  return {
    po: po && (po.status === 'ordered' || po.status === 'part') ? po : null,
    block: blk && !counted && planner.clockTargetFor(blk) ? blk : null,
    minutes: blk && !blk.allDay ? sp.b - sp.a : 30,
    early: blk && blk.date > localDate() ? blk : null,
  };
}
/** Count the unloading as time worked, without having run the clock. */
export function addUnloadTime(d, blk, minutes) {
  const date = blk.date > localDate() ? localDate() : blk.date;
  const at = blk.date === date && !blk.allDay ? blockSpan(blk).a : null;
  clock.addEntry({
    jobId: null, phase: null, taskId: null, aboutJobId: null, partId: null, ...planner.clockTargetFor(blk), note: blk.title || blockTitle(d.what),
    date, start: at == null ? null : atMinute(date, at), end: at == null ? null : atMinute(date, at + minutes), minutes,
  });
}
