// Activities: what fills the day besides jobs (Email and Admin, Lunch, App Development, ...). They have
// no client, phases or materials; they're here to be put on the calendar and, for business ones, to
// have their time tracked. Below the list: how Deep Work and Shallow Work compare. Maths in lib/activities.js.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import * as planner from '../data/planner.js';
import * as clock from '../data/clock.js';
import { localDate, weekStart } from '../lib/time.js';
import { isTracked, activityOfBlock, workSplit } from '../lib/activities.js';
import { repeatText } from '../lib/repeat.js';
import { blockSpan, clockLabelAmPm, span } from '../lib/plan.js';
import { hours, parseHours, HOURS_LIKE } from '../lib/format.js';
import { slug } from '../lib/tsheets.js';
import { openSheet } from '../ui/sheet.js';
import { openBlockSheet } from '../ui/plan-editors.js';
import { pie, share } from '../ui/pie.js';

const view = { period: 'quarter' };
const COLOURS = [['admin', 'Grey'], ['design', 'Purple'], ['app', 'Teal'], ['shop', 'Orange'], ['turn', 'Olive'], ['cnc', 'Blue'], ['read', 'Gold'], ['exer', 'Green'], ['pers', 'Rose']];
// Chart colours are their own set, picked to be told apart side by side (also when colour-blind). A
// type keeps its colour whatever the period shows; anything without one is grey.
const SLOTS = { 'email-and-admin': 1, 'designs-estimates-and-planning': 2, 'app-development': 3, 'workshop-improvement': 4, 'workshop-maintenance': 5, 'career-capital': 6, 'job-unbilled': 7 };
const colour = (id) => `var(--v${SLOTS[id] || 0})`;

