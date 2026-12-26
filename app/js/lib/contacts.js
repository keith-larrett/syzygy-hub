// Google Contacts export (Google CSV) -> contact details for clients that have gaps.
// Pure, no DOM, tested in tests/contacts.test.js. Contacts are only ever held in memory: nothing here,
// or in the screen that uses it, saves a contact. Only details Keith approves go onto a client.
import { parseCsv } from './tsheets.js';

export const FIELDS = ['phone', 'email', 'address'];
const blank = (v) => !String(v ?? '').trim();
/** The contact details a client doesn't have: any of 'phone', 'email', 'address'. */
export function missing(client) { return FIELDS.filter((f) => blank(client[f])); }

// ---------- Reading the file ----------

/** Google puts several values with the same label in one cell, split by " ::: ". */
const split = (v) => String(v || '').split(':::').map((x) => x.trim()).filter(Boolean);
const join = (...parts) => parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');

/**
 * The people in a Google CSV who have a phone, email or address, or null if it isn't one.
 * Reads today's column names ("First Name", "E-mail 1 - Label") and the older ones ("Given Name",
 * "E-mail 1 - Type"). Each: { id, name, names, orgs, phone: [{ value, label }], email, address }.
 */
export function readContacts(text) {
  const rows = parseCsv(text);
  const head = (rows[0] || []).map((x) => x.trim());
  const named = head.includes('First Name') || head.includes('Given Name') || head.includes('Name');
  if (!named || !head.some((x) => /^(E-?mail|Phone|Address) \d+ - (Value|Formatted|Street)$/.test(x))) return null;
  const numbers = (kind) => [...new Set(head.map((x) => x.match(new RegExp(`^${kind} (\\d+) - `))?.[1]).filter(Boolean))];
  const nums = { email: numbers('E-?mail'), phone: numbers('Phone'), address: numbers('Address') };
  const mail = head.some((x) => x.startsWith('Email ')) ? 'Email' : 'E-mail';

  const people = rows.slice(1).map((cells, i) => {
    const r = Object.fromEntries(head.map((k, n) => [k, (cells[n] || '').trim()]));
    const label = (kind, n) => (r[`${kind} ${n} - Label`] || r[`${kind} ${n} - Type`] || '').replace(/^\*\s*/, '');
    const list = (kind, ns, tidy, same) => {
      const out = [];
      for (const n of ns) for (const v of split(r[`${kind} ${n} - Value`])) {
        const value = tidy(v);
        if (value && !out.some((o) => same(o.value, value))) out.push({ value, label: label(kind, n) });
      }
      return out;
    };
    const address = [];
    for (const n of nums.address) for (const value of addresses(r, n)) {
      if (!address.some((o) => sameAddress(o.value, value))) address.push({ value, label: label('Address', n) });
    }
    const first = r['First Name'] || r['Given Name']; const last = r['Last Name'] || r['Family Name'];
    const middle = r['Middle Name'] || r['Additional Name'];
    const orgs = split(r['Organization Name'] || r['Organization 1 - Name']);
    const full = join(first, middle, last) || r.Name || '';
    const names = [...new Set([full, join(first, last), r.Nickname && join(r.Nickname, last), r['File As'], r.Nickname].filter(Boolean))];
    return { id: `c${i}`, name: full || r['File As'] || r.Nickname || orgs[0] || '', names, orgs,
      phone: list('Phone', nums.phone, tidyPhone, samePhone), email: list(mail, nums.email, (v) => v, sameEmail), address };
  }).filter((c) => FIELDS.some((f) => c[f].length));
  return mergeTwins(people);
}

/** The addresses in one numbered set of columns, laid out like the hub's: street, then "City, ST 32137". */
function addresses(r, n) {
  const at = (k) => r[`Address ${n} - ${k}`] || '';
  if (at('Street') && at('City') && !`${at('Street')}${at('City')}`.includes(':::')) {
    const line = join(at('City') + (at('Region') ? ',' : ''), at('Region'), at('Postal Code'));
    return [[at('Street'), at('Extended Address'), at('PO Box'), line, /^(us|usa|united states.*)?$/i.test(at('Country')) ? '' : at('Country')].map((x) => x.trim()).filter(Boolean).join('\n')];
  }
  return split(at('Formatted') || at('Street')).map((a) => a.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
    .filter((x, i, all) => !(i && i === all.length - 1 && /^(us|usa|united states( of america)?)$/i.test(x))).join('\n'));
}

/** The same person twice in Google (same name, and a phone or email in common) becomes one. */
function mergeTwins(people) {
  const byName = new Map();
  const out = [];
  const same = { phone: samePhone, email: sameEmail, address: sameAddress };
  for (const p of people) {
    const key = words(p.name).join(' ');
    const twin = key && (byName.get(key) || []).find((o) => ['phone', 'email'].some((f) => p[f].some((a) => o[f].some((b) => same[f](a.value, b.value)))));
    if (!twin) { out.push(p); if (key) byName.set(key, [...(byName.get(key) || []), p]); continue; }
    for (const f of FIELDS) for (const v of p[f]) if (!twin[f].some((b) => same[f](v.value, b.value))) twin[f].push(v);
    twin.names = [...new Set([...twin.names, ...p.names])];
    twin.orgs = [...new Set([...twin.orgs, ...p.orgs])];
  }
  return out;
}

