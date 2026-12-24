// Guard: safety — without it a press on the phone could close an application under way, take back a save something was prepared for, or do more than Save, its undo and Dismiss (lib/phone-presses.js). Every job is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pressesFor} from '../../../lib/phone-presses.js';

const job = (code, status, more = {}) => ({code, status, url: `https://jobs.example/${code}`, ...more});
function world({jobs = [job('new', 'unreviewed'), job('kept', 'saved'), job('sent', 'applied')], started = async () => false, answer = () => ({ok: true})} = {}) {
  const wrote = [], dropped = [];
  const act = pressesFor({}, {read: () => jobs, started, dropped: url => dropped.push(url), write: {setStatus: async (_, url, status) => { wrote.push([status, url]); return answer(url); }, unsave: async (_, url) => { wrote.push(['unsave', url]); return answer(url); }}});
  return {act, wrote, dropped};
}
const URL_OF = code => `https://jobs.example/${code}`;

test('Save, its undo and Dismiss write the job\'s status, on every copy of the posting', async () => {
  const w = world({jobs: [job('new', 'unreviewed', {copies: [URL_OF('new'), URL_OF('twin')]}), job('kept', 'saved')]});
  assert.deepEqual([await w.act('save', 'new'), await w.act('unsave', 'kept'), await w.act('dismiss', 'new')], ['done', 'done', 'done']);
  assert.deepEqual(w.wrote, [['saved', URL_OF('new')], ['saved', URL_OF('twin')], ['unsave', URL_OF('kept')], ['dismissed', URL_OF('new')], ['dismissed', URL_OF('twin')]]);
  assert.deepEqual(w.dropped, [URL_OF('new'), URL_OF('twin')]);
});
test('nothing else is done, whatever a phone asks, and a job decided or gone meanwhile stays as it is', async () => {
  const w = world();
  for (const what of ['apply', 'applied', 'send', 'start', '', 'setStatus']) assert.equal(await w.act(what, 'new'), 'kept', what);
  for (const what of ['save', 'unsave', 'dismiss']) { assert.equal(await w.act(what, 'sent'), 'kept'); assert.equal(await w.act(what, 'nobody'), 'kept'); }
  assert.deepEqual(w.wrote, []);
});
test('an application under way is neither closed nor unsaved; not knowing counts as under way', async () => {
  for (const started of [async () => true, async () => { throw new Error('store down'); }]) {
    const w = world({started});
    assert.deepEqual([await w.act('dismiss', 'kept'), await w.act('unsave', 'kept')], ['kept', 'kept']); assert.deepEqual(w.wrote, []);
  }
});
test('a store that keeps the save says so; one that does not answer means later', async () => {
  assert.equal(await world({answer: () => ({ok: false, kept: true})}).act('unsave', 'kept'), 'kept');
  assert.equal(await world({answer: () => ({ok: false, error: 'Your job tracker could not be updated'})}).act('save', 'new'), 'later');
  assert.equal(await world({jobs: null}).act('save', 'new'), 'later', 'the list was not read yet');
});
test('a press that changes nothing is done already', async () => {
  const w = world(); assert.deepEqual([await w.act('save', 'kept'), await w.act('unsave', 'new')], ['done', 'done']); assert.deepEqual(w.wrote, []);
});
