// CutListTracker: each part's finished and rough size, how many are rough cut, and how many are cut to final size.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { parseLength, toFraction, roughSize, setCut, setFinalized, editItem } from '../lib/scratch.js';
import { region, entryForm, counter, nextId } from './scratch-parts.js';
import { confirmSheet } from './sheet.js';
import { toast } from './toast.js';

const BLANK = { thickness: '', width: '', length: '', quantity: '', description: '' };
const FIELDS = [
  { key: 'thickness', label: 'Thickness', needed: true, placeholder: 'e.g. 3/4' },
  { key: 'width', label: 'Width (in)', needed: true, length: true, placeholder: 'e.g. 1 3/4' },
  { key: 'length', label: 'Length (in)', needed: true, length: true, placeholder: 'e.g. 39 7/16' },
  { key: 'quantity', label: 'Qty needed', needed: true, count: true },
  { key: 'description', label: 'Description', placeholder: 'Optional', class: 'wide' }];
const pieces = (n) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

export function cutlistApp(ctx) {
  const { ui, changed } = ctx;
  ui.part ||= { ...BLANK };
  ui.more ||= {};

  const set = (patch) => { ctx.data = { ...ctx.data, projectInfo: { ...ctx.data.projectInfo, ...patch } }; changed(); };
  const field = (key, label, attrs = {}) => h('label.field', label, h('input.input', { value: ctx.data.projectInfo[key], ...attrs, oninput: (e) => set({ [key]: e.target.value }) }));
  const over = (key, label) => h('label.field', label, h('input.input', { value: ctx.data.projectInfo[key], 'data-needed': 'Use a length for the oversize, like 0.125 or 1/8.', oninput: (e) => {
    const bad = Number.isNaN(parseLength(e.target.value));
    if (bad) e.target.setAttribute('aria-invalid', 'true'); else e.target.removeAttribute('aria-invalid');
    if (!bad) { set({ [key]: e.target.value }); list.redraw(); }
  } }));
  const info = h('div.scratch-fields.four', field('woodSpecies', 'Wood species', { placeholder: 'e.g. Maple' }), field('notes', 'Notes', { placeholder: 'Optional' }), over('oversizeWidth', 'Oversize width (in)'), over('oversizeLength', 'Oversize length (in)'));

  const setList = (l) => { ctx.data = { ...ctx.data, cutList: l }; list.redraw(); changed(); };
  const put = (item, next) => setList(ctx.data.cutList.map((x) => (x.id === item.id ? next : x)));
  /** Do it, with a way back: what it was before goes back in the list. */
  const withUndo = (message, next) => {
    const before = ctx.data.cutList;
    setList(next);
    toast(message, { duration: 6000, action: h('button.btn', { type: 'button', onclick: () => { if (!list.el.isConnected) return; setList(before); toast('Put back'); } }, 'Undo') });
  };

  function card(item) {
    if (ui.editing === item.id) {
      const done = () => { ui.editing = null; ui.edit = null; list.redraw(); };
      return h('div.cut-item', h('h3', 'Edit part'), entryForm({ draft: ui.edit, blank: {}, submit: 'Done', ic: 'check', fields: FIELDS, onCancel: done, onSubmit: (v) => { ui.editing = null; ui.edit = null; put(item, editItem(item, v)); } }));
    }
    const left = item.quantity - item.cut;
    const rough = roughSize(item, ctx.data.projectInfo);
    const toFinal = item.cut - item.finalized;
    const name = item.description || `${item.thickness} × ${item.width} × ${item.length}`;
    const addMore = () => { const n = /^\s*\d+\s*$/.test(ui.more[item.id] || '') ? Number(ui.more[item.id]) : 0; delete ui.more[item.id]; if (n) put(item, setCut(item, item.cut + n)); else list.redraw(); };
    const btn = (k, label, ic, onclick) => h('button.icon-btn', { type: 'button', 'data-k': `${item.id}-${k}`, 'aria-label': `${label} ${name}`, title: label, onclick }, icon(ic, { size: 20 }));
    return h(`div.cut-item${left <= 0 ? '.done' : ''}`,
      h('div.cut-top',
        h('div.grow',
          item.description ? h('strong.cut-name', item.description) : null,
          h('div.cut-size', h('span', 'Final'), h('strong.num', `${item.thickness} × ${item.width} × ${item.length}`)),
          h('div.cut-size.rough', h('span', 'Rough'), h('span.num', `${item.thickness} × ${toFraction(rough.width)} × ${toFraction(rough.length)}`))),
        h(`span.chip.${left <= 0 ? 'st-good' : 'st-warn'}`, icon(left <= 0 ? 'check' : 'time'), left > 0 ? `${left} to cut` : left ? `All cut, ${-left} extra` : 'All cut'),
        h('div.cut-btns',
          btn('edit', 'Edit', 'edit', () => { ui.editing = item.id; ui.edit = { thickness: item.thickness, width: item.width, length: item.length, quantity: String(item.quantity), description: item.description }; list.redraw(); list.el.querySelector('.entry-form input')?.focus(); }),
          btn('reset', 'Reset counts of', 'undo', () => withUndo(`Counts reset: ${name}`, ctx.data.cutList.map((x) => (x.id === item.id ? setCut(x, 0) : x)))),
          btn('del', 'Delete', 'trash', () => withUndo(`Deleted ${name}`, ctx.data.cutList.filter((x) => x.id !== item.id))))),
      h('div.cut-progress', h('div.bar', h(`i${left <= 0 ? '.done' : ''}`, { style: { width: `${Math.min(1, item.cut / item.quantity) * 100}%` } })), h('span.num', `${item.cut} of ${item.quantity}`)),
      h('div.cut-counts',
        h('div.cut-count', h('span.cut-label', 'Rough cut'),
          counter({ k: `${item.id}-cut`, label: `${name}, rough cut`, value: item.cut, unit: `of ${item.quantity}`, onChange: (v) => put(item, setCut(item, v)) }),
          h('form.cut-add', { onsubmit: (e) => { e.preventDefault(); addMore(); } },
            h('input.input.num', { inputmode: 'numeric', 'data-k': `${item.id}-more`, 'aria-label': `Pieces to add to ${name}`, placeholder: '0', value: ui.more[item.id] || '', oninput: (e) => { ui.more[item.id] = e.target.value; } }),
            h('button.btn', { type: 'submit' }, 'Add pieces'))),
        h('div.cut-count', h('span.cut-label', 'Finalized to size'),
          counter({ k: `${item.id}-fin`, label: `${name}, finalized`, value: item.finalized, max: item.cut, unit: `of ${item.cut} cut`, onChange: (v) => put(item, setFinalized(item, v)) }),
          h('span.muted', item.cut ? (toFinal ? `${pieces(toFinal)} still to finalize` : 'All finalized') : 'Nothing cut yet'))));
  }

  const list = region('div.cut-list', () => {
    const l = ctx.data.cutList;
    if (!l.length) return h('div.card.empty', h('h2', 'No parts yet'), h('p', 'Add the first one above.'));
    return h('section.card.pad',
      h('div.card-head', h('h2.section-title', 'Parts'), l.some((i) => i.cut) ? h('button.btn', { type: 'button', onclick: async () => {
        if (await confirmSheet({ title: 'Reset all counts?', message: 'Every part goes back to none cut and none finalized. The parts stay.', confirmLabel: 'Reset all' })) withUndo('All counts reset', ctx.data.cutList.map((x) => setCut(x, 0)));
      } }, icon('undo', { size: 18 }), 'Reset all') : null),
      l.map(card));
  });

  return { info, el: h('div.scratch-groups',
    h('section.card.pad', h('h2.section-title', 'Add a part'), entryForm({ draft: ui.part, blank: BLANK, fields: FIELDS, first: 'thickness', submit: 'Add part',
      onSubmit: (v) => setList([...ctx.data.cutList, { ...v, id: nextId(ctx.data.cutList), cut: 0, finalized: 0 }]) })),
    list.el) };
}
