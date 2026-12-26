// Jobs that fold open and shut, with their tasks under named phases that fold too. Used on Tasks > By job
// and in the calendar's sidebar. What's folded is remembered on this device, for each screen on its own.
//
// A group is { label, key, list, phases }: `key` is the job's id (or a name for a group that isn't a
// job), `phases` comes from tasksByPhase in lib/phases.js, or is missing when there are none.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';

const phaseKey = (g, p) => `${g.key}/${p.n ?? 'loose'}`;
const phasesOf = (g) => (g.phases?.some((p) => !p.loose) ? g.phases : []);

/** Folding for one screen. `storageKey` starts with "hub-", so "Reset view settings" clears it. */
export function jobFolds(storageKey) {
  const folded = new Set((() => { try { return JSON.parse(localStorage.getItem(storageKey)) || []; } catch { return []; } })());

  /** The controls for one drawing of the screen. `redraw` draws it again; focus then goes back to the control used. */
  return ({ root, redraw }) => {
    const refold = (focus) => {
      localStorage.setItem(storageKey, JSON.stringify([...folded]));
      redraw();
      root.querySelector(focus)?.focus({ preventScroll: true });
    };
    function toggle(key, cls, ...content) {
      const shut = folded.has(key);
      return h(`button.fold-btn${cls}`, { type: 'button', 'data-fold': key, 'aria-expanded': String(!shut),
        onclick: () => { if (shut) folded.delete(key); else folded.add(key); refold(`[data-fold="${CSS.escape(key)}"]`); } },
        icon(shut ? 'chevronRight' : 'chevronDown', { size: 20 }), content);
    }
    function phaseButton(g, p) {
      const key = phaseKey(g, p);
      return toggle(key, '.phase', h('span.fold-name', p.name || 'Phase'),
        p.billable ? null : h('span.fold-count', 'not billed'),
        folded.has(key) ? h('span.fold-count', plural(p.list.length, 'task')) : null);
    }
    return {
      /** `count` replaces "3 open", for a list that leaves some open tasks out. */
      groupButton(g, count = null) {
        const n = g.list.filter((t) => !t.done && !t.carriedTo).length;
        return toggle(g.key, '', h('span.fold-name', g.label), h('span.fold-count', count ?? (n ? `${n} open` : 'All done')));
      },
      /** A group's rows: under its phases, as on the job page, unless it has none. */
      rows(g, phaseHead, taskRow) {
        if (folded.has(g.key)) return null;
        const phases = phasesOf(g);
        if (!phases.length) return g.list.map(taskRow);
        return phases.map((p) => [phaseHead(phaseButton(g, p), p), folded.has(phaseKey(g, p)) ? null : p.list.map(taskRow)]);
      },
      allButtons(groups) {
        // Collapsing folds the phases too, so a job opened afterwards shows its phases first.
        const keys = groups.flatMap((g) => [g.key, ...phasesOf(g).map((p) => phaseKey(g, p))]);
        return h('div.fold-all',
          h('button.btn.small#fold-expand', { type: 'button', disabled: !keys.some((k) => folded.has(k)), onclick: () => { keys.forEach((k) => folded.delete(k)); refold('#fold-collapse'); } }, icon('chevronDown', { size: 18 }), 'Expand all'),
          h('button.btn.small#fold-collapse', { type: 'button', disabled: groups.every((g) => folded.has(g.key)), onclick: () => { keys.forEach((k) => folded.add(k)); refold('#fold-expand'); } }, icon('chevronRight', { size: 18 }), 'Collapse all'));
      },
    };
  };
}
