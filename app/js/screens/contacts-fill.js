// Clients > Fill in missing contact info: clients without a phone, email or address, each beside its
// likely match in a Google Contacts export (lib/contacts.js). Keith ticks the ones that are right.
// Blanks are filled; a detail the hub already has only changes if he picks Google's. The contacts stay
// in this tab's memory and go when it's closed or reloaded: they are never saved or synced.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { plural } from '../lib/format.js';
import * as store from '../data/store.js';
import { OPEN_STATUSES } from '../data/template.js';
import { FIELDS, readContacts, missing, compare, offers, findMatches, searchContacts, tidyPhone } from '../lib/contacts.js';
import { openSheet } from '../ui/sheet.js';
import { toast } from '../ui/toast.js';

const LABEL = { phone: 'Phone', email: 'Email', address: 'Address' };
let file = null; // { name, contacts }
let drafts = new Map(); // client id -> { on, contactId, values: { field: text }, typed: Set(field) }
let found = new Map(); // client id -> { key, matches, pick }

/** Open a Google CSV. False if the text isn't one. */
export function loadContacts(name, text) {
  const contacts = readContacts(text);
  if (!contacts) return false;
  file = { name, contacts }; drafts = new Map(); found = new Map();
  return true;
}
const withGaps = () => store.clients().filter((c) => missing(c).length);
/** Clients to ask about: something is missing, and Keith hasn't left them out (client.contactInfoSkip). */
export function clientsMissingInfo() { return withGaps().filter((c) => !c.contactInfoSkip); }
export function clientsLeftOut() { return withGaps().filter((c) => c.contactInfoSkip); }
/** Stop asking about these clients, or start again. Nothing else about them changes. */
export function leaveOut(clients, skip = true) {
  if (!clients.length) return;
  const who = clients.length === 1 ? nameOf(clients[0]) : plural(clients.length, 'client');
  store.batch(clients.map((c) => ({ type: 'merge', coll: 'clients', id: c.id, data: { contactInfoSkip: skip } })),
    skip ? `Stopped asking for contact info: ${who}` : `Back on the missing contact info list: ${who}`);
}

const nameOf = (c) => (c.name || '').trim() || 'Unnamed client';
const contactName = (c) => (c.name || c.orgs[0] || 'No name') + (c.orgs[0] && c.orgs[0] !== c.name ? ` · ${c.orgs[0]}` : '');
const oneLine = (v) => String(v).replace(/\s*\n\s*/g, ', ');

function matchesFor(c) {
  if (!file) return { matches: [], pick: null };
  const key = [c.name, c.contactName, ...FIELDS.map((f) => c[f])].join('|');
  if (found.get(c.id)?.key !== key) {
    const r = findMatches(c, file.contacts);
    const useful = r.matches.filter((m) => offers(c, m.contact));
    // The person is in Google, with nothing the hub doesn't have.
    const spent = r.pick && !useful.some((m) => m.contact.id === r.pick) ? r.matches[0].contact : null;
    found.set(c.id, { key, matches: spent ? [] : useful, pick: spent ? null : r.pick, spent });
  }
  return found.get(c.id);
}
function draftFor(c) {
  if (!drafts.has(c.id)) drafts.set(c.id, { on: false, contactId: matchesFor(c).pick, values: {}, typed: new Set() });
  return drafts.get(c.id);
}
const contactOf = (d) => file?.contacts.find((x) => x.id === d.contactId) || null;
/** What a field will hold: typed or picked here, else Google's first for a blank, else what the hub has. */
const valueOf = (d, f) => d.values[f.field] ?? (f.state === 'fill' ? f.options[0].value : f.current || '');

/** The changes a card would make now: { patch, errors }. */
function changes(c) {
  const d = draftFor(c); const patch = {}; const errors = {};
  for (const f of compare(c, contactOf(d))) {
    let v = String(valueOf(d, f)).trim();
    if (!v || v === (c[f.field] || '')) continue;
    if (f.field === 'phone') { v = tidyPhone(v); if (v.replace(/\D/g, '').length < 7) errors.phone = 'That phone number looks too short'; }
    if (f.field === 'email' && !/^\S+@\S+\.\S+$/.test(v)) errors.email = 'That email doesn\'t look complete';
    patch[f.field] = v;
  }
  return { patch, errors };
}

