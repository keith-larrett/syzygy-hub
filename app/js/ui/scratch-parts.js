// Pieces the three ScratchPad apps share.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { parseLength } from '../lib/scratch.js';

/** A part of the screen that redraws itself, with the cursor or focus back where it was. Fields that matter have a data-k. */
export function region(tag, draw) {
  const el = h(tag);
  const redraw = () => {
    const k = el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    clear(el).append(...[draw()].flat(Infinity).filter(Boolean));
    if (k) el.querySelector(`[data-k="${CSS.escape(k)}"]:not([disabled])`)?.focus();
  };
  redraw();
  return { el, redraw };
}

/** − 3 + with the count in the middle, which can be typed over. */
export function counter({ k, label, value, max = Infinity, unit, onChange }) {
  const input = h('input.num', { inputmode: 'numeric', 'aria-label': label, 'data-k': `${k}-n`, value: String(value),
    onfocus: () => input.select(),
    onkeydown: (e) => { if (e.key === 'Enter') input.blur(); },
    onchange: () => { const v = /^\s*\d+\s*$/.test(input.value) ? Math.min(Number(input.value), max) : value; input.value = String(v); if (v !== value) onChange(v); } });
  return h('div.stepper.scratch-stepper',
    h('button', { type: 'button', 'data-k': `${k}-less`, 'aria-label': `${label}: one less`, disabled: value <= 0, onclick: () => onChange(value - 1) }, '−'),
    h('div.stepper-val', input, h('span.stepper-unit', unit)),
    h('button', { type: 'button', 'data-k': `${k}-more`, 'aria-label': `${label}: one more`, disabled: value >= max, onclick: () => onChange(value + 1) }, '+'));
}

/**
 * A row of fields that adds something. `draft` holds what's typed, so it outlives a redraw.
 *   fields: [{ key, label, options?, needed?, length?, count?, ...input attributes }]
 *   length: a width or length, as 4.75 or 4 3/4;  count: a whole number, 1 or more
 * onSubmit gets the values typed and clears the draft.
 */
export function entryForm({ draft, blank, fields, submit, ic = 'plus', first, onSubmit, onCancel }) {
  const els = {};
  const values = () => { const out = {}; for (const f of fields) { const v = String(draft[f.key] ?? '').trim(); out[f.key] = f.number ? parseLength(v) : f.count ? Number(v) : v; } return out; };
  const fine = (f) => {
    const v = String(draft[f.key] ?? '').trim();
    if (!v) return !f.needed;
    if (f.length) return parseLength(v) > 0;
    return !f.count || (/^\d+$/.test(v) && Number(v) > 0);
  };
  return h('form.entry-form', { novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    let bad = null;
    for (const f of fields) { const ok = fine(f); els[f.key].toggleAttribute('aria-invalid', false); if (!ok) { els[f.key].setAttribute('aria-invalid', 'true'); bad ||= els[f.key]; } }
    if (bad) { bad.focus(); return; }
    const v = values();
    for (const k of Object.keys(draft)) delete draft[k];
    Object.assign(draft, blank);
    for (const f of fields) els[f.key].value = draft[f.key] ?? '';
    onSubmit(v);
    if (first) els[first].focus();
  } }, fields.map(({ key, label, options, needed, length, count, number, class: cls, ...attrs }) => {
    const set = (e) => { draft[key] = e.target.value; e.target.removeAttribute('aria-invalid'); };
    els[key] = options ? h('select.input', { onchange: set }, options.map(([v, l]) => h('option', { value: v, selected: v === draft[key] }, l)))
      : h('input.input', { value: draft[key] ?? '', autocomplete: 'off', oninput: set, ...(count ? { inputmode: 'numeric' } : {}), ...attrs });
    return h('label.field', { class: cls }, label, els[key]);
  }), h('div.entry-go', onCancel ? h('button.btn', { type: 'button', onclick: onCancel }, 'Cancel') : null,
    h('button.btn.primary', { type: 'submit' }, icon(ic, { size: 18 }), submit)));
}

export const nextId = (list) => Math.max(Date.now(), ...list.map((x) => (Number(x.id) || 0) + 1));
