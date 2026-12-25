import test from 'node:test';
import assert from 'node:assert/strict';
import { fromCategories, offered, activityLabel, activityOfBlock, defaultActivity, workSplit } from '../app/js/lib/activities.js';
import { eventToBlock, blockToEvent } from '../app/js/lib/plan.js';

const list = fromCategories();
const get = (id) => list.find((a) => a.id === id);

test('the overhead categories become activities, with Keith\'s six tracked and three personal', () => {
  assert.deepEqual(offered(list, { tracked: true }).map((a) => a.name), ['Email and Admin', 'Designs, Estimates and Planning', 'App Development', 'Workshop Improvement', 'Workshop Maintenance', 'Career Capital']);
  assert.deepEqual(offered(list).filter((a) => a.tracked === false).map((a) => a.id), ['lunch', 'reading', 'exercise']);
  assert.ok(get('shallow-work').retired && get('general').retired); // TSheets time keeps its category
});

test('categories that were renamed or added keep their id, name and settings', () => {
  const l = fromCategories([{ id: 'app-development', name: 'Apps', cat: 'app', notShop: true }, { id: 'marketing', name: 'Marketing', cat: 'admin' }]);
  const app = l.find((a) => a.id === 'app-development');
  assert.deepEqual([app.name, app.notShop, app.parts.length], ['Apps', true, 3]);
  assert.ok(offered(l, { tracked: true }).some((a) => a.id === 'marketing'));
  assert.equal(new Set(l.map((a) => a.id)).size, l.length);
});

test('a retired activity is only offered where it is already chosen', () => {
  assert.ok(!offered(list).some((a) => a.id === 'general'));
  assert.ok(offered(list, { keep: 'general' }).some((a) => a.id === 'general'));
});

test('labels, and the activity a block is for', () => {
  assert.equal(activityLabel(get('app-development'), 'daily-rituals'), 'App Development · Daily Rituals');
  assert.equal(activityLabel(get('app-development'), 'gone'), 'App Development');
  assert.equal(defaultActivity(list).id, 'email-and-admin');
  assert.equal(activityOfBlock(list, { activityId: 'lunch', cat: 'app' }).id, 'lunch');
  assert.equal(activityOfBlock(list, { title: 'Lunch', cat: 'pers' }).id, 'lunch'); // from before activities
  assert.equal(activityOfBlock(list, { title: 'Fireplace drawings', cat: 'design' }).id, 'designs-estimates-and-planning');
  assert.equal(activityOfBlock(list, { title: 'Dentist', cat: 'pers' }).id, 'email-and-admin');
});

test('an activity block survives the trip through Google', () => {
  const b = { id: 'x', title: 'App Development', cat: 'app', date: '2027-01-04', start: '2027-01-04T18:00:00.000Z', end: '2027-01-04T19:00:00.000Z', activityId: 'app-development', partId: 'syzygy-hub' };
  const back = eventToBlock(blockToEvent(b));
  assert.deepEqual([back.activityId, back.partId], ['app-development', 'syzygy-hub']);
});

test('Deep Work and Shallow Work', () => {
  const jobs = {
    deep: { jobType: 'deep-m', phases: [{ n: 1, name: 'Preliminaries', billable: false }, { n: 2, name: 'Boxes' }] },
    career: { jobType: 'career', phases: [] }, small: { jobType: 'shallow', phases: [] }, none: { phases: [] },
  };
  const e = (minutes, x) => ({ date: '2027-01-05', minutes, jobId: null, ...x });
  const w = workSplit([
    e(300, { jobId: 'deep', phase: 2 }), e(60, { jobId: 'none' }), e(30, { jobId: 'deep', phase: 1 }),
    e(40, { jobId: 'career' }), e(20, { jobId: 'small' }), e(50, { overhead: 'career-capital' }),
    e(90, { overhead: 'app-development', partId: 'syzygy-hub' }), e(10, { overhead: 'app-development' }), e(15, { overhead: 'shallow-work' }),
    { ...e(999, { overhead: 'general' }), date: '2026-12-31' },
  ], { list, jobOf: (id) => jobs[id], from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual([w.deep, w.shallow, w.total], [360, 255, 615]);
  assert.deepEqual(w.types.map((t) => [t.id, t.minutes]), [['app-development', 100], ['career-capital', 90], ['job-unbilled', 30], ['shallow-jobs', 20], ['shallow-work', 15]]);
  assert.deepEqual(w.types[0].parts.map((p) => [p.name, p.minutes]), [['Syzygy Hub', 90], ['Not given', 10]]);
  assert.equal(w.types.reduce((n, t) => n + t.minutes, 0), w.shallow);
});
