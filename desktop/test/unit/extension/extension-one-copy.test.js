// Which of two Jobadabra extensions in one Chrome works (extension/one-copy.js): the app's order decides, and only a copy that answers makes another rest. With two real copies: integration/extension/two-copies.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const [FOLDER, STORE, BETA] = ['gpffoneapcfceflfmfgedkcfbommgcfk', 'nmbnjhmpofifgcdalfefddbiihccogoi', 'b'.repeat(32)];
let load = 0;
// One copy of the extension as Chrome runs it: `installed` are the other IDs that answer in this profile.
async function copy(id, {installed = [], named, owned = false, hangs = false} = {}) {
  const store = named ? {copies: named} : {}, asked = [];
  let answer;
  globalThis.__jobadabraBackgroundOwned = owned;
  globalThis.chrome = {
    storage: {local: {get: async () => ({...store}), set: async items => { Object.assign(store, items); }}},
    runtime: {id, onMessageExternal: {addListener(fn) { answer = fn; }},
      sendMessage: async to => { asked.push(to); if (hangs) return new Promise(() => {}); if (!installed.includes(to)) throw new Error('Could not establish connection. Receiving end does not exist.'); return {here: true}; }},
  };
  const file = await import(`../../../../extension/one-copy.js?copy=${++load}`);
  file.answerCopies();
  const tell = (message, sender) => new Promise(resolve => { answer(message, {id: sender}, resolve); resolve(undefined); });
  return {...file, store, asked, tell};
}

test('a store copy rests beside the folder copy, and works when that one is gone', async () => {
  const beside = await copy(STORE, {installed: [FOLDER]});
  assert.equal(await beside.anotherWorks(0), true);
  const alone = await copy(STORE);
  assert.equal(await alone.anotherWorks(0), false);
});

test('the first copy asks nobody and always works', async () => {
  const first = await copy(FOLDER, {installed: [STORE]});
  assert.equal(await first.anotherWorks(0), false);
  assert.deepEqual(first.asked, []);
});

test('the app\'s order replaces the built-in one at once: a copy that worked rests when the app puts another first', async () => {
  const store = await copy(STORE, {installed: [BETA]});
  assert.equal(await store.anotherWorks(0), false, 'not told of the beta copy yet');
  await store.keepCopies([FOLDER, BETA, STORE]);
  assert.equal(await store.anotherWorks(1), true, 'the answer found before the new order is not reused');
  await store.keepCopies(undefined);   // an app from before the list
  await store.keepCopies(['not an id']);
  assert.deepEqual(store.store.copies, [FOLDER, BETA, STORE]);
});

test('a removed copy is noticed at the next look', async () => {
  const installed = [FOLDER], store = await copy(STORE, {installed});
  assert.equal(await store.anotherWorks(0), true);
  installed.pop();
  assert.equal(await store.anotherWorks(4999), true, 'a page\'s load events share one look');
  assert.equal(await store.anotherWorks(5000), false);
});

test('a copy that never answers does not stop this one', async () => {
  const store = await copy(STORE, {hangs: true});
  assert.equal(await store.anotherWorks(0), false);
});

test('the hidden browser\'s copy never asks', async () => {
  const owned = await copy(STORE, {installed: [FOLDER], owned: true});
  assert.equal(await owned.anotherWorks(0), false);
  assert.deepEqual(owned.asked, []);
});

// Gitar on #4626: the store copy answered "not here" to a beta copy the app did not name yet, and both worked.
test('a copy the app does not name yet rests beside a named one, which answers it', async () => {
  const store = await copy(STORE);
  assert.deepEqual(await store.tell({type: 'jobadabra-here'}, BETA), {here: true});
  const beta = await copy(BETA, {installed: [STORE]});
  assert.equal(await beta.anotherWorks(0), true);
});

test('only that one question is answered', async () => {
  const folder = await copy(FOLDER);
  assert.equal(await folder.tell({type: 'stop'}, STORE), undefined);
});
