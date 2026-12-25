// Idea lists: things worth keeping that have no time yet (Todoist's undated projects). Lists sit in
// groups such as Workshop and Personal. Ideas stay out of To-Do, Today and the calendar until one click
// moves them to To-Do. A list can count its time for an activity, and can become a job.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import { navigate } from '../lib/router.js';
import { plural } from '../lib/format.js';
import { slug } from '../lib/tsheets.js';
import { GROUPS, groupLists, onTodo } from '../lib/todo.js';
import { offered, isTracked, activityLabel } from '../lib/activities.js';
import { JOB_STATUSES } from '../lib/job-lists.js';
import { openSheet } from '../ui/sheet.js';
import { openMenu, menuFrom } from '../ui/menu.js';
import { draggable } from '../ui/drag.js';
import { todoRow, quickAdd } from '../ui/todo-list.js';

const draft = {};
let last = null; // the list looked at last, for coming back
const phone = () => window.matchMedia('(max-width: 819px)').matches;

export function renderLists(root, { id = null } = {}) {
  root.classList.add('wide');
  const groups = groupLists(planner.lists());
  const all = groups.flatMap((g) => g.lists);
  const cur = all.find((l) => l.id === id) || (phone() ? null : all.find((l) => l.id === last) || all[0]) || null;
  if (cur) last = cur.id;

  const index = h('nav.card.lists-index', { 'aria-label': 'Lists' }, groups.map((g) => h('div',
    h('p.eyebrow', g.name),
    g.lists.map((l) => indexRow(l)))));
  if (phone()) {
    if (cur) { root.append(h('nav.crumbs', { 'aria-label': 'Breadcrumb' }, h('a', { href: '#/lists' }, 'Idea lists'), icon('chevronRight'), h('span', cur.name)), listCard(cur)); return; }
    root.append(head(), index);
    return;
  }
  root.append(head(), h('div.lists-split', index, cur ? listCard(cur) : h('div.card.empty', h('h2', 'No lists yet'), h('p', 'Make a list for ideas you want to keep.'))));

  function head() {
    return h('div.page-head', h('div.grow', h('p.eyebrow', 'Ideas with no date, kept until you want them'), h('h1', 'Idea lists')),
      h('button.btn.primary', { type: 'button', onclick: () => editList(null) }, icon('plus', { size: 18 }), 'New list'));
  }

  function indexRow(l) {
    const n = planner.listTasks(l.id).length;
    const el = h('div.list-row', { 'data-list': l.id, 'aria-current': cur?.id === l.id && !phone() ? 'page' : null, oncontextmenu: (e) => { e.preventDefault(); listMenu(l, { x: e.clientX, y: e.clientY }); }, onclick: () => navigate(`/lists/${l.id}`) },
      h(`span.cat-dot.cat-${planner.catFor({ projectId: l.id })}`),
      h('div.list-name', { role: 'link', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter') navigate(`/lists/${l.id}`); } }, l.name),
      h('span.num.muted', n ? String(n) : ''));
    draggable(el, { data: l.id, targets: '.list-row', canDrop: (t, d) => t.dataset.list !== d, onDrop: (t, d) => planner.reorderList(d, t.dataset.list) });
    return el;
  }

  function listCard(l) {
    const list = planner.listTasks(l.id);
    const a = store.activity(l.activityId);
    const place = { projectId: l.id };
    const toggle = (t) => {
      const on = onTodo(t);
      return h(`button.btn.small.to-todo${on ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(on), title: on ? 'On To-Do. Click to take it off, back to just an idea.' : 'Move to To-Do', onclick: () => planner.setTodo(t.id, !on) }, icon(on ? 'check' : 'plus', { size: 16 }), on ? 'On To-Do' : 'To-Do');
    };
    const box = h('div.idea-rows', list.map((t) => todoRow(t, {
      list, place, showList: false, showPriority: t.priority < 4, end: toggle(t),
      extra: { targets: '.list-row', onDrop: (target, tid) => { const to = target.dataset.list; if (to !== l.id) planner.placeTask(tid, planner.listTasks(to), 1e6, { projectId: to }); } },
    })));
    return h('section.card.pad.list-card',
      h('div.list-head',
        h('div.grow', h('h2.section-title', l.name),
          h('p.muted', [plural(list.length, 'task'), a ? `time counts as ${activityLabel(a, l.partId)}` : null].filter(Boolean).join(' · '))),
        h('button.btn', { type: 'button', disabled: !list.length, onclick: () => jobSheet(l) }, icon('jobs', { size: 18 }), h('span.hide-phone', 'Make it a job'), h('span.only-phone', 'Job')),
        h('button.icon-btn', { type: 'button', 'aria-label': `Actions for ${l.name}`, onclick: (e) => listMenu(l, { from: e.currentTarget }) }, icon('more'))),
      quickAdd({ id: `list-${l.id}`, draft, placeholder: 'Add an idea', label: `Add an idea to ${l.name}`, where: l.name, defaults: () => ({ projectId: l.id, todo: false }) }),
      list.length ? box : h('p.muted', 'Nothing in this list yet.'));
  }

  function listMenu(l, at) {
    const order = groups.flatMap((g) => g.lists);
    const i = order.findIndex((x) => x.id === l.id);
    const items = [
      { label: 'Edit list', icon: 'edit', onClick: () => editList(l) },
      planner.listTasks(l.id).length ? { label: 'Make it a job', icon: 'jobs', onClick: () => jobSheet(l) } : null,
      i > 0 ? { label: 'Move up', icon: 'up', onClick: () => planner.reorderList(l.id, order[i - 1].id) } : null,
      i < order.length - 1 ? { label: 'Move down', icon: 'down', onClick: () => planner.reorderList(l.id, order[i + 1].id) } : null,
      { label: 'Delete list', icon: 'trash', danger: true, onClick: () => deleteSheet(l) },
    ];
    return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
  }
}

/** Add a list, or change one. */
function editList(l) {
  const all = planner.lists();
  const names = [...new Set([...GROUPS, ...all.map((x) => x.group)])];
  const st = { activityId: l?.activityId || null, partId: l?.partId || null };
  const name = h('input.input', { value: l?.name || '', placeholder: 'Name' });
  const group = h('select.input', names.map((g) => h('option', { value: g, selected: g === (l?.group || 'Workshop') }, g)), h('option', { value: '__new' }, 'New group…'));
  const newGroup = h('input.input', { placeholder: 'Name of the group', 'aria-label': 'Name of the new group', hidden: true });
  group.addEventListener('change', () => { newGroup.hidden = group.value !== '__new'; if (!newGroup.hidden) newGroup.focus(); });
  const acts = offered(store.activities(), { keep: st.activityId });
  const activity = h('select.input', { onchange: () => { st.activityId = activity.value || null; st.partId = null; drawPart(); } },
    h('option', { value: '', selected: !st.activityId }, 'None'), acts.map((a) => h('option', { value: a.id, selected: a.id === st.activityId }, isTracked(a) ? a.name : `${a.name} (not tracked)`)));
  const partWrap = h('label.field');
  function drawPart() {
    const parts = store.activity(st.activityId)?.parts || [];
    const sel = h('select.input', { onchange: () => { st.partId = sel.value || null; } }, h('option', { value: '', selected: !st.partId }, 'Not given'), parts.map((p) => h('option', { value: p.id, selected: p.id === st.partId }, p.name)));
    clear(partWrap).append('Which one', sel);
    partWrap.hidden = !parts.length;
  }
  drawPart();
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const submit = () => {
    const n = name.value.trim();
    const g = group.value === '__new' ? newGroup.value.trim() : group.value;
    if (!n) { err.textContent = 'Give it a name'; name.focus(); return; }
    if (!g) { err.textContent = 'Give the new group a name'; newGroup.focus(); return; }
    if (all.some((x) => x.id !== l?.id && x.name.toLowerCase() === n.toLowerCase())) { err.textContent = `There's already a list called ${n}`; return; }
    const next = { cat: { Workshop: 'shop', Personal: 'pers' }[g] || 'admin', ...l, name: n, group: g, ...st };
    close();
    if (l) planner.saveLists(all.map((x) => (x.id === l.id ? next : x)), `Saved ${n}`);
    else {
      const base = slug(n) || 'list';
      let nid = base; for (let i = 2; all.some((x) => x.id === nid); i++) nid = `${base}-${i}`;
      planner.saveLists([...all, { ...next, id: nid }], `List added: ${n}`);
      navigate(`/lists/${nid}`);
    }
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const { close } = openSheet({
    title: l ? 'Edit list' : 'New list',
    body: h('div', { style: { display: 'grid', gap: '16px' } }, h('label.field', 'Name', name), h('label.field', 'Group', group), newGroup,
      h('label.field', 'Time counts as', activity, h('span.hint', 'When you start the clock on a task from this list.')), partWrap, err),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: submit }, l ? 'Save' : 'Add list')],
  });
  if (!l) setTimeout(() => name.focus(), 50);
}

function deleteSheet(l) {
  const n = planner.listTasks(l.id).length;
  const to = h('select.input',
    planner.lists().filter((x) => x.id !== l.id).sort((x, y) => (y.group === l.group) - (x.group === l.group)).map((x) => h('option', { value: x.id }, `Move to ${x.name}`)),
    h('option', { value: 'todo' }, 'Move to To-Do'), h('option', { value: 'delete' }, 'Delete them too'));
  const { close } = openSheet({
    title: `Delete ${l.name}?`,
    body: n ? h('label.field', `Its ${plural(n, 'task')}`, to) : h('p', { style: { margin: 0 } }, 'The list is empty.'),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { close(); planner.deleteList(l.id, n ? to.value : 'todo'); navigate('/lists', { replace: true }); } }, 'Delete list')],
  });
}

