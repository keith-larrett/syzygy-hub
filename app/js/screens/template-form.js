// Edit one saved job template (Settings > Job templates).
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import { navigate } from '../lib/router.js';
import { toast } from '../ui/toast.js';
import { planTree } from '../ui/plan-tree.js';
import { toDraft, templatePhases, nextPhaseNumber, findTemplate } from '../lib/phases.js';

export function renderTemplateForm(root, { id }) {
  const t = (store.settings().templates || []).find((x) => x.id === id);
  if (!t) { root.append(h('div.card.empty', h('h2', 'Template not found'), h('a', { href: '#/settings' }, 'Back to Settings'))); return; }
  let draft = toDraft(t.phases);
  const name = h('input.input', { id: 'f-tpl', value: t.name });
  const tree = planTree({ phases: () => draft, newNumber: () => nextPhaseNumber(draft), clockedHours: () => '' });

  function save() {
    const nm = name.value.trim();
    const other = findTemplate(store.settings().templates, nm);
    if (!nm || (other && other.id !== id)) { toast(nm ? `You already have a template called "${other.name}".` : 'Give the template a name.'); name.focus(); return; }
    draft = draft.filter((p) => p.name.trim() || p.items.some((i) => i.title.trim()));
    if (tree.badPhase()) { toast('Give this phase a name, or delete it.'); return; }
    store.saveSettings({ templates: store.settings().templates.map((x) => (x.id === id ? { ...x, name: nm, phases: templatePhases(draft) } : x)) }, `Template "${nm}" saved`);
    navigate('/settings');
  }

  root.append(
    h('nav.crumbs', { 'aria-label': 'Breadcrumb' }, h('a', { href: '#/settings' }, 'Settings'), icon('chevronRight'), h('span', 'Job template')),
    h('div.page-head',
      h('div.grow', h('p.eyebrow', 'Job template'), h('h1', t.name)),
      h('a.btn', { href: '#/settings' }, 'Cancel'),
      h('button.btn.primary.lg', { type: 'button', onclick: save }, icon('check', { size: 18 }), 'Save template')),
    h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', maxWidth: '820px' } },
      h('div.card.pad', h('label.field', 'Template name', name), h('p.muted', { style: { margin: '10px 0 0', fontSize: '13.5px' } }, 'Changes apply to jobs you use it on from now on. Existing jobs stay as they are.')),
      h('div.card.pad', tree.el)));
}
