// Every delivery: late ones, what's on its way, and what has come, with a search across all of them.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { localDate } from '../lib/time.js';
import { upcoming, delivered, matches } from '../lib/deliveries.js';
import { deliveryRow, openDeliverySheet } from '../ui/deliveries.js';

const PAGE = 50;
let text = '';
let asked = null; // the search a link brought here, used once
let shown = PAGE;

export function renderDeliveries(root, { q = null } = {}) {
  if (q !== asked) { asked = q; text = q || ''; shown = PAGE; }
  const input = h('input', { type: 'search', value: text, placeholder: 'Search deliveries', 'aria-label': 'Search deliveries', autocomplete: 'off', oninput: () => { text = input.value; shown = PAGE; draw(); } });
  const lists = h('div', { style: { display: 'grid', gap: '20px' } });
  const card = (title, rows, more) => (rows.length ? h('section.card.pad.today-look', h('div.card-head', h('h2.disp', title), h('span.num.muted', rows.length)), (more ? rows.slice(0, shown) : rows).map((d) => deliveryRow(d)),
    more && rows.length > shown ? h('button.btn', { type: 'button', onclick: () => { shown += PAGE; draw(); } }, 'Show more') : null) : null);
  function draw() {
    const all = store.deliveries();
    const list = all.filter((d) => matches(d, text, [d.jobId && planner.jobName(d.jobId), d.poId && store.purchaseOrder(d.poId)?.number]));
    const up = upcoming(list, localDate(), { dayOf: store.deliveryDay });
    const cards = [card('Late', up.late), card('On the way', [...up.soon, ...up.later]), card('Delivered', delivered(list), true)].filter(Boolean);
    clear(lists).append(...(cards.length ? cards : [h('div.card.empty', h('h2', all.length ? 'No match' : 'No deliveries yet'), h('p', all.length ? 'Try fewer words, or part of the tracking number.' : 'Add one and it shows on Today until you check it off.'))]));
  }
  draw();
  root.append(
    h('div.page-head', h('div.grow', h('h1', 'Deliveries')), h('button.btn.primary', { type: 'button', onclick: () => openDeliverySheet() }, icon('plus', { size: 18 }), 'Add a delivery')),
    h('label.search.lg', { style: { marginBottom: '20px' } }, icon('search', { size: 18 }), input), lists);
}
