import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCarrier, trackLink, carrierText, upcoming, delivered, matches } from '../app/js/lib/deliveries.js';

test('the tracking number says who the carrier is, spaces or not', () => {
  assert.equal(detectCarrier('1Z5R89390357567127'), 'ups');
  assert.equal(detectCarrier('1z 5R8 939 03 5756 7127'), 'ups');
  assert.equal(detectCarrier('TBA338023306883'), 'amazon');
  assert.equal(detectCarrier('9400 1112 0620 6406 2607 87'), 'usps');
  assert.equal(detectCarrier('420787459400111206206406260787'), 'usps');
  assert.equal(detectCarrier('986578788855'), 'fedex');
  assert.equal(detectCarrier('0414 4176 0228 964'), 'fedex');
  assert.equal(detectCarrier('9611020987654312345672'), 'fedex');
  for (const x of ['', null, '1Z', 'TBA', 'INV-88213', '12345']) assert.equal(detectCarrier(x), null);
});
test('tracking opens the carrier, or your orders for Amazon\'s own numbers', () => {
  assert.match(trackLink({ carrier: 'ups', tracking: '1Z 5R89390357567127' }).url, /ups\.com.*1Z5R89390357567127$/);
  assert.deepEqual(trackLink({ carrier: 'amazon', tracking: 'TBA338023306883' }).orders, true);
  assert.match(trackLink({ carrier: 'amazon', tracking: '1Z5R89390357567127' }).url, /ups\.com/);
  assert.equal(trackLink({ carrier: 'local', tracking: '4471' }), null);
  assert.equal(trackLink({ carrier: 'ups', tracking: ' ' }), null);
});
test('a local merchant goes by name', () => {
  assert.equal(carrierText({ carrier: 'local', merchant: 'Florida Southern Plywood' }), 'Florida Southern Plywood');
  assert.equal(carrierText({ carrier: 'local', merchant: '' }), 'Local merchant');
  assert.equal(carrierText({ carrier: 'ups', merchant: 'Hafele' }), 'UPS · Hafele');
  assert.equal(carrierText({ carrier: '', merchant: '' }), '');
});
const list = [
  { id: 'far', what: 'Cushion', date: '2027-01-20' }, { id: 'edge', what: 'Veneer', date: '2027-01-04' }, { id: 'late', what: 'Hinges', date: '2026-12-26' },
  { id: 'now', what: 'Masking paper', date: '2026-12-28', tracking: 'TBA338023306883', carrier: 'amazon' },
  { id: 'came', what: 'Oil brush', date: '2026-12-20', done: true, deliveredOn: '2026-12-21' }, { id: 'came2', what: 'Glue', date: '2026-12-20', done: true, deliveredOn: '2026-12-24' },
];
const ids = (l) => l.map((d) => d.id);
test('late ones stay until checked off; the week ahead comes next', () => {
  const u = upcoming(list, '2026-12-28');
  assert.deepEqual([ids(u.late), ids(u.soon), ids(u.later)], [['late'], ['now', 'edge'], ['far']]);
  assert.deepEqual(ids(delivered(list)), ['came2', 'came']);
});
test('the day can come from its time on the calendar', () => {
  assert.deepEqual(ids(upcoming(list, '2026-12-28', { dayOf: (d) => (d.id === 'late' ? '2026-12-30' : d.date) }).late), []);
});
test('search needs every word, and finds tracking numbers however they are typed', () => {
  assert.ok(matches(list[3], 'amazon masking'));
  assert.ok(matches({ what: 'Slides', tracking: '1Z 5R89 3903' }, '1z5r893903'));
  assert.ok(!matches(list[3], 'masking tape'));
  assert.ok(matches(list[2], 'job', ['Job 101']));
});
