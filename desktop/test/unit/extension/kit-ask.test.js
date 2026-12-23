// The kit for a fill (extension/kit-ask.js): only a 404 is "no kit"; a read that failed is asked again, then stops the fill.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KIT_UNREAD, readKit} from '../../../../extension/kit-ask.js';

const fail = status => () => Promise.reject(Object.assign(new Error(`status ${status}`), {status}));
function rig(answers) {
  const asked = [], waits = [], said = [];
  const next = () => (answers[asked.push(1) - 1])();
  return {asked, waits, said, read: () => readKit(next(), next, {noApp: 'no app', wait: async ms => waits.push(ms), waiting: () => said.push('waiting')})};
}

test('the first read is silent and the second works: the fill gets the kit, and the person saw that it was working', async () => {
  const {asked, waits, said, read} = rig([fail(502), async () => ({kit: {answers: [1]}})]);
  assert.deepEqual(await read(), {kit: {answers: [1]}});
  assert.equal(asked.length, 2);
  assert.deepEqual(waits, [3000]);
  assert.deepEqual(said, ['waiting']);
});

test('every read is silent: the fill stops and says why, never "no kit"', async () => {
  const {asked, read} = rig([fail(502), fail(502), fail(502), async () => ({})]);
  await assert.rejects(read(), error => error.kitUnread === true && error.message === KIT_UNREAD);
  assert.equal(asked.length, 3);
});

test('404 is a job with no kit: the fill goes on at once', async () => {
  const {asked, waits, read} = rig([fail(404)]);
  assert.deepEqual(await read(), {});
  assert.deepEqual([asked.length, waits.length], [1, 0]);
});

test('no app stops with the app\'s own reason, after one more ask', async () => {
  const {asked, read} = rig([fail(0), fail(0)]);
  await assert.rejects(read(), /no app/);
  assert.equal(asked.length, 2);
});