// ---------- Comparing details ----------

const digits = (v) => String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10})/, '');
/** "+1 386-555-0142" -> "(386) 555-0142". Extensions and numbers from abroad stay as typed. */
export function tidyPhone(v) {
  const s = String(v || '').trim(); const d = digits(s);
  return d.length === 10 && !/[a-z,;#]/i.test(s) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : s;
}
export function samePhone(a, b) { const x = digits(a).slice(0, 10); return x.length >= 7 && x === digits(b).slice(0, 10); }
export function sameEmail(a, b) { return !blank(a) && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase(); }

const SHORT = { street: 'st', drive: 'dr', road: 'rd', avenue: 'ave', av: 'ave', boulevard: 'blvd', lane: 'ln', court: 'ct', circle: 'cir', place: 'pl', parkway: 'pkwy', trail: 'trl', terrace: 'ter', highway: 'hwy', cove: 'cv', way: 'wy', north: 'n', south: 's', east: 'e', west: 'w', suite: 'ste', apartment: 'apt', florida: 'fl' };
const addressWords = (a) => String(a || '').toLowerCase().replace(/\b(united states( of america)?|usa)\b/g, ' ').replace(/(\d{5})-\d{4}\b/g, '$1').replace(/[.'’]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map((w) => SHORT[w] || w);
/** Same place, however it's written: "71 Whispering Pine Dr." and "71 Whispering Pine Drive". */
export function sameAddress(a, b) { const x = addressWords(a).join(' '); return !!x && x === addressWords(b).join(' '); }

const SAME = { phone: samePhone, email: sameEmail, address: sameAddress };

/**
 * What a contact has to offer a client, field by field:
 *   { field, state: 'fill', options }              the client's is blank and Google has some
 *   { field, state: 'differs', current, options }  both have one, and Google's doesn't include the client's
 *   { field, state: 'none' }                       the client's is blank and so is Google's
 *   { field, state: 'ok', current }                nothing to do
 */
export function compare(client, contact) {
  return FIELDS.map((field) => {
    const options = contact?.[field] || [];
    if (blank(client[field])) return options.length ? { field, state: 'fill', options } : { field, state: 'none' };
    const current = client[field];
    if (!options.length || options.some((o) => SAME[field](o.value, current))) return { field, state: 'ok', current };
    return { field, state: 'differs', current, options };
  });
}
/** Does this contact have anything for a blank, or anything that differs? */
export function offers(client, contact) { return compare(client, contact).some((f) => f.state === 'fill' || f.state === 'differs'); }

// ---------- Matching people ----------

const NOISE = new Set(['mr', 'mrs', 'ms', 'dr', 'jr', 'sr', 'ii', 'iii', 'the', 'inc', 'incorporated', 'llc', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited']);
const NICK = [['robert', 'bob', 'rob', 'bobby'], ['william', 'bill', 'will', 'billy'], ['james', 'jim', 'jimmy'], ['john', 'jack', 'johnny'], ['joseph', 'joe', 'joey'], ['michael', 'mike'], ['richard', 'rick', 'dick', 'rich'], ['thomas', 'tom', 'tommy'], ['charles', 'chuck', 'charlie'], ['christopher', 'chris'], ['matthew', 'matt'], ['andrew', 'andy', 'drew'], ['daniel', 'dan', 'danny'], ['david', 'dave'], ['donald', 'don'], ['edward', 'ed', 'eddie', 'ted'], ['gregory', 'greg'], ['jeffrey', 'jeff', 'geoff'], ['kenneth', 'ken'], ['lawrence', 'larry'], ['nicholas', 'nick'], ['patrick', 'pat'], ['ronald', 'ron'], ['samuel', 'sam'], ['stephen', 'steven', 'steve'], ['timothy', 'tim'], ['walter', 'walt'], ['zachary', 'zach', 'zack'], ['katherine', 'catherine', 'kathy', 'cathy', 'kate', 'katie'], ['elizabeth', 'liz', 'beth', 'betsy'], ['deborah', 'debra', 'deb', 'debbie'], ['jennifer', 'jen', 'jenny'], ['margaret', 'maggie', 'peggy'], ['nicole', 'nikki', 'nicki'], ['patricia', 'pat', 'patty', 'trish'], ['susan', 'sue', 'suzanne'], ['victoria', 'vicki', 'vicky', 'tori'], ['anthony', 'tony'], ['benjamin', 'ben'], ['alexandra', 'alexander', 'alex', 'lexi'], ['randolph', 'randall', 'randy'], ['frederick', 'fred'], ['raymond', 'ray'], ['philip', 'phillip', 'phil'], ['cassandra', 'cass', 'cas'], ['lindsay', 'lindsey'], ['anne', 'ann', 'anna', 'annie']];

const words = (name) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  // "U.S. Blinds" is "us blinds", and "O'Connor" is one word.
  .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1').replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter((w) => w && !NOISE.has(w));

/** "John and Jane Ann Gass" -> John Gass, Jane Ann Gass; "Gass, Jane" -> Jane Gass. */
function variants(name) {
  const s = String(name || '').trim();
  const comma = s.match(/^([^,]+),\s*([^,]+)$/);
  const all = [words(s)];
  if (comma) all.push(words(`${comma[2]} ${comma[1]}`));
  const parts = s.split(/\s+(?:and|&|\+)\s+|\s*\/\s*/i);
  if (parts.length > 1) {
    const last = words(parts.at(-1)).at(-1);
    for (const p of parts) { const w = words(p); if (w.length) all.push(w.length > 1 || w[0] === last ? w : [...w, last]); }
    // Every one of them has the last name: "John and Jane Ann Gass".
    const w = words(parts[0]); if (last && w.at(-1) !== last) all.push([...w, last]);
  }
  return all.filter((w) => w.length);
}

/** One letter wrong, missing, extra or swapped, in a word long enough for that to be a slip. */
function slip(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (a[i] === b[i] && i < a.length) i++;
  let x = a.length - 1; let y = b.length - 1;
  while (x >= i && y >= i && a[x] === b[y]) { x--; y--; }
  const da = x - i + 1; const db = y - i + 1;
  return (da <= 1 && db <= 1) || (da === 2 && db === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
}
const nick = (a, b) => NICK.some((g) => g.includes(a) && g.includes(b));

/** How alike two names are: 3 the same, 2 likely, 1 possible, 0 no. */
function nameScore(a, b) {
  if (a.join('') === b.join('')) return 3;
  const [f, l, g, m] = [a[0], a.at(-1), b[0], b.at(-1)];
  if (a.length > 1 && b.length > 1) {
    if (f === g && l === m) return a.length === 2 || b.length === 2 ? 3 : 2; // a middle name on one side only
    if (l === m && (nick(f, g) || slip(f, g))) return 2;
    if (f === g && slip(l, m)) return 2;
    if (l === m && (f.length === 1 || g.length === 1) && f[0] === g[0]) return 1;
  }
  // "Adona" and "Adona Cabinets"; "Vandenbord" and "Nikki Vandenbord".
  const [s, t] = a.length < b.length ? [a, b] : [b, a];
  if (s.length < t.length && s.join('').length > 3) {
    if (s.every((w, i) => t[i] === w)) return s.length > 1 ? 2 : 1;
    if (s.length === 1 && s[0] === t.at(-1)) return 1;
  }
  return 0;
}
const best = (as, bs) => Math.max(0, ...as.flatMap((a) => bs.map((b) => nameScore(a, b))));

/** How sure we are that a contact is this client, and why: { score 0–3, why }. */
export function matchScore(client, contact) {
  const mine = variants(client.name); const person = variants(client.contactName);
  const names = contact.names.flatMap(variants); const orgs = contact.orgs.map(words).filter((w) => w.length);
  const name = Math.max(best(mine, names), best(person, names));
  const org = best(mine, orgs);
  const phone = contact.phone.some((p) => samePhone(p.value, client.phone));
  const email = contact.email.some((e) => sameEmail(e.value, client.email));
  if (phone || email) return { score: Math.max(name, org) ? 3 : 2, why: phone ? 'Same phone number' : 'Same email' };
  if (name >= org && name) return { score: name, why: ['', 'Part of the name matches', 'Similar name', 'Same name'][name] };
  if (org) return { score: org, why: ['', 'Part of the company name matches', 'Similar company name', 'Same company'][org] };
  return { score: 0, why: '' };
}

/**
 * Likely contacts for a client, best first: { contact, score, why }. `pick` is the one to show chosen:
 * the best, unless another is just as good, or it only might be.
 */
export function findMatches(client, contacts, { max = 5 } = {}) {
  const found = contacts.map((contact) => ({ contact, ...matchScore(client, contact) })).filter((m) => m.score)
    .sort((a, b) => b.score - a.score || a.contact.name.localeCompare(b.contact.name));
  const pick = found.length && found[0].score > 1 && found[0].score !== found[1]?.score ? found[0].contact.id : null;
  return { matches: found.slice(0, max), pick };
}

/** Contacts with every typed word in their name, company, phone, email or address. */
export function searchContacts(contacts, q, max = 8) {
  const want = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (!want.length) return [];
  return contacts.filter((c) => {
    const hay = [c.name, ...c.names, ...c.orgs, ...FIELDS.flatMap((f) => c[f].map((v) => v.value))].join(' ').toLowerCase();
    const nums = c.phone.map((p) => digits(p.value)).join(' ');
    return want.every((w) => hay.includes(w) || (/^\d{3,}$/.test(w) && nums.includes(w)));
  }).slice(0, max);
}