export function renderActivities(root) {
  const list = store.activities();
  const today = localDate();
  const live = list.filter((a) => !a.retired);

  // The next time each one is on the calendar.
  const next = new Map();
  const d = new Date(); const now = d.getHours() * 60 + d.getMinutes();
  for (const b of store.blocks().filter((x) => !x.jobId && !x.allDay && !x.readOnly && x.date >= today && (x.date > today || blockSpan(x).b > now)).sort((x, y) => x.start.localeCompare(y.start))) {
    const a = b.activityId ? store.activity(b.activityId) : activityOfBlock(list, b);
    if (a && (b.activityId || (b.title || '').trim().toLowerCase() === a.name.toLowerCase()) && !next.has(a.id)) next.set(a.id, b);
  }
  const when = (b) => `${b.date === today ? 'Today' : new Date(`${b.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${clockLabelAmPm(blockSpan(b).a)}`;

  const row = (a) => {
    const b = next.get(a.id);
    return h('div.act-row',
      h(`span.cat-dot.cat-${a.cat || 'admin'}`),
      h('button.act-name', { type: 'button', title: 'Edit', onclick: () => editActivity(a.id) }, a.name, a.parts?.length ? h('span.muted', a.parts.map((p) => p.name).join(', ')) : null),
      h('span.num.muted.act-len', a.minutes ? span(a.minutes) : ''),
      h('span.muted.act-next', b ? [h('a', { href: `#/calendar?d=${b.date}&b=${b.id}` }, when(b)), b.repeatId ? ` · ${repeatText(b.repeat)}` : ''] : 'Not on the calendar'),
      h('div', { style: { display: 'flex', gap: '6px' } },
        isTracked(a) ? h('button.icon-btn', { type: 'button', title: 'Start clock', 'aria-label': `Start the clock on ${a.name}`, onclick: () => clock.start({ overhead: a.id }) }, icon('play', { size: 18 })) : null,
        h('button.btn', { type: 'button', 'aria-label': `New time block for ${a.name}`, onclick: () => plan(a) }, icon('calendar', { size: 18 }), h('span.hide-phone', 'Time block'))));
  };
  const plan = (a) => {
    const s = Math.min(22 * 60, Math.max(planner.dayStartMin(), Math.ceil(now / 15) * 15));
    openBlockSheet({ date: today, a: s, b: s + (a.minutes || 60), activityId: a.id, cat: a.cat });
  };
  const group = (title, intro, rows) => h('section.card.pad', { style: { marginBottom: '20px' } }, h('h2.section-title', title), h('p.muted', { style: { margin: '2px 0 8px' } }, intro),
    rows.length ? rows.map(row) : h('p.muted', 'None yet.'));

  root.append(
    h('div.page-head', h('div.grow', h('p.eyebrow', 'Everything that isn\'t a job'), h('h1', 'Activities')),
      h('button.btn.primary', { type: 'button', onclick: () => editActivity(null) }, icon('plus', { size: 18 }), 'New activity')),
    group('Business', 'All Shallow Work. Time on these is tracked.', live.filter(isTracked)),
    group('Personal', 'On the calendar so your day has room for them. Never tracked.', live.filter((a) => !isTracked(a))),
    charts());

  const old = list.filter((a) => a.retired);
  if (old.length) {
    root.append(h('details.card.pad', { style: { marginBottom: '20px' } }, h('summary', h('strong', `No longer used · ${old.length}`)),
      h('p.muted', 'Time already filed under these still counts in the charts and reports. New time can\'t go to them.'),
      old.map((a) => h('div.act-row', h(`span.cat-dot.cat-${a.cat || 'admin'}`), h('span', a.name), h('span.act-len'), h('span.act-next'),
        h('button.btn', { type: 'button', onclick: () => save(list.map((x) => (x.id === a.id ? { ...x, retired: false } : x)), `${a.name} is back in use`) }, 'Use again')))));
  }

  function charts() {
    const month = Number(today.slice(5, 7));
    const from = { week: weekStart(today), month: `${today.slice(0, 7)}-01`, quarter: `${today.slice(0, 4)}-${String(month - ((month - 1) % 3)).padStart(2, '0')}-01`, year: `${today.slice(0, 4)}-01-01` }[view.period];
    const w = workSplit(store.timeEntries(), { list, jobOf: store.job, from, to: today });
    const seg = h('div.seg', { role: 'tablist', 'aria-label': 'Period' }, [['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']].map(([k, l]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(view.period === k), onclick: () => { view.period = k; const y = window.scrollY; clear(root); renderActivities(root); window.scrollTo(0, y); } }, l)));
    const head = h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap', margin: '28px 0 12px' } },
      h('h2.section-title', { style: { flex: 1, whiteSpace: 'nowrap' } }, 'Deep Work and Shallow Work'), seg);
    if (!w.total) return h('div', head, h('div.card.pad', { style: { marginBottom: '20px' } }, h('p.muted', { style: { margin: 0 } }, `No time tracked this ${view.period} yet.`)));
    return h('div', head, h('div.work-split',
      h('section.card.pad', h('h3.section-title', `${share(w.deep, w.total)} Deep Work`),
        pie([{ name: 'Deep Work', minutes: w.deep, color: 'var(--v1)' }, { name: 'Shallow Work', minutes: w.shallow, color: 'var(--v2)' }].filter((x) => x.minutes), { label: 'Deep Work and Shallow Work' }),
        h('p.muted', { style: { fontSize: '12.5px', margin: '14px 0 0' } }, 'Deep Work is time on jobs. Shallow Work is activities, Preliminaries and Closeout, and jobs typed Career Capital or Shallow Work.')),
      h('section.card.pad', h('h3.section-title', `Types of Shallow Work · ${hours(w.shallow)}\u00a0h`),
        w.types.length ? pie(w.types.map((t) => ({ ...t, color: colour(t.id) })), { label: 'Types of Shallow Work' }) : h('p.muted', 'None in this period.'))));
  }
}

const save = (list, label) => store.saveActivities(list, label);

