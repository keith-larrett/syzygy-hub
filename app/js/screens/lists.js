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
import { stepList, onTodo } from '../lib/todo.js';
import { offered, isTracked, activityLabel, liveParts } from '../lib/activities.js';
import { JOB_STATUSES, workTypeLabel } from '../lib/job-lists.js';
import { openSheet } from '../ui/sheet.js';
import { openMenu, menuFrom } from '../ui/menu.js';
import { draggable } from '../ui/drag.js';
import { todoRow, quickAdd } from '../ui/todo-list.js';

const draft = {};
let last = null; // the list looked at last, for coming back
const phone = () => window.matchMedia('(max-width: 819px)').matches;

export function renderLists(root, { id = null } = {}) {
  root.classList.add('wide');
  const groups = planner.listGroups({ empty: true });
  const all = groups.flatMap((g) => g.lists);
  const cur = all.find((l) => l.id === id) || (phone() ? null : all.find((l) => l.id === last) || all[0]) || null;
  if (cur) last = cur.id;

  const index = h('nav.card.lists-index', { 'aria-label': 'Lists' }, groups.map((g) => groupEl(g)),
    h('button.linkish', { type: 'button', onclick: () => editGroup(null) }, '+ New group'));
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
      h('span.num.muted', n ? String(n) : ''),
      h('button.icon-btn', { type: 'button', 'aria-label': `Actions for the list ${l.name}`, title: 'Edit or move this list', onclick: (e) => { e.stopPropagation(); listMenu(l, { from: e.currentTarget }); } }, icon('more', { size: 20 })));
    draggable(el, {
      data: l.id,
      targets: '.list-row, .list-group',
      canDrop: (t, d, e) => {
        if (t.dataset.list === d) return false;
        t.classList.toggle('drop-after', !!t.dataset.list && isLower(t, e));
        return true;
      },
      onDrop: (t, d, e) => {
        const group = t.closest('.list-group').dataset.group;
        const { lists } = groups.find((g) => g.name === group);
        const rest = lists.filter((x) => x.id !== d);
        const at = t.dataset.list ? rest.findIndex((x) => x.id === t.dataset.list) + (isLower(t, e) ? 1 : 0) : 0;
        planner.moveList(d, group, rest[at]?.id || null);
      },
    });
    return el;
  }

  function groupEl(g) {
    // The heading is what's dragged; the whole group is where another one lands.
    const top = h('div.list-group-head', { oncontextmenu: (e) => { e.preventDefault(); groupMenu(g, { x: e.clientX, y: e.clientY }); } },
      h('p.eyebrow', g.name),
      h('button.icon-btn', { type: 'button', 'aria-label': `Actions for the group ${g.name}`, title: 'Edit or move this group', onclick: (e) => groupMenu(g, { from: e.currentTarget }) }, icon('more', { size: 20 })));
    draggable(top, {
      data: g.name,
      targets: '.list-group',
      canDrop: (t, d, e) => {
        if (t.dataset.group === d) return false;
        t.classList.toggle('drop-after', isLower(t, e));
        return true;
      },
      onDrop: (t, d, e) => {
        const rest = groups.map((x) => x.name).filter((n) => n !== d);
        planner.moveGroup(d, rest[rest.indexOf(t.dataset.group) + (isLower(t, e) ? 1 : 0)] || null);
      },
    });
    return h('div.list-group', { 'data-group': g.name }, top, g.lists.length ? g.lists.map((l) => indexRow(l)) : h('p.muted.list-none', 'No lists in this group. Drag one here.'));
  }

  function groupMenu(g, at) {
    const names = groups.map((x) => x.name);
    const i = names.indexOf(g.name);
    const items = [
      { label: 'Rename group', icon: 'edit', onClick: () => editGroup(g.name) },
      { label: 'New list in this group', icon: 'plus', onClick: () => editList(null, g.name) },
      i > 0 ? { label: 'Move up', icon: 'up', onClick: () => planner.moveGroup(g.name, names[i - 1]) } : null,
      i < names.length - 1 ? { label: 'Move down', icon: 'down', onClick: () => planner.moveGroup(g.name, names[i + 2] || null) } : null,
      // Lists have to be in some group.
      names.length > 1 || !g.lists.length ? { label: 'Delete group', icon: 'trash', danger: true, onClick: () => (g.lists.length ? deleteGroupSheet(g, names) : planner.deleteGroup(g.name)) } : null,
    ];
    return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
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
    const up = stepList(groups, l.id, -1); const down = stepList(groups, l.id, 1);
    const items = [
      { label: 'Edit list', icon: 'edit', onClick: () => editList(l) },
      planner.listTasks(l.id).length ? { label: 'Make it a job', icon: 'jobs', onClick: () => jobSheet(l) } : null,
      up ? { label: up[0] === l.group ? 'Move up' : `Move up to ${up[0]}`, icon: 'up', onClick: () => planner.moveList(l.id, ...up) } : null,
      down ? { label: down[0] === l.group ? 'Move down' : `Move down to ${down[0]}`, icon: 'down', onClick: () => planner.moveList(l.id, ...down) } : null,
      { label: 'Delete list', icon: 'trash', danger: true, onClick: () => deleteSheet(l) },
    ];
    return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
  }
}

