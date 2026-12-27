// Activities: what fills the day besides jobs (Email and Admin, Lunch, App Development, ...). They have
// no client, phases or materials; they're here to be put on the calendar and, for business ones, to
// have their time tracked. Any of them can have sub-categories, listed under it. The Deep and
// Shallow Work charts are on Reports.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as clock from '../data/clock.js';
import { localDate } from '../lib/time.js';
import { isTracked, activityOfBlock, activityLabel, liveParts, placeBeside, addPart, dropPart, moveTargets } from '../lib/activities.js';
import { repeatText } from '../lib/repeat.js';
import { blockSpan, clockLabelAmPm, span } from '../lib/plan.js';
import { parseHours, HOURS_LIKE, hours, plural } from '../lib/format.js';
import { slug } from '../lib/tsheets.js';
import { openSheet } from '../ui/sheet.js';
import { openMenu, menuFrom } from '../ui/menu.js';
import { draggable } from '../ui/drag.js';
import { openBlockSheet } from '../ui/plan-editors.js';

const COLOURS = [['admin', 'Grey'], ['design', 'Purple'], ['app', 'Teal'], ['shop', 'Orange'], ['turn', 'Olive'], ['cnc', 'Blue'], ['read', 'Gold'], ['exer', 'Green'], ['pers', 'Rose']];

