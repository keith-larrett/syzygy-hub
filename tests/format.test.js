import { test } from 'node:test';
import assert from 'node:assert/strict';
import { money, parseMoney, hours, initials, rate, moneyInput, clientShort } from '../app/js/lib/format.js';

test('money formats cents', () => {
  assert.equal(money(620000), '$6,200.00');
  assert.equal(money(-17250), '-$172.50');
  assert.equal(money(null), '—');
  assert.equal(money(750000, { whole: true }), '$7,500');
});

test('parseMoney reads what people type', () => {
  assert.equal(parseMoney('$8,400.00'), 840000);
  assert.equal(parseMoney('8400'), 840000);
  assert.equal(parseMoney('8,400.5'), 840050);
  assert.equal(parseMoney('0.07'), 7);
  assert.equal(parseMoney(''), null);
  assert.ok(Number.isNaN(parseMoney('abc')));
  assert.ok(Number.isNaN(parseMoney('1.234')));
  assert.equal(parseMoney('-12.5'), -1250);
});

test('moneyInput round-trips', () => {
  assert.equal(moneyInput(840050), '8400.50');
  assert.equal(parseMoney(moneyInput(123)), 123);
  assert.equal(moneyInput(null), '');
});

test('hours and rate', () => {
  assert.equal(hours(2475), '41.25');
  assert.equal(hours(60), '1');
  assert.equal(rate(8166.67), '$81.67/h');
});

test('initials', () => {
  assert.equal(initials('Nikki Vandenbord'), 'NV');
  assert.equal(initials('Adona'), 'AD');
  assert.equal(initials('Supreme Wood Workings Inc.'), 'SI');
});

test('a client in short: a last name, or a business without its ending', () => {
  const short = (name, contactName) => clientShort({ name, contactName });
  assert.equal(short('Amandio Araujo'), 'Araujo');
  assert.equal(short('Adona Corporation'), 'Adona');
  assert.equal(short('Adona Corporation', 'A Person'), 'Adona');
  assert.equal(short('Smith & Sons, Inc.'), 'Smith & Sons');
  assert.equal(short('Blue Heron Construction'), 'Blue Heron Construction');
  assert.equal(short('Adona'), 'Adona');
  assert.equal(clientShort(null), '');
});
