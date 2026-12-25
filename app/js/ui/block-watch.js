// Blocks and the clock (spec 7, Clock), while the hub is open:
// - a block with "Start clock when block starts" starts the clock on its job at its start time
//   (the toast offers Undo, as with any change);
// - when a block the clock is running on ends, a prompt offers: switch to the next block's job,
//   extend 15 m, or clock out.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as clock from '../data/clock.js';
import { localDate } from '../lib/time.js';
import { blockSpan, clockLabelAmPm } from '../lib/plan.js';
import { openSheet } from './sheet.js';

const seen = new Set(JSON.parse(sessionStorage.getItem('hub-block-watch') || '[]'));
const remember = (k) => { seen.add(k); sessionStorage.setItem('hub-block-watch', JSON.stringify([...seen].slice(-200))); };
const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
const sameTarget = (r, t) => !!r && (t.jobId ? r.jobId === t.jobId && (t.phase == null || r.phase === t.phase) && (!t.taskId || !r.taskId || r.taskId === t.taskId) : !r.jobId && r.overhead === t.overhead && (!t.partId || r.partId === t.partId));

export function startBlockWatch() {
  setInterval(check, 30000);
  setTimeout(check, 5000);
}

function check() {
  if (!store.isLoaded() || document.querySelector('dialog[open]')) return;
  const today = localDate();
  const m = nowMin();
  const todays = store.blocksOn(today).filter((b) => !b.allDay && !b.readOnly && !b.carriedTo);
  const r = store.running();

  // Auto-start: within 3 minutes after the start, once per block.
  for (const b of todays) {
    if (!b.startClock || b.done) continue;
    const sp = blockSpan(b);
    const key = `start:${b.id}:${b.start}`;
    if (m < sp.a || m > sp.a + 3 || seen.has(key) || b.clockStartedAt === b.start) continue;
    remember(key);
    const target = planner.clockTargetFor(b);
    if (!target || sameTarget(r, target)) continue;
    store.syncWrite([{ type: 'merge', coll: 'blocks', id: b.id, data: { clockStartedAt: b.start } }]);
    clock.start({ ...target, note: b.title || '' });
    return;
  }

  // Block end: the running clock matches a block that just ended (in the last 10 minutes).
  if (!r) return;
  const ended = todays.find((b) => { const sp = blockSpan(b); return m >= sp.b && m <= sp.b + 10 && (b.jobId ? sameTarget(r, planner.clockTargetFor(b)) : planner.clockIsOn(b, r)); });
  if (!ended) return;
  const key = `end:${ended.id}:${ended.end}`;
  if (seen.has(key)) return;
  remember(key);
  const endMin = blockSpan(ended).b;
  const next = todays.filter((b) => b.id !== ended.id && blockSpan(b).a >= endMin - 5 && blockSpan(b).a <= endMin + 60).sort((a, b) => blockSpan(a).a - blockSpan(b).a)[0];
  const nextTarget = next && planner.clockTargetFor(next);
  const { close } = openSheet({
    title: `${ended.title || 'Block'} ended at ${clockLabelAmPm(endMin)}`,
    body: h('p', { style: { margin: 0 } }, `The clock is still running on ${clock.targetLabel(r)}.`),
    actions: [
      h('button.btn', { type: 'button', onclick: () => { clock.stop(); close(); } }, icon('stop', { size: 18 }), 'Clock out'),
      h('button.btn', { type: 'button', onclick: () => {
        planner.moveBlock(ended.id, ended.date, blockSpan(ended).a, endMin + 15);
        seen.delete(key);
        close();
      } }, 'Extend 15 m'),
      nextTarget && !sameTarget(r, nextTarget)
        ? h('button.btn.primary', { type: 'button', onclick: () => { clock.start({ ...nextTarget, note: next.title || '' }); close(); } }, icon('switch', { size: 18 }), `Switch to ${next.title || 'next block'}`)
        : h('button.btn.primary', { type: 'button', onclick: () => close() }, 'Keep going'),
    ],
  });
}