export function renderActivities(root) {
  const list = store.activities();
  const today = localDate();
  const live = list.filter((a) => !a.retired);

  // The next time each one is on the calendar.
  const next = new Map();
  const d = new Date(); const now = d.getHours() * 60 + d.getMinutes();
  for (const b of store.blocks().filter((x) => !x.jobId && !x.allDay && !x.readOnly && x.date >= today && (x.date > today || blockSpan(x).b > now)).sort((x, y) => x.start.localeCompare(y.start))) {
    const a = b.activityId ? store.activity(b.activityId) : activityOfBlock(list, b);
    if (a && (b.activityId || (b.title || '').trim().toLowerCase() === a.name.toLowerCase())) for (const k of [a.id, `${a.id}|${b.partId || ''}`]) if (!next.has(k)) next.set(k, b);
  }
  const when = (b) => `${b.date === today ? 'Today' : new Date(`${b.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${clockLabelAmPm(blockSpan(b).a)}`;

  const nextText = (b, none) => h('span.muted.act-next', b ? [h('a', { href: `#/calendar?d=${b.date}&b=${b.id}` }, when(b)), b.repeatId ? ` · ${repeatText(b.repeat)}` : ''] : none);
  const startClock = (a, p) => clock.start({ overhead: a.id, partId: p?.id || null });
  const plan = (a, p) => {
    const s = Math.min(22 * 60, Math.max(planner.dayStartMin(), Math.ceil(now / 15) * 15));
    openBlockSheet({ date: today, a: s, b: s + (a.minutes || 60), activityId: a.id, partId: p?.id || null, cat: a.cat });
  };
  const replace = (a, label) => save(list.map((x) => (x.id === a.id ? a : x)), label);

  /** One line: an activity, or a sub-category `p` of it. Drag it, or use its menu, to change the order. */
  function line(a, p, siblings) {
    const what = activityLabel(a, p?.id);
    const it = p || a;
    const edit = () => (p ? editPart(a, p) : editActivity(a.id));
    const move = (target, after) => (p ? replace({ ...a, parts: placeBeside(a.parts, p.id, target, after) }, `Moved ${p.name}`) : save(placeBeside(list, a.id, target, after), `Moved ${a.name}`));
    const i = siblings.indexOf(it);
    const menu = (at) => {
      const items = [
        { label: p ? 'Rename' : 'Edit activity', icon: 'edit', onClick: edit },
        p ? null : { label: 'Add sub-category', icon: 'plus', onClick: () => editPart(a, null) },
        { label: 'New time block', icon: 'calendar', onClick: () => plan(a, p) },
        i > 0 ? { label: 'Move up', icon: 'up', onClick: () => move(siblings[i - 1].id, false) } : null,
        i < siblings.length - 1 ? { label: 'Move down', icon: 'down', onClick: () => move(siblings[i + 1].id, true) } : null,
        { label: 'Stop using', icon: 'close', onClick: () => replace(p ? dropPart(a, p.id, true) : { ...a, retired: true }, `${what} is no longer used`) },
        { label: 'Delete', icon: 'trash', danger: true, onClick: () => askDelete(a, p) },
      ];
      return at.from ? menuFrom(at.from, items) : openMenu(at.x, at.y, items);
    };
    const el = h(`div.act-row${p ? '.act-sub' : ''}`, { 'data-id': it.id, oncontextmenu: (e) => { e.preventDefault(); if (e.pointerType !== 'touch') menu({ x: e.clientX, y: e.clientY }); } },
      p ? h('span') : h(`span.cat-dot.cat-${a.cat || 'admin'}`),
      h('div.act-name', { role: 'button', tabindex: '0', title: p ? 'Rename' : 'Edit', onclick: edit, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); } } }, it.name),
      h('span.num.muted.act-len', !p && a.minutes ? span(a.minutes) : ''),
      nextText(next.get(p ? `${a.id}|${p.id}` : a.id), p ? null : 'Not on the calendar'),
      h('div.act-do',
        isTracked(a) ? h('button.icon-btn', { type: 'button', title: 'Start clock', 'aria-label': `Start the clock on ${what}`, onclick: () => startClock(a, p) }, icon('play', { size: 18 })) : null,
        h('button.icon-btn.hide-phone', { type: 'button', title: 'New time block', 'aria-label': `New time block for ${what}`, onclick: () => plan(a, p) }, icon('calendar', { size: 18 })),
        h('button.icon-btn', { type: 'button', title: 'Edit or move', 'aria-label': `Actions for ${what}`, onclick: (e) => menu({ from: e.currentTarget }) }, icon('more', { size: 20 }))));
    draggable(el, {
      data: it.id,
      targets: p ? '.act-sub' : '.act-item',
      canDrop: (t, d, e) => {
        if (t.dataset.id === d || !siblings.some((x) => x.id === t.dataset.id) || (p && t.closest('.act-item').dataset.id !== a.id)) return false;
        t.classList.toggle('drop-after', isLower(t, e));
        return true;
      },
      onDrop: (t, d, e) => move(t.dataset.id, isLower(t, e)),
    });
    return el;
  }
  const item = (a, siblings) => {
    const parts = liveParts(a);
    return h('div.act-item', { 'data-id': a.id }, line(a, null, siblings),
      parts.length ? h('div.act-subs', { role: 'group', 'aria-label': `Sub-categories of ${a.name}` }, parts.map((p) => line(a, p, parts)),
        h('button.linkish', { type: 'button', onclick: () => editPart(a, null) }, '+ Add sub-category')) : null);
  };
  const group = (title, intro, rows) => h('section.card.pad', { style: { marginBottom: '20px' } }, h('h2.section-title', title), h('p.muted', { style: { margin: '2px 0 8px' } }, intro),
    rows.length ? rows.map((a) => item(a, rows)) : h('p.muted', 'None yet.'));

  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', 'Everything that isn\'t a job'), h('h1', 'Activities')),
      h('button.btn.primary', { type: 'button', onclick: () => editActivity(null) }, icon('plus', { size: 18 }), 'New activity')),
    group('Business', ['All Shallow Work. Time on these is tracked. ', h('a', { href: '#/reports/work' }, 'See the charts in Reports')], live.filter(isTracked)),
    group('Personal', 'On the calendar so your day has room for them. Never tracked.', live.filter((a) => !isTracked(a))));

  const old = [...list.filter((a) => a.retired).map((a) => ({ a, p: null, name: a.name, back: { ...a, retired: false } })),
    ...list.filter((a) => !a.retired).flatMap((a) => (a.parts || []).filter((p) => p.retired).map((p) => ({ a, p, name: activityLabel(a, p.id), back: addPart(a, p.name, slug) })))];
  if (old.length) {
    root.append(h('details.card.pad', { style: { marginBottom: '20px' } }, h('summary', h('strong', `No longer used · ${old.length}`)),
      h('p.muted', 'Time already filed under these still counts in the charts and reports. New time can\'t go to them.'),
      old.map(({ a, p, name, back }) => h('div.act-old', h(`span.cat-dot.cat-${a.cat || 'admin'}`), h('span', name),
        h('button.btn', { type: 'button', onclick: () => replace(back, `${name} is back in use`) }, 'Use again'),
        h('button.btn', { type: 'button', 'aria-label': `Delete ${name}`, onclick: () => askDelete(a, p) }, icon('trash', { size: 18 }), 'Delete')))));
  }
}

