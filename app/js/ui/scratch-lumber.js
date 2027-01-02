// LumberTracker: boards used, pieces that went back to stock, and the board feet they come to.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { THICKNESSES, makeBoard, makeReturn, lumberTotals } from '../lib/scratch.js';
import { region, entryForm, nextId } from './scratch-parts.js';
import { toast } from './toast.js';

const BLANK = { thickness: '4/4', width: '', length: '', quantity: '1' };
const bf = (v) => `${v.toFixed(2)} BF`;

export function lumberApp(ctx) {
  const { ui, changed } = ctx;
  ui.board ||= { ...BLANK };
  ui.back ||= { ...BLANK };

  const project = (patch) => { ctx.data = { ...ctx.data, project: { ...ctx.data.project, ...patch } }; changed(); };
  const info = h('div.scratch-fields', h('label.field', 'Wood species', h('input.input', { value: ctx.data.project.woodSpecies, placeholder: 'e.g. White Oak', oninput: (e) => project({ woodSpecies: e.target.value }) })));

  const set = (key, list) => { ctx.data = { ...ctx.data, [key]: list }; lists.redraw(); totals.redraw(); changed(); };
  const add = (key, make) => (v) => set(key, [...ctx.data[key], make({ ...v, id: nextId(ctx.data[key]) })]);
  const remove = (key, row) => {
    const at = ctx.data[key].indexOf(row);
    set(key, ctx.data[key].filter((x) => x !== row));
    toast(`Took off ${row.thickness}, ${row.width} × ${row.length}`, { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => {
      if (!lists.el.isConnected) return;
      const l = [...ctx.data[key]]; l.splice(at, 0, row); set(key, l); toast('Put back');
    } }, 'Undo') });
  };

  const size = [
    { key: 'thickness', label: 'Thickness', options: THICKNESSES.map(([v, l]) => [v, l]) },
    { key: 'width', label: 'Width (in)', needed: true, length: true, number: true, placeholder: 'e.g. 9.5' },
    { key: 'length', label: 'Length (in)', needed: true, length: true, number: true, placeholder: 'e.g. 96' }];

  const table = (key, rows, many) => h('div', { style: { overflowX: 'auto' } }, h('table.table.scratch-table',
    h('thead', h('tr', h('th', 'Thickness'), h('th.r', 'Width'), h('th.r', 'Length'), many ? [h('th.r', 'Qty'), h('th.r', 'BF each')] : null, h('th.r', many ? 'Total BF' : 'Board feet'), h('th', h('span.sr-only', 'Actions')))),
    h('tbody', rows.map((b) => h('tr', h('td.num', b.thickness), h('td.r.num', b.width), h('td.r.num', b.length),
      many ? [h('td.r.num', b.quantity), h('td.r.num', b.boardFeet.toFixed(2))] : null,
      h('td.r.num', h('strong', (many ? b.totalBoardFeet : b.boardFeet).toFixed(2))),
      h('td.r', h('button.icon-btn', { type: 'button', 'aria-label': `Take off ${b.thickness}, ${b.width} by ${b.length}`, title: 'Take off', onclick: () => remove(key, b) }, icon('trash', { size: 18 }))))))));

  const used = h('div'); const back = h('div');
  const lists = region('div', () => {
    used.replaceChildren(...(ctx.data.boards.length ? [table('boards', ctx.data.boards, true)] : []));
    back.replaceChildren(...(ctx.data.stockReturns.length ? [table('stockReturns', ctx.data.stockReturns, false)] : []));
    return [];
  });
  lists.el.hidden = true;

  const waste = h('input.input.num', { inputmode: 'decimal', value: String(ctx.data.project.wastePercentage), 'data-needed': 'Use a number for the waste, like 10.', oninput: () => {
    const v = waste.value.trim() === '' ? 0 : Number(waste.value);
    if (!(v >= 0 && v <= 100)) { waste.setAttribute('aria-invalid', 'true'); return; }
    waste.removeAttribute('aria-invalid');
    project({ wastePercentage: v }); totals.redraw();
  } });
  const totals = region('div.scratch-totals', () => {
    const t = lumberTotals(ctx.data);
    const row = (label, v, cls = '') => h(`div${cls}`, h('span', label), h('span.num', v));
    return [row('Boards used', bf(t.used)), row('Returned to stock', `− ${bf(t.returned)}`), row('Net', bf(t.net), '.sum'), row(`With ${ctx.data.project.wastePercentage}% waste`, bf(t.total), '.total')];
  });

  return { info, el: h('div.scratch-lumber',
    h('div.scratch-groups',
      h('section.card.pad', h('h2.section-title', 'Boards used'),
        entryForm({ draft: ui.board, blank: BLANK, first: 'width', submit: 'Add board', onSubmit: add('boards', makeBoard), fields: [...size, { key: 'quantity', label: 'Quantity', needed: true, count: true }] }), used),
      h('section.card.pad', h('h2.section-title', 'Returned to stock'), h('p.muted.small', { style: { margin: '2px 0 0' } }, 'What was left over and went back on the rack.'),
        entryForm({ draft: ui.back, blank: BLANK, first: 'width', submit: 'Add return', onSubmit: add('stockReturns', makeReturn), fields: size }), back)),
    h('section.card.pad.scratch-side', h('h2.section-title', 'Totals'), h('label.field', { style: { maxWidth: '140px' } }, 'Waste (%)', waste), totals.el), lists.el) };
}