/** Turn a list into a job. */
function jobSheet(l) {
  const n = planner.listTasks(l.id).length;
  const types = store.settings().workTypes;
  const name = h('input.input', { value: l.name });
  const client = h('select.input', h('option', { value: '' }, 'Choose a client'), store.clients().sort((a, b) => (a.name || '').localeCompare(b.name || '')).map((c) => h('option', { value: c.id }, c.name || 'Unnamed client')));
  const type = h('select.input', types.map((t) => h('option', { value: t.id, selected: t.id === 'shallow' }, `${t.symbol} ${t.name}`)));
  const status = h('select.input', JOB_STATUSES.filter((s) => !['closed', 'unproductive'].includes(s.id)).map((s) => h('option', { value: s.id, selected: s.id === 'design' }, s.label)));
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const { close } = openSheet({
    title: `Make ${l.name} a job`,
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      h('p', { style: { margin: 0 } }, `Its ${plural(n, 'task')} move to the job, in one phase you can split up later. The list goes away.`),
      h('label.field', 'Job name', name),
      h('label.field', 'Client', client, h('span.hint', 'Every job needs one. For a shop project, use yourself or the shop. ', h('a', { href: '#/clients/new', onclick: () => close() }, 'New client'))),
      h('div.grid.cols-2', h('label.field', 'Job type', type), h('label.field', 'Status', status)), err),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        if (!name.value.trim()) { err.textContent = 'Give the job a name'; name.focus(); return; }
        if (!client.value) { err.textContent = 'Choose a client'; client.focus(); return; }
        close();
        navigate(`/jobs/${planner.listToJob(l.id, { name: name.value.trim(), clientId: client.value, status: status.value, jobType: type.value })}`);
      } }, 'Make the job')],
  });
}
