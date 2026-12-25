// Settings > Calendar and tasks > Clear calendar entries: a clean slate for a stretch of dates.
// Entries that came from Google are ticked to start with, ones made in the hub aren't. Only the hub's
// calendar changes: Google Calendar, jobs, tasks and tracked time stay.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as gcal from '../data/gcal.js';
import { clearGroups, fromGoogle } from '../lib/clear-calendar.js';
import { localDate } from '../lib/time.js';
import { openSheet } from '../ui/sheet.js';

const entries = (n) => plural(n, 'entry', 'entries');
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function openClearCalendar() {
  const year = localDate().slice(0, 4);
  const from = h('input.input', { type: 'date', value: `${year}-01-01`, onchange: () => draw() });
  const to = h('input.input', { type: 'date', value: `${year}-12-31`, onchange: () => draw() });
  const list = h('div', { style: { display: 'grid', gap: '16px' } });
  const flipped = new Set(); // groups he ticked or unticked himself
  const on = (g) => g.key.startsWith('google:') !== flipped.has(g.key);
  let groups = { google: [], hub: [] };
  const go = h('button.btn.primary', { type: 'button', onclick: () => {
    const picked = chosen();
    if (!picked.length || gcal.isConfigured()) return;
    close();
    planner.clearBlocks(picked);
  } });

  const chosen = () => [...groups.google, ...groups.hub].filter(on).flatMap((g) => g.blocks);
  const count = () => {
    const n = chosen().length;
    go.textContent = n ? `Clear ${entries(n)}` : 'Nothing to clear';
    go.disabled = !n || gcal.isConfigured();
  };
  const set = (g, want) => { if (on(g) !== want) { if (flipped.has(g.key)) flipped.delete(g.key); else flipped.add(g.key); } };

  function row(g) {
    const busy = g.blocks.filter((b) => store.tasksInBlock(b.id).some((t) => !t.done)).length;
    const facts = [g.first === g.last ? day(g.first) : `${day(g.first)} to ${day(g.last)}`, busy ? `${busy} with open tasks in` : null];
    return h('label.clear-row', h('input', { type: 'checkbox', checked: on(g), onchange: (e) => { set(g, e.target.checked); draw(); } }),
      h('span.clear-name', h('span', g.title), h('span.muted', facts.filter(Boolean).join(' · '))),
      h('span.num.muted', g.blocks.length));
  }
  function part(title, gs) {
    if (!gs.length) return null;
    const all = gs.every(on);
    return h('div', h('div.clear-head', h('strong', title),
      h('button.linkish', { type: 'button', 'aria-label': `${all ? 'Untick' : 'Tick'} all: ${title}`, onclick: () => { gs.forEach((g) => set(g, !all)); draw(); } }, all ? 'Untick all' : 'Tick all')), gs.map(row));
  }
  function draw() {
    const ok = from.value && to.value && from.value <= to.value;
    groups = ok ? clearGroups(store.blocks(), { from: from.value, to: to.value }) : { google: [], hub: [] };
    const later = ok ? store.blocks().filter((b) => fromGoogle(b) && b.date > to.value) : [];
    const last = later.reduce((a, b) => (b.date > a ? b.date : a), '');
    clear(list).append(...[
      ok ? null : h('p.neg', { style: { margin: 0 } }, 'The first date has to be on or before the last.'),
      later.length ? h('p', { style: { margin: 0 } }, `${entries(later.length)} from Google ${later.length === 1 ? 'is' : 'are'} after these dates, up to ${day(last)}. `,
        h('button.linkish', { type: 'button', style: { minHeight: '44px' }, onclick: () => { to.value = last; draw(); } }, 'Include them')) : null,
      part('From Google Calendar', groups.google),
      part('Made in the hub', groups.hub),
      ok && !groups.google.length && !groups.hub.length ? h('p.muted', { style: { margin: 0 } }, 'Nothing on the calendar between these dates.') : null,
    ].filter(Boolean));
    count();
  }

  const { close, el } = openSheet({
    title: 'Clear calendar entries',
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      gcal.isConfigured() ? h('p.notice', { style: { margin: 0 } }, icon('warn'), 'Google sync is on, so cleared entries would come straight back. Under Google Calendar in Settings, set "Your calendar" to "Off: don\'t sync" first.') : null,
      h('p', { style: { margin: 0 } }, 'Ticked entries come off the hub\'s calendar. Your events in Google Calendar stay, and so do your jobs, tasks and tracked time. Tasks planned in a cleared entry go back to being unscheduled.'),
      h('div', { style: { display: 'flex', gap: '16px', flexWrap: 'wrap' } }, h('label.field', 'From', from), h('label.field', 'To', to)),
      list),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), go],
  });
  el.classList.add('clear-sheet');
  draw();
}