export function renderContactsFill(root) {
  const latest = (c) => store.jobsForClient(c.id).map((j) => j.startDate || '').sort().at(-1) || c.since || c.createdAt || '';
  const isOpen = (c) => store.jobsForClient(c.id).some((j) => OPEN_STATUSES.has(j.status));
  const list = clientsMissingInfo().map((c) => ({ c, open: isOpen(c), at: latest(c) }))
    .sort((a, b) => b.open - a.open || b.at.localeCompare(a.at) || nameOf(a.c).localeCompare(nameOf(b.c))).map((x) => x.c);
  const groups = { sure: [], choose: [], none: [] };
  for (const c of list) { const m = matchesFor(c); groups[m.pick ? 'sure' : m.matches.length ? 'choose' : 'none'].push(c); }

  const err = h('p.err.cf-err', { role: 'alert' });
  const open = async (f) => {
    if (!f) return;
    if (loadContacts(f.name, await f.text())) { redraw(); return; }
    err.textContent = 'That isn\'t a Google Contacts file. In Google Contacts choose Export, then Google CSV (not Outlook CSV or vCard).';
  };
  const input = h('input.sr-only', { type: 'file', accept: '.csv,text/csv', id: 'contacts-file', onchange: () => { open(input.files[0]); input.value = ''; } });
  const chooseBtn = (label, primary) => h(`label.btn${primary ? '.primary' : ''}`, { for: 'contacts-file', tabindex: '0', role: 'button', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } }, icon('upload', { size: 18 }), label);

  const go = h('button.btn.primary', { type: 'button', onclick: apply });
  const tally = h('span.muted', { role: 'status' });
  const cards = new Map();

  const ticked = () => list.filter((c) => draftFor(c).on);
  function count() {
    const n = ticked().length;
    go.textContent = n ? `Fill in ${plural(n, 'client')}` : 'Fill in';
    go.disabled = !n;
    tally.textContent = n ? `${n} of ${list.length} ticked` : 'Tick the clients that are right';
  }
  function redraw() { clear(root); renderContactsFill(root); }
  function redrawCard(c, focus) {
    const old = cards.get(c.id); const now = card(c);
    old.replaceWith(now); cards.set(c.id, now); count();
    if (focus) now.querySelector(focus)?.focus();
  }
  function apply() {
    const picked = ticked().map((c) => ({ c, ...changes(c) }));
    const bad = picked.find((p) => Object.keys(p.errors).length);
    if (bad) {
      picked.forEach((p) => { draftFor(p.c).errors = p.errors; redrawCard(p.c); });
      cards.get(bad.c.id).querySelector('[aria-invalid]')?.focus();
      return;
    }
    const real = picked.filter((p) => Object.keys(p.patch).length);
    if (!real.length) { toast('Nothing to fill in on the ticked clients'); return; }
    for (const p of picked) drafts.delete(p.c.id);
    store.batch(real.map((p) => ({ type: 'merge', coll: 'clients', id: p.c.id, data: p.patch })),
      `Contact info filled in for ${real.length === 1 ? nameOf(real[0].c) : plural(real.length, 'client')}`);
  }

  function pickContact(c, id) {
    const d = draftFor(c);
    d.contactId = id; d.errors = null; d.on = !!id;
    // Details typed by hand stay where the new contact has none.
    const contact = contactOf(d);
    for (const f of FIELDS) if (!d.typed.has(f) || contact?.[f].length) { delete d.values[f]; d.typed.delete(f); }
    redrawCard(c, '.cf-change, input[type=radio]:checked');
  }

  function card(c) {
    const d = draftFor(c); const m = matchesFor(c); const contact = contactOf(d);
    const jobs = store.jobsForClient(c.id).length;
    const fields = compare(c, contact);
    const has = fields.filter((f) => f.state === 'ok');
    const tick = h('input', { type: 'checkbox', checked: d.on, 'aria-label': `Fill in ${nameOf(c)}`, onchange: (e) => { d.on = e.target.checked; el.classList.toggle('on', d.on); count(); } });
    const el = h(`article.card.cf-card${d.on ? '.on' : ''}`, { 'aria-label': nameOf(c) },
      h('div.cf-head', h('label.tick', tick),
        h('div.cf-who', h('a.cf-name', { href: `#/clients/${c.id}` }, nameOf(c)),
          h('span.muted', [c.contactName && c.contactName !== c.name ? c.contactName : null, jobs ? plural(jobs, 'job') : 'No jobs', ...has.map((f) => oneLine(f.current))].filter(Boolean).join(' · '))),
        h('span.chip.st-warn', icon('warn'), `No ${missing(c).join(', ').replace(/, (\w+)$/, ' or $1')}`),
        h('button.linkish.cf-skip', { type: 'button', 'aria-label': `Don't ask about ${nameOf(c)}`, onclick: () => { d.on = false; leaveOut([c]); } }, 'Don\'t ask')),
      file ? matchLine(c, d, m, contact) : null,
      h('div.cf-fields', fields.map((f) => (f.state === 'differs' ? differs(c, d, f) : f.state === 'ok' ? null : fill(c, d, f)))));
    return el;
  }

  function matchLine(c, d, m, contact) {
    const search = (label) => h('button.linkish.cf-change', { type: 'button', 'aria-label': `${label}: ${nameOf(c)}`, onclick: () => chooseSheet(c) }, label);
    // Several could be this client: all of them, side by side.
    if (!m.pick && m.matches.length && (!contact || m.matches.some((x) => x.contact === contact))) {
      return h('fieldset.cf-pick', h('legend', 'Which one is it?'),
        m.matches.map((x) => contactRow(x, { type: 'radio', name: `who-${c.id}`, checked: x.contact === contact, onchange: () => pickContact(c, x.contact.id) })),
        search('Someone else'));
    }
    if (contact) {
      const why = m.matches.find((x) => x.contact === contact);
      return h('p.cf-match', h('span', 'Google: ', h('strong', contactName(contact))),
        h(`span.chip.${!why || why.score === 3 ? 'st-good' : 'status-chip'}`, icon(!why || why.score === 3 ? 'check' : 'search'), why ? why.why : 'You chose this'), search('Not them?'));
    }
    return h('p.cf-match', h('span.muted', m.spent ? `${contactName(m.spent)} in Google has nothing to add.` : m.pick ? 'No contact chosen.' : 'No match in Google Contacts.'), search('Search contacts'));
  }

  function contactRow(x, attrs) {
    const { contact } = x;
    const facts = FIELDS.flatMap((f) => contact[f].map((v) => oneLine(v.value)));
    return h('label.cf-row', h('input', attrs), h('span', h('strong', contactName(contact)), x.why ? h('span.muted', ` · ${x.why}`) : null, h('span.cf-facts', facts.join(' · '))));
  }

  // The hub's is blank: Google's is filled in ready, and can be changed or typed.
  function fill(c, d, f) {
    const id = `cf-${c.id}-${f.field}`;
    const val = valueOf(d, f); const bad = d.errors?.[f.field];
    const type = { phone: { type: 'tel', inputmode: 'tel' }, email: { type: 'email', inputmode: 'email' } }[f.field];
    const wrong = bad ? h('span.err', { role: 'alert' }, bad) : null;
    const box = h(type ? 'input.input' : 'textarea.input', { id, ...(type || { rows: 2 }), value: val, placeholder: f.state === 'none' && file && d.contactId ? 'Not in Google' : null, 'aria-invalid': bad ? 'true' : null, autocomplete: 'off', oninput: () => {
      d.values[f.field] = box.value; d.typed.add(f.field);
      if (d.errors) delete d.errors[f.field];
      box.removeAttribute('aria-invalid'); wrong?.remove();
      if (box.value.trim() && !d.on) { d.on = true; const el = cards.get(c.id); el.classList.add('on'); el.querySelector('.tick input').checked = true; count(); }
      chips.forEach((b, i) => b.setAttribute('aria-pressed', String(f.options[i].value === box.value)));
    } });
    const chips = (f.options?.length > 1 ? f.options : []).map((o) => h('button.filter', { type: 'button', 'aria-pressed': String(o.value === val), onclick: () => {
      box.value = o.value; box.dispatchEvent(new Event('input'));
      d.typed.delete(f.field);
    } }, o.label ? `${o.label}: ` : '', oneLine(o.value)));
    return h('div.cf-field', h('label.field', { for: id }, LABEL[f.field], box), wrong, chips.length ? h('div.chips', chips) : null);
  }

  // Both have one and they differ: the hub's stays unless he picks Google's.
  function differs(c, d, f) {
    const val = valueOf(d, f);
    const opt = (where, v) => h('label.cf-row', h('input', { type: 'radio', name: `cf-${c.id}-${f.field}`, checked: val === v, onchange: () => { d.values[f.field] = v; if (v !== f.current && !d.on) { d.on = true; redrawCard(c, `input[name="cf-${c.id}-${f.field}"]:checked`); } } }),
      h('span', h('span.muted', `${where} `), h('span', oneLine(v))));
    return h('fieldset.cf-pick.cf-field', h('legend', `${LABEL[f.field]} is different`),
      opt('Keep the hub\'s:', f.current), f.options.map((o) => opt(`Use Google's${o.label ? ` (${o.label})` : ''}:`, o.value)));
  }

  function chooseSheet(c) {
    const results = h('div');
    const { matches } = matchesFor(c);
    const pick = (id) => { close(); pickContact(c, id); };
    const row = (x) => { const r = contactRow(x, { type: 'radio', name: 'cf-search', onclick: () => pick(x.contact.id) }); return r; };
    const draw = () => {
      const q = box.value.trim();
      const hits = q ? searchContacts(file.contacts, q).map((contact) => ({ contact })) : matches;
      clear(results).append(...(hits.length ? hits.map(row) : [h('p.muted', { style: { margin: 0 } }, q ? 'Nobody in the file matches that.' : 'Type a name, company, phone or email.')]));
    };
    const box = h('input', { type: 'search', placeholder: `Search ${file.contacts.length} contacts`, 'aria-label': 'Search contacts', oninput: draw });
    const { close } = openSheet({ title: `Who is ${nameOf(c)}?`,
      body: h('div', { style: { display: 'grid', gap: '12px' } }, h('label.search.cf-search', icon('search', { size: 18 }), box), results),
      actions: [h('button.btn', { type: 'button', onclick: () => pick(null) }, 'None of them'), h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel')] });
    draw(); box.focus();
  }

  const group = (title, note, cs, extra) => (cs.length ? h('section.cf-group', h('div.cf-group-head', h('h2.section-title', `${title} (${cs.length})`), extra), note ? h('p.muted', note) : null,
    cs.map((c) => { const el = card(c); cards.set(c.id, el); return el; })) : null);
  const same = groups.sure.filter((c) => matchesFor(c).matches[0].score === 3);

  root.append(
    h('nav.crumbs', h('a', { href: '#/clients' }, 'Clients'), icon('chevronRight'), h('span', 'Fill in missing contact info')),
    h('div.page-head', h('div.grow', h('h1', 'Fill in missing contact info'))), input);
  const left = clientsLeftOut().sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const leftOut = left.length ? h('section.cf-group', h('div.cf-group-head', h('h2.section-title', `Not asking about (${left.length})`),
    h('button.btn', { type: 'button', onclick: () => leaveOut(left, false) }, 'Put them all back')),
  h('p.muted', 'These still have something missing, but the hub has stopped asking.'),
  h('div.card.cf-left', left.map((c) => h('div.cf-left-row', h('a.cf-name', { href: `#/clients/${c.id}` }, nameOf(c)), h('span.muted', `No ${missing(c).join(', ').replace(/, (\w+)$/, ' or $1')}`),
    h('button.linkish', { type: 'button', 'aria-label': `Put back ${nameOf(c)}`, onclick: () => leaveOut([c], false) }, 'Put back'))))) : null;
  if (!list.length) {
    root.append(h('div.card.empty', h('h2', left.length ? 'Nothing left to fill in' : 'Nothing missing'), h('p', left.length ? 'To fill in one of the clients below, put it back on the list first.' : 'Every client has a phone, an email and an address.'), h('a.btn.primary', { href: '#/clients' }, 'Back to clients')));
    if (leftOut) root.append(leftOut);
    return;
  }

  const box = file
    ? h('div.card.pad.cf-file', h('div', h('strong', file.name), h('p.muted', `${plural(file.contacts.length, 'contact')} with details. They stay on this screen and are gone when you close or reload the hub.`)), chooseBtn('Use another file'))
    : h('div.card.pad', h('p', { style: { marginTop: 0 } }, `${plural(list.length, 'client is', 'clients are')} missing a phone, email or address. Bring in your Google Contacts to find them:`),
        h('ol.cf-steps',
          h('li', 'Open ', h('a', { href: 'https://contacts.google.com', target: '_blank', rel: 'noopener' }, 'Google Contacts'), ' on your laptop.'),
          h('li', 'Tick any one contact. Then open Selection Actions (the small arrow at the top of the list) and choose All.'),
          h('li', 'Click More actions (the three dots, top right), then Export.'),
          h('li', 'Choose Google CSV and click Export. The file goes to your Downloads folder.'),
          h('li', 'Open that file here.')),
        chooseBtn('Choose the Google CSV', true),
        h('p.muted', { style: { marginBottom: 0 } }, 'Only the details you approve are saved, and only on clients. Your other contacts are never kept in the hub.'));
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  box.addEventListener('drop', (e) => { if (e.dataTransfer?.files.length) { e.preventDefault(); open(e.dataTransfer.files[0]); } });
  box.append(err);

  root.append(box, ...[
    group('Likely matches', 'Tick the ones that are right. You can change any detail first.', groups.sure,
      same.length > 1 ? h('button.btn', { type: 'button', onclick: () => { same.forEach((c) => { const d = draftFor(c); if (d.contactId === matchesFor(c).pick) d.on = true; redrawCard(c); }); } }, icon('check', { size: 18 }), `Tick the ${same.length} surest matches`) : null),
    group('More than one could be right', 'Pick the right person, or search for someone else.', groups.choose),
    group(file ? 'Nothing found in Google' : 'Or type them in', file ? 'Search your contacts under another name, or type the details in.' : null, groups.none),
    leftOut,
    h('div.cf-bar', tally, go),
  ].filter(Boolean));
  count();
}