const save = (list, label) => planner.saveActivities(list, label);
/** Is the pointer over the lower half? Then what's dragged goes after. */
const isLower = (el, e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };

/** Delete an activity, or its sub-category `p`, for good. Says what goes with it, and asks where its time moves to. */
function askDelete(a, p = null) {
  const list = store.activities();
  const what = activityLabel(a, p?.id);
  if (!p && isTracked(a) && !a.retired && !list.some((x) => x.id !== a.id && isTracked(x) && !x.retired)) {
    const { close } = openSheet({ title: `Can't delete ${what}`, body: h('p', { style: { margin: 0 } }, 'It\'s the only activity left that tracks time. Add another one first.'), actions: [h('button.btn.primary', { type: 'button', onclick: () => close() }, 'OK')] });
    return;
  }
  const { entries, minutes, blocks, lists } = planner.filedUnder(a.id, p?.id);
  const targets = moveTargets(list, a.id, p?.id);
  const parts = p ? 0 : (a.parts || []).length;
  // A sub-category's time stays with its activity unless he picks somewhere else.
  const home = p ? targets.findIndex((t) => t.activityId === a.id && !t.partId) : -1;
  const pick = h('select.input', { onchange: () => { err.textContent = ''; } },
    home < 0 ? h('option', { value: '' }, 'Choose…') : null,
    targets.map((t, i) => h('option', { value: String(i), selected: i === home }, t.label)));
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const notes = [
    parts ? `Its ${plural(parts, 'sub-category', 'sub-categories')} will be deleted too.` : null,
    blocks.length ? `${plural(blocks.length, 'calendar block')} for it will be removed, past ones included. Unfinished tasks in them are kept.` : null,
    lists.length ? `${plural(lists.length, 'idea list')} that ${lists.length === 1 ? 'counts' : 'count'} toward it will ${entries.length ? 'follow its time' : 'be kept, without an activity'}.` : null,
  ].filter(Boolean);
  const { close } = openSheet({
    title: `Delete ${what}?`,
    body: h('div', { style: { display: 'grid', gap: '16px' } },
      entries.length ? h('label.field', `Move its ${hours(minutes)} h of tracked time to`, pick) : null,
      notes.map((n) => h('p', { style: { margin: 0 } }, n)),
      !entries.length && !notes.length ? h('p', { style: { margin: 0 } }, 'Nothing is filed under it.') : null,
      entries.length ? h('p.muted', { style: { margin: 0, fontSize: '13px' } }, `Past reports will show that time under the one you choose. ${(p || a).retired ? 'To keep it as it is, leave this under "No longer used".' : 'To keep it as it is, choose Stop using instead.'}`) : null, err),
    actions: [h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: () => {
        const to = pick.value === '' ? null : targets[Number(pick.value)];
        if (entries.length && !to) { err.textContent = 'Choose where its time goes'; pick.focus(); return; }
        close();
        planner.deleteActivity(a.id, p?.id || null, entries.length ? to : null);
      } }, icon('trash', { size: 18 }), 'Delete')],
  });
}

