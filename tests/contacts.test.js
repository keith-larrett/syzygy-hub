import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readContacts, missing, compare, offers, findMatches, searchContacts, tidyPhone, samePhone, sameAddress } from '../app/js/lib/contacts.js';

const HEAD = 'First Name,Middle Name,Last Name,Nickname,File As,Organization Name,Notes,Labels,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value,Address 1 - Label,Address 1 - Formatted,Address 1 - Street,Address 1 - City,Address 1 - PO Box,Address 1 - Region,Address 1 - Postal Code,Address 1 - Country,Address 1 - Extended Address';
const row = (o) => ['first', 'middle', 'last', 'nick', 'as', 'org', 'notes', 'labels', 'el', 'email', 'pl', 'phone', 'pl2', 'phone2', 'al', 'formatted', 'street', 'city', 'po', 'region', 'zip', 'country', 'ext'].map((k) => `"${(o[k] || '').replace(/"/g, '""')}"`).join(',');
const read = (...rows) => readContacts([HEAD, ...rows.map(row)].join('\r\n'));
const who = (r) => r.matches.map((m) => m.contact.name);

test('reads a Google CSV, and leaves out people with no details', () => {
  const [a, ...rest] = read(
    { first: 'Marcus', last: 'Feld', el: '* Home', email: 'marcus@example.com ::: feld@example.com', pl: 'Mobile', phone: '+1 386-555-0199', street: '9 Cedar Ln', city: 'Palm Coast', region: 'FL', zip: '32137', country: 'US', formatted: '9 Cedar Ln\nPalm Coast, FL 32137\nUS' },
    { first: 'No', last: 'Details' });
  assert.equal(rest.length, 0);
  assert.equal(a.name, 'Marcus Feld');
  assert.deepEqual(a.phone, [{ value: '(386) 555-0199', label: 'Mobile' }]);
  assert.deepEqual(a.email, [{ value: 'marcus@example.com', label: 'Home' }, { value: 'feld@example.com', label: 'Home' }]);
  assert.equal(a.address[0].value, '9 Cedar Ln\nPalm Coast, FL 32137');
});

test('reads an address that only has the formatted text, without its country', () => {
  const [a] = read({ first: 'A', last: 'B', formatted: '1 Main St\nBunnell, FL 32110\nUnited States' });
  assert.equal(a.address[0].value, '1 Main St\nBunnell, FL 32110');
});

test('reads the older Google column names', () => {
  const [a] = readContacts('Name,Given Name,Family Name,E-mail 1 - Type,E-mail 1 - Value,Organization 1 - Name\nAnn Lee,Ann,Lee,* Work,ann@example.com,Lee Homes\n');
  assert.equal(a.name, 'Ann Lee');
  assert.deepEqual(a.orgs, ['Lee Homes']);
  assert.deepEqual(a.email, [{ value: 'ann@example.com', label: 'Work' }]);
});

test('other CSVs are not contacts', () => {
  assert.equal(readContacts('jobcode_1,local_date\nx,2026-01-01'), null);
  assert.equal(readContacts('First Name,Last Name,E-mail Address,Home Street\nA,B,c,d'), null); // Outlook CSV
  assert.equal(readContacts(''), null);
});

test('the same person twice becomes one, two people with one name stay two', () => {
  const people = read({ first: 'Jo', last: 'Hart', phone: '3865550101' }, { first: 'Jo', last: 'Hart', phone: '(386) 555-0101', email: 'jo@example.com' }, { first: 'Jo', last: 'Hart', phone: '9045550000' });
  assert.equal(people.length, 2);
  assert.equal(people[0].email[0].value, 'jo@example.com');
  const m = findMatches({ name: 'Jo Hart' }, people);
  assert.equal(m.matches.length, 2);
  assert.equal(m.pick, null);
});

