// Guard: safety — the two ⋯ items that run one job on our servers (renderer/pages/jobs-one.js): a send must never be offered before the app says so, never on a job with an application, and never go without its question.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const sent = [];
let offered = {ok: true, one: false, send: false};
globalThis.window = {pilot: {cloudOneState: async () => offered, cloudOne: async given => { sent.push(given); return {ok: true}; }}};
const {oneItems, refreshOne} = await import('../../../renderer/pages/jobs-one.js');

const JOB = {url: 'https://jobs.example.test/1', title: 'Nurse', company: 'Birch', kit: true};
const items = (job = JOB, more = {}) => oneItems(job, {open: false, ask: async () => true, failed: () => {}, after: async () => {}, ...more});
const offer = async next => { offered = {ok: true, ...next}; await refreshOne(); };

test('nothing is offered until the app says this install has it; "Fill and send" only when the app says so', async () => {
  assert.deepEqual(items(), []);
  await offer({one: true, send: false});
  assert.deepEqual(items().map(item => item.icon), ['cloud-fill']);
  await offer({one: true, send: true});
  assert.deepEqual(items().map(item => item.icon), ['cloud-fill', 'cloud-send']);
  assert.deepEqual(items(JOB, {open: true}), [], 'a job with an application is never run beside it');
  assert.deepEqual(items({...JOB, kit: false}), []);
  assert.deepEqual(items({...JOB, status: 'applied'}), []);
});

test('each item asks first; a no sends nothing; the send is asked as a danger', async () => {
  await offer({one: true, send: true});
  const asked = [];
  for (const item of items(JOB, {ask: async (question, yes, options) => { asked.push([question, yes, options.danger]); return false; }})) await item.run();
  assert.equal(sent.length, 0);
  assert.deepEqual(asked.map(each => each[2]), [false, true]);
  assert.match(asked[0][0], /Nurse at Birch\. Nothing is sent/);
  assert.match(asked[1][0], /can’t be undone/);
  for (const item of items()) await item.run();
  assert.deepEqual(sent, [{url: JOB.url, send: false}, {url: JOB.url, send: true}]);
});
