import test from 'node:test';
import assert from 'node:assert/strict';
import { repeatDates, repeatText, quarterEnd } from '../app/js/lib/repeat.js';

test('Monday to Friday to the end of the quarter', () => {
  const d = repeatDates({ kind: 'weekdays', from: '2027-01-02' }, quarterEnd('2027-01-02')); // a Saturday
  assert.equal(d[0], '2027-01-04');
  assert.equal(d.at(-1), '2027-03-31');
  assert.equal(d.length, 63);
});
test('daily (over the clock change), weekly, every 2 weeks and chosen days', () => {
  assert.equal(repeatDates({ kind: 'daily', from: '2027-03-12' }, '2027-03-16').length, 5);
  assert.deepEqual(repeatDates({ kind: 'weekly', from: '2027-01-05' }, '2027-01-20'), ['2027-01-05', '2027-01-12', '2027-01-19']);
  assert.deepEqual(repeatDates({ kind: 'biweekly', from: '2027-01-05' }, '2027-02-02'), ['2027-01-05', '2027-01-19', '2027-02-02']);
  assert.deepEqual(repeatDates({ kind: 'days', days: [1, 3], from: '2027-01-05' }, '2027-01-12'), ['2027-01-06', '2027-01-11']);
  assert.deepEqual(repeatDates({ kind: 'daily', from: '2027-01-05' }, '2027-01-04'), []);
  assert.equal(repeatDates({ kind: 'daily', from: '2027-01-01' }, '2030-01-01').length, 367); // never runs away
});
test('in words', () => {
  assert.equal(repeatText({ kind: 'weekdays', from: '2027-01-05' }), 'Monday to Friday');
  assert.equal(repeatText({ kind: 'weekly', from: '2027-01-05' }), 'Every week on Tue');
  assert.equal(repeatText({ kind: 'days', days: [5, 0, 1], from: '2027-01-05' }), 'Mon, Fri, Sun');
});
test('quarter ends', () => {
  assert.deepEqual(['2027-01-01', '2027-04-30', '2027-09-30', '2027-12-25'].map(quarterEnd), ['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31']);
});
