// Job templates on the job form: save this job's phases and tasks under a name, or bring one in.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';
import { newId } from '../lib/ids.js';
import * as store from '../data/store.js';
import { putTemplate, findTemplate } from '../lib/phases.js';
import { openSheet } from './sheet.js';

export const countText = (phases) => {
  const on = phases.filter((p) => p.on !== false);
  return `${plural(on.length, 'phase')}, ${plural(on.reduce((n, p) => n + (p.steps?.length || 0), 0), 'task')}`;
};

/** Every template there is: Keith's own by name, then the ones by job type (Ask Claude), then the starter. */
function choices() {
  const s = store.settings();
  return [
    ...[...(s.templates || [])].sort((a, b) => a.name.localeCompare(b.name)).map((t) => ({ name: t.name, phases: t.phases, own: true })),
    ...[...(s.typeTemplates || [])].sort((a, b) => a.type.localeCompare(b.type)).map((t) => ({ name: `${t.type} (from past jobs)`, phases: t.phases })),
    { name: 'Starter template', phases: s.phaseTemplate },
  ];
}

/** Ask for a name and save the phases as a template. onSaved(name). */
export function saveTemplateSheet({ phases, suggest = '', onSaved }) {
  const note = h('p.muted', { style: { margin: '10px 0 0', fontSize: '13.5px' } });
  const btn = h('button.btn.primary', { type: 'button', onclick: save });
  const input = h('input.input', { value: suggest, placeholder: 'e.g. Platforms', oninput: check, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } } });
  function check() {
    const old = findTemplate(store.settings().templates, input.value);
    note.textContent = old ? `Replaces your "${old.name}" template (${countText(old.phases)}) with this one (${countText(phases)}).` : `Saves ${countText(phases)}. Hours, dates and prices aren't included.`;
    btn.textContent = old ? 'Replace template' : 'Save template';
    btn.disabled = !input.value.trim();
  }
  function save() {
    const name = input.value.trim();
    if (!name) return;
    store.saveSettings({ templates: putTemplate(store.settings().templates || [], { id: newId(), name, phases }) }, `Template "${name}" saved`);
    close();
    onSaved?.(name);
  }
  check();
  const { close } = openSheet({ title: 'Save as template', body: h('div', h('label.field', 'Template name', input), note),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), btn] });
  input.focus(); input.select();
}

/**
 * Pick a template. When the job already has work in its list (canAdd), ask whether to add or replace.
 * onPick({ name, phases, own }, 'add' | 'replace')
 */
export function chooseTemplateSheet({ canAdd, onPick }) {
  const list = choices();
  let picked = list[0];
  const preview = h('div.tpl-preview');
  const show = () => {
    preview.replaceChildren(...picked.phases.filter((p) => p.on !== false).map((p) => h('div', h('strong', p.name), h('span.muted', p.steps?.length ? ` · ${p.steps.join(', ')}` : ''))));
  };
  const rows = list.map((t, i) => h('label.tpl-row', h('input', { type: 'radio', name: 'tpl', checked: i === 0, onchange: () => { picked = t; show(); } }),
    h('span', { style: { flex: 1, fontWeight: 500 } }, t.name), h('span.muted', { style: { fontSize: '13px' } }, countText(t.phases))));
  show();
  const go = (mode) => { close(); onPick(picked, mode); };
  const { close } = openSheet({
    title: 'Use a template',
    body: h('div', h('div', { role: 'radiogroup', 'aria-label': 'Template' }, rows), preview,
      canAdd ? h('p.muted', { style: { margin: '12px 0 0', fontSize: '13.5px' } }, 'Add keeps what\'s on this job and adds what\'s missing. Replace swaps the whole list, but keeps any phase with time clocked on it. Nothing changes until you save the job.') : null),
    actions: [
      canAdd ? null : h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), // the sheet has a close button; three don't fit a phone
      canAdd ? h('button.btn', { type: 'button', onclick: () => go('replace') }, 'Replace the list') : null,
      h('button.btn.primary', { type: 'button', onclick: () => go(canAdd ? 'add' : 'replace') }, canAdd ? [icon('plus', { size: 18 }), 'Add to this job'] : 'Use template'),
    ],
  });
}