/** Add a sub-category to an activity, or rename one. */
function editPart(a, p) {
  const name = h('input.input', { value: p?.name || '', placeholder: a.id === 'app-development' ? 'Name of an app' : 'Name' });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const submit = () => {
    const n = name.value.trim();
    if (!n) { err.textContent = 'Give it a name'; name.focus(); return; }
    const same = (a.parts || []).find((x) => x.id !== p?.id && x.name.toLowerCase() === n.toLowerCase());
    if (same && (p || !same.retired)) { err.textContent = same.retired ? `${n} is under "No longer used". Choose Use again there.` : `${a.name} already has ${n}`; return; }
    close();
    if (n === p?.name) return;
    const next = p ? { ...a, parts: a.parts.map((x) => (x.id === p.id ? { ...x, name: n } : x)) } : addPart(a, n, slug);
    save(store.activities().map((x) => (x.id === a.id ? next : x)), p ? `Renamed ${p.name} to ${n}` : `Added ${n} to ${a.name}`);
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  const { close } = openSheet({
    title: p ? 'Rename sub-category' : `New sub-category of ${a.name}`,
    body: h('div', { style: { display: 'grid', gap: '16px' } }, h('label.field', 'Name', name), err),
    actions: [
      p ? h('button.btn.ghost', { type: 'button', style: { marginRight: 'auto' }, onclick: () => { close(); askDelete(a, p); } }, icon('trash', { size: 18 }), 'Delete') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'), h('button.btn.primary', { type: 'button', onclick: submit }, p ? 'Save' : 'Add')].filter(Boolean),
  });
  name.focus();
}

/** Add an activity, or change one. */
function editActivity(id) {
  const list = store.activities();
  const a = list.find((x) => x.id === id);
  const st = { cat: a?.cat || 'admin' };
  const name = h('input.input', { value: a?.name || '', placeholder: 'Name' });
  const len = h('input.input.num', { value: a?.minutes ? span(a.minutes) : '1h', style: { textAlign: 'left', maxWidth: '140px' } });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const toggle = (label, hint, checked, onchange) => {
    const input = h('input', { type: 'checkbox', checked, onchange });
    return { input, el: h('label', { style: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px', justifyContent: 'space-between', borderTop: '1px solid var(--line)' } }, h('span', label, h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, hint)), h('span.switch', input, h('span'))) };
  };
  const shop = toggle('Shop work', 'Counts toward your overhead share on Time and Reports', a ? !a.notShop : true);
  const tracked = toggle('Track time', 'Off for personal time', a ? isTracked(a) : true, () => { shop.el.hidden = !tracked.input.checked; });
  const swatches = h('div.swatches', { role: 'radiogroup', 'aria-label': 'Color' }, COLOURS.map(([c, word]) => h(`button.cat-${c}`, { type: 'button', role: 'radio', title: word, 'aria-label': word, 'aria-checked': String(c === st.cat), onclick: (e) => {
    st.cat = c;
    for (const x of swatches.children) { x.setAttribute('aria-checked', String(x === e.currentTarget)); clear(x).append(x === e.currentTarget ? icon('check', { size: 18 }) : ''); }
  } }, c === st.cat ? icon('check', { size: 18 }) : null)));

  shop.el.hidden = !tracked.input.checked;

  const submit = () => {
    const n = name.value.trim();
    const m = parseHours(len.value);
    if (!n) { err.textContent = 'Give it a name'; name.focus(); return; }
    if (list.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) { err.textContent = `There's already an activity called ${n}`; return; }
    if (!m || m < 5 || m > 1440) { err.textContent = `Give a usual length, ${HOURS_LIKE}`; len.focus(); return; }
    const next = { ...a, name: n, cat: st.cat, minutes: m, tracked: tracked.input.checked, notShop: !shop.input.checked };
    if (a) save(list.map((x) => (x.id === id ? next : x)), `Saved ${n}`);
    else {
      let nid = slug(n) || 'activity'; while (list.some((x) => x.id === nid)) nid += '-2';
      save([...list, { ...next, id: nid }], `Activity added: ${n}`);
    }
    close();
  };
  const { close } = openSheet({
    title: a ? 'Edit activity' : 'New activity',
    body: h('div', { style: { display: 'grid', gap: '16px' } }, h('label.field', 'Name', name), h('label.field', 'Usual length of a block', len), h('div', h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '6px' } }, 'Color'), swatches), h('div', tracked.el, shop.el), a ? h('p.muted', { style: { margin: 0, fontSize: '13px' } }, 'To add or change sub-categories, use the “…” beside the activity.') : null, err),
    actions: [
      a ? h('button.btn.ghost', { type: 'button', onclick: () => { close(); askDelete(a); } }, icon('trash', { size: 18 }), 'Delete') : null,
      a ? h('button.btn.ghost', { type: 'button', style: { marginRight: 'auto' }, title: 'Past time stays. You can use it again later.', onclick: () => { save(list.map((x) => (x.id === id ? { ...x, retired: true } : x)), `${a.name} is no longer used`); close(); } }, 'Stop using') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: submit }, a ? 'Save' : 'Add activity')].filter(Boolean),
  });
  if (!a) setTimeout(() => name.focus(), 50);
}