/** Add an activity, or change one. */
function editActivity(id) {
  const list = store.activities();
  const a = list.find((x) => x.id === id);
  const st = { cat: a?.cat || 'admin', parts: structuredClone(a?.parts || []) };
  const name = h('input.input', { value: a?.name || '', placeholder: 'Name' });
  const len = h('input.input.num', { value: a?.minutes ? span(a.minutes) : '1h', style: { textAlign: 'left', maxWidth: '140px' } });
  const err = h('p.err', { role: 'alert', style: { margin: 0, color: 'var(--bad)' } });
  const toggle = (label, hint, checked, onchange) => {
    const input = h('input', { type: 'checkbox', checked, onchange });
    return { input, el: h('label', { style: { display: 'flex', alignItems: 'center', gap: '12px', minHeight: '52px', justifyContent: 'space-between', borderTop: '1px solid var(--line)' } }, h('span', label, h('span.muted', { style: { display: 'block', fontSize: '12.5px' } }, hint)), h('span.switch', input, h('span'))) };
  };
  const shop = toggle('Shop work', 'Counts toward your overhead share on Time and Reports', a ? !a.notShop : true);
  const tracked = toggle('Track time', 'Off for personal time', a ? isTracked(a) : true, () => { shop.el.hidden = partsBox.hidden = !tracked.input.checked; });
  const swatches = h('div.swatches', { role: 'radiogroup', 'aria-label': 'Color' }, COLOURS.map(([c, word]) => h(`button.cat-${c}`, { type: 'button', role: 'radio', title: word, 'aria-label': word, 'aria-checked': String(c === st.cat), onclick: (e) => {
    st.cat = c;
    for (const x of swatches.children) { x.setAttribute('aria-checked', String(x === e.currentTarget)); clear(x).append(x === e.currentTarget ? icon('check', { size: 18 }) : ''); }
  } }, c === st.cat ? icon('check', { size: 18 }) : null)));

  const partsBox = h('div', { style: { display: 'grid', gap: '6px' } });
  const newPart = h('input.input', { placeholder: 'Add one, like an app\'s name', 'aria-label': 'Add to the breakdown' });
  const addPart = () => {
    const n = newPart.value.trim();
    if (!n) return;
    let pid = slug(n) || 'part'; while (st.parts.some((p) => p.id === pid)) pid += '-2';
    if (!st.parts.some((p) => p.name.toLowerCase() === n.toLowerCase())) st.parts.push({ id: pid, name: n });
    newPart.value = ''; drawParts(); newPart.focus();
  };
  newPart.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addPart(); } });
  function drawParts() {
    clear(partsBox).append(h('div', { style: { fontSize: '13px', fontWeight: 500 } }, 'Breakdown'), h('span.muted', { style: { fontSize: '12.5px' } }, 'Split the time further, such as by app.'),
      ...st.parts.map((p) => h('div', { style: { display: 'flex', gap: '8px' } },
        h('input.input', { value: p.name, 'aria-label': `Name of ${p.name}`, onchange: (e) => { if (e.target.value.trim()) p.name = e.target.value.trim(); else e.target.value = p.name; } }),
        h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${p.name}`, onclick: () => {
          st.parts = st.parts.filter((x) => x !== p); drawParts();
        } }, icon('close', { size: 16 })))),
      h('div', { style: { display: 'flex', gap: '8px' } }, newPart, h('button.btn', { type: 'button', onclick: addPart }, icon('plus', { size: 18 }), 'Add')));
  }
  drawParts();
  shop.el.hidden = partsBox.hidden = !tracked.input.checked;

  const submit = () => {
    const n = name.value.trim();
    const m = parseHours(len.value);
    if (!n) { err.textContent = 'Give it a name'; name.focus(); return; }
    if (list.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) { err.textContent = `There's already an activity called ${n}`; return; }
    if (!m || m < 5 || m > 1440) { err.textContent = `Give a usual length, ${HOURS_LIKE}`; len.focus(); return; }
    addPart();
    const next = { ...a, name: n, cat: st.cat, minutes: m, tracked: tracked.input.checked, notShop: !shop.input.checked, parts: st.parts };
    if (a) save(list.map((x) => (x.id === id ? next : x)), `Saved ${n}`);
    else {
      let nid = slug(n) || 'activity'; while (list.some((x) => x.id === nid)) nid += '-2';
      save([...list, { ...next, id: nid }], `Activity added: ${n}`);
    }
    close();
  };
  const { close } = openSheet({
    title: a ? 'Edit activity' : 'New activity',
    body: h('div', { style: { display: 'grid', gap: '16px' } }, h('label.field', 'Name', name), h('label.field', 'Usual length of a block', len), h('div', h('div', { style: { fontSize: '13px', fontWeight: 500, marginBottom: '6px' } }, 'Color'), swatches), h('div', tracked.el, shop.el), partsBox, err),
    actions: [
      a ? h('button.btn.ghost', { type: 'button', style: { marginRight: 'auto' }, title: 'Past time stays. You can use it again later.', onclick: () => { save(list.map((x) => (x.id === id ? { ...x, retired: true } : x)), `${a.name} is no longer used`); close(); } }, 'Stop using') : null,
      h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
      h('button.btn.primary', { type: 'button', onclick: submit }, a ? 'Save' : 'Add activity')].filter(Boolean),
  });
  if (!a) setTimeout(() => name.focus(), 50);
}