test('details compare however they are written', () => {
  assert.equal(tidyPhone('1 386 555 0142'), '(386) 555-0142');
  assert.equal(tidyPhone('386-555-0142 ext 7'), '386-555-0142 ext 7');
  assert.equal(tidyPhone('+44 20 7946 0000'), '+44 20 7946 0000');
  assert.ok(samePhone('386-555-0142 ext 7', '+1 (386) 555-0142'));
  assert.ok(!samePhone('', ''));
  assert.ok(sameAddress('71 Whispering Pine Drive\nPalm Coast, FL 32164', '71 Whispering Pine Dr., Palm Coast, Florida 32164-1234, USA'));
  assert.ok(!sameAddress('71 Pine Dr', '17 Pine Dr'));
});

test('only blanks are filled, and a different detail is shown as one', () => {
  const [g] = read({ first: 'A', last: 'B', phone: '3865550100', phone2: '3865550101', email: 'a@example.com' });
  const client = { name: 'A B', phone: '386-555-0101', email: ' ', address: '' };
  assert.deepEqual(missing(client), ['email', 'address']);
  assert.deepEqual(compare(client, g).map((f) => f.state), ['ok', 'fill', 'none']);
  assert.equal(compare({ ...client, phone: '904-555-0000' }, g)[0].state, 'differs');
  assert.ok(offers(client, g));
  assert.ok(!offers({ name: 'A B', phone: '386-555-0101', email: 'A@example.com' }, g));
});

test('finds clients by name, nickname, slip of the pen, company and couple', () => {
  const people = read(
    { first: 'Bob', last: 'Shaw', phone: '3865550001' },
    { first: 'Andrew', last: 'Miller', phone: '3865550002' },
    { first: 'Dana', last: 'Cole', org: 'Avrora, Inc.', phone: '3865550003' },
    { first: 'Jane Ann', last: 'Gass', phone: '3865550004' },
    { first: 'Loren', middle: 'P', last: 'Goodwin', phone: '3865550005' },
    { first: 'Kevin', last: 'OConnor', phone: '3865550006' },
    { first: 'Pat', last: 'Shaw', phone: '3865550007' });
  const top = (name, extra) => { const r = findMatches({ name, ...extra }, people); return r.pick && [r.matches[0].contact.name, r.matches[0].score]; };
  assert.deepEqual(top('Robert Shaw'), ['Bob Shaw', 2]);
  assert.deepEqual(top('Andrew Milller'), ['Andrew Miller', 2]);
  assert.deepEqual(top('Avrora Inc.'), ['Dana Cole', 3]);
  assert.deepEqual(top('John and Jane Ann Gass'), ['Jane Ann Gass', 3]);
  assert.deepEqual(top('Loren Goodwin'), ['Loren P Goodwin', 3]);
  assert.deepEqual(top("Kevin O'Connor"), ['Kevin OConnor', 3]);
  assert.deepEqual(top('Smith Homes LLC', { contactName: 'Pat Shaw' }), ['Pat Shaw', 3]);
  assert.equal(top('Mary Shaw'), null);
  assert.deepEqual(findMatches({ name: 'Mary Shaw' }, people).matches, []);
});

test('a phone or email in common finds someone under another name, less surely', () => {
  const people = read({ first: 'Sam', last: 'Tate', phone: '3865550001', email: 'home@example.com' });
  assert.equal(findMatches({ name: 'Unit 4', phone: '386.555.0001' }, people).matches[0].score, 2);
  assert.equal(findMatches({ name: 'Samuel Tate', email: 'HOME@example.com' }, people).matches[0].score, 3);
});

test('a last name alone is only a possible match, never chosen for him', () => {
  const people = read({ first: 'Nikki', last: 'Vandenbord', phone: '3865550001' });
  const r = findMatches({ name: 'Vandenbord' }, people);
  assert.deepEqual(who(r), ['Nikki Vandenbord']);
  assert.equal(r.pick, null);
});

test('search looks in names, companies and numbers', () => {
  const people = read({ first: 'Dana', last: 'Cole', org: 'Avrora', phone: '3865550003' }, { first: 'Bob', last: 'Shaw', phone: '9045550001' });
  assert.deepEqual(searchContacts(people, 'avr cole').map((c) => c.name), ['Dana Cole']);
  assert.deepEqual(searchContacts(people, '904555').map((c) => c.name), ['Bob Shaw']);
  assert.deepEqual(searchContacts(people, ' '), []);
});