/** Is the pointer over the lower half? Then what's dragged goes after. */
const isLower = (el, e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };

/** Add a group, or rename one. */
function editGroup(old) {
  const names = planner.listGroups({ empty: true }).map((g) => g.name);
  const name = h('input.input', { value: old || '', placeholder: 'Name' });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const submit = () => {
    const n = name.value.trim();
    if (!n) { err.textContent = 'Give it a name'; name.focus(); return; }
    if (names.some((x) => x !== old && x.toLowerCase() === n.toLowerCase())) { err.textContent = `There's already a group called ${n}`; return; }
    close();
    if (!old) planner.addGroup(n);
    else if (n !== old) planner.renameGroup(old, n);
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  const { close } = openSheet({
    title: old ? 'Rename group' : 'New group',
    body: h('div', { style: { display: 'grid', gap: '16px' } }, h('label.field', 'Name', name), err),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: submit }, old ? 'Save' : 'Add group')],
  });
  name.focus();
}

function deleteGroupSheet(g, names) {
  const to = h('select.input', names.filter((n) => n !== g.name).map((n) => h('option', { value: n }, `Move to ${n}`)));
  const { close } = openSheet({
    title: `Delete the group ${g.name}?`,
    body: h('label.field', `Its ${plural(g.lists.length, 'list')}`, to, h('span.hint', 'The lists and their tasks are kept.')),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => { close(); planner.deleteGroup(g.name, to.value); } }, 'Delete group')],
  });
}

/** Add a list, or change one. */
function editList(l, into = null) {
  const all = planner.lists();
  const names = planner.listGroups({ empty: true }).map((g) => g.name);
  const st = { activityId: l?.activityId || null, partId: l?.partId || null };
  const name = h('input.input', { value: l?.name || '', placeholder: 'Name' });
  const group = h('select.input', names.map((g) => h('option', { value: g, selected: g === (l?.group || into || names[0]) }, g)), h('option', { value: '__new' }, 'New group…'));
  const newGroup = h('input.input', { placeholder: 'Name of the group', 'aria-label': 'Name of the new group', hidden: names.length > 0 });
  group.addEventListener('change', () => { newGroup.hidden = group.value !== '__new'; if (!newGroup.hidden) newGroup.focus(); });
  const acts = offered(store.activities(), { keep: st.activityId });
  const activity = h('select.input', { onchange: () => { st.activityId = activity.value || null; st.partId = null; drawPart(); } },
    h('option', { value: '', selected: !st.activityId }, 'None'), acts.map((a) => h('option', { value: a.id, selected: a.id === st.activityId }, isTracked(a) ? a.name : `${a.name} (not tracked)`)));
  const partWrap = h('label.field');
  function drawPart() {
    const parts = liveParts(store.activity(st.activityId), st.partId);
    const sel = h('select.input', { onchange: () => { st.partId = sel.value || null; } }, h('option', { value: '', selected: !st.partId }, 'Not given'), parts.map((p) => h('option', { value: p.id, selected: p.id === st.partId }, p.name)));
    clear(partWrap).append('Sub-category', sel);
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
    const next = { cat: { Workshop: 'shop', Personal: 'pers' }[g] || all.find((x) => x.group === g)?.cat || 'admin', ...l, name: n, group: g, ...st };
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
  const type = h('select.input', h('option', { value: '' }, 'Choose a type'), types.map((t) => h('option', { value: t.id }, workTypeLabel(t.id, types))));
  const status = h('select.input', JOB_STATUSES.filter((s) => !['closed', 'unproductive'].includes(s.id)).map((s) => h('option', { value: s.id, selected: s.id === 'design' }, s.label)));
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const { close } = openSheet({
    title: `Make ${l.name} a job`,
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      h('p', { style: { margin: 0 } }, `Its ${plural(n, 'task')} move to the job, in one phase you can split up later. The list goes away.`),
      h('label.field', 'Job name', name),
      h('label.field', 'Client', client, h('span.hint', 'Every job needs one. A shop project can stay a list, with its time counted under an activity (Edit list). ', h('a', { href: '#/clients/new', onclick: () => close() }, 'New client'))),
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
