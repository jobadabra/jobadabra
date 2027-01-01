// Guard: data. Nothing is deleted unless the person chose to: a copy that was cancelled or failed, and a closed window, delete nothing (renderer/pages/interview-delete.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {askDelete, discardAsked} from '../../../renderer/pages/interview-delete.js';

async function run(press, {saved = {ok: true}, info = {missing: false, accountToo: false}} = {}) {
  const asked = [], failures = [], copies = [];
  const popup = view => { asked.push(view); return {answer: Promise.resolve(press)}; };
  const iv = {copyInfo: async () => info, saveCopy: async what => { copies.push(what); return saved; }};
  const out = await askDelete('Delete "Acme" and its recording on this Mac?', {draftId: 'a'}, {iv, popup, failed: words => failures.push(words)});
  return {out, view: asked[0], failures, copies};
}

test('the three buttons: a copy then delete, delete without one, and cancel', async () => {
  assert.deepEqual((await run(0)).out, {copied: true});
  const without = await run(1);
  assert.deepEqual([without.out, without.copies.length], [{copied: false}, 0]);
  const cancelled = await run(2);
  assert.equal(cancelled.out, null);
  assert.deepEqual(cancelled.view.buttons, ['Save a copy and delete', 'Delete without a copy', 'Cancel']);
  assert.deepEqual([cancelled.view.cancelId, cancelled.view.defaultId], [2, 2]);
});

test('a cancelled or failed copy deletes nothing, and only a failure is said', async () => {
  const gaveUp = await run(0, {saved: {ok: false, cancelled: true}});
  assert.deepEqual([gaveUp.out, gaveUp.failures], [null, []]);
  const failed = await run(0, {saved: {ok: false}});
  assert.deepEqual([failed.out, failed.failures], [null, ['The copy could not be saved, so nothing was deleted.']]);
});

test('the other computers and missing audio are said before the person chooses', async () => {
  assert.match((await run(2)).view.text, /^You can save a copy first\.$/m);
  const text = (await run(2, {info: {missing: true, accountToo: true}})).view.text;
  assert.match(text, /This also deletes it on your other computers\. You can save a copy first\./);
  assert.match(text, /The recording is not on this computer\. The copy would have the text only\./);
});

test('a copy asked for where audio is lacking says the person was told, and a call that is rejected is said', async () => {
  assert.equal((await run(0, {info: {missing: true, accountToo: false}})).copies[0].textOnly, true);
  assert.equal((await run(0)).copies[0].textOnly, false);
  const iv = {copyInfo: async () => ({}), saveCopy: async () => { throw new Error('gone'); }}, failures = [];
  assert.equal(await askDelete('Delete?', {draftId: 'a'}, {iv, popup: () => ({answer: Promise.resolve(0)}), failed: words => failures.push(words)}), null);
  assert.deepEqual(failures, ['The copy could not be saved, so nothing was deleted.']);
});

test('Discard takes the recording that was asked about, also when another was opened while the question was up', async () => {
  let open = 'first';
  const gone = [], iv = {copyInfo: async () => ({}), discard: async id => gone.push(id)};
  const popup = () => { open = 'second'; return {answer: Promise.resolve(1)}; };
  assert.equal(await discardAsked('Delete?', {current: () => open, iv, popup, failed: () => {}}), 'first');
  assert.deepEqual(gone, ['first']);
});

test('a question that already says where and that a copy can be saved gets no second line, and still says missing audio', async () => {
  const asked = [], iv = {copyInfo: async () => ({missing: true, accountToo: true})};
  const popup = view => { asked.push(view.text); return {answer: Promise.resolve(2)}; };
  await askDelete('Delete it? It goes everywhere. You can save a copy first.', {pageId: 'a'}, {iv, popup, failed: () => {}, complete: true});
  assert.equal(asked[0], 'It goes everywhere. You can save a copy first.\nThe recording is not on this computer. The copy would have the text only.');
});
