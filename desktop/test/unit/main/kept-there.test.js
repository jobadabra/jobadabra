// A moved or half-moved account: no press and no delete still owed reaches our site, and the debt is dropped. Guard: data — without it one press deletes the only copy.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deleteData, turnOff} from '../../../lib/hosted-search.js';
import {keptThere} from '../../../lib/kept-there.js';
import {repeatWithdrawn, withdraw} from '../../../lib/store-consent.js';
import {choices, runModePress} from '../../../renderer/always-on-choice-words.js';

const MOVED = [[{store: 'server'}, 'moved'], [{store: 'server', serverMove: {to: 'server', state: 'done'}}, 'moved'],
  [{store: 'server', serverMove: {to: 'server', state: 'commit'}}, 'moving'], [{store: 'server', serverMove: {to: 'mac', state: 'copying'}}, 'moved']];
const storageWith = more => {
  let settings = {hostedSearch: {on: true, deleteOwed: true, deleteAskedAt: 5}, storeConsent: {owed: 7, yes: null}, ...more};
  return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: () => 'key', path: () => '/nowhere'};
};

test('what counts as kept there', () => {
  for (const [settings, said] of MOVED) assert.equal(keptThere(storageWith(settings)), said, JSON.stringify(settings));
  // A move stopped while copying, or a way back whose commit has no answer yet: everything is on this computer.
  for (const settings of [{}, {store: 'notion'}, {store: 'notion', serverMove: {to: 'server', state: 'copying'}}, {store: 'sqlite', serverMove: {to: 'mac', state: 'commit'}}, {store: 'sqlite', serverMove: {to: 'mac', state: 'drop', over: true}}, {store: 'sqlite', serverMove: {to: 'mac', state: 'done'}}]) assert.equal(keptThere(storageWith(settings)), '', JSON.stringify(settings));
});

test('kept there: Turn off, Delete server data, Stop and delete and a delete still owed ask our site nothing, and the debt is dropped', async () => {
  const fetcher = async url => assert.fail(`our site was asked: ${url}`);
  for (const [settings] of MOVED) {
    for (const ask of [turnOff, deleteData, (storage, options) => deleteData(storage, {...options, again: true}), withdraw]) {
      const storage = storageWith(settings);
      assert.deepEqual(await ask(storage, {fetcher, key: 'key'}), {ok: false, stored: true, keptThere: keptThere(storage)});
      assert.deepEqual([storage.settings().hostedSearch.on, storage.settings().hostedSearch.deleteOwed, storage.settings().storeConsent.owed], [true, false, 0]);
    }
    const storage = storageWith(settings);
    await repeatWithdrawn(storage, {fetcher});
    assert.equal(storage.settings().storeConsent.owed, 0);
  }
});

test('the subscription ended (our servers paused the runs): Turn off on a moved account still deletes nothing', async () => {
  const storage = storageWith({store: 'server', hostedSearch: {on: true, state: 'paused', deleteOwed: false}});
  assert.equal((await turnOff(storage, {key: 'key', fetcher: async url => assert.fail(`our site was asked: ${url}`)})).keptThere, 'moved');
  assert.equal(storage.settings().hostedSearch.on, true);
});

test('the switch to your own accounts: not offered once moved, and its press (turn ours off first) is the refused Turn off', async () => {
  assert.deepEqual(choices({open: true, now: 'ours', store: 'server'}).map(way => way.id), ['ours']);
  assert.equal(runModePress('mac', 'ours'), 'ours');   // "on this computer" presses our servers' own switch: off
  const storage = storageWith({store: 'server'});
  assert.equal((await turnOff(storage, {key: 'key', fetcher: async url => assert.fail(`our site was asked: ${url}`)})).keptThere, 'moved');
});

test('the account moved, but not this computer: our site refuses the delete and it is not kept to be tried again', async () => {
  const storage = storageWith({store: 'notion', hostedSearch: {on: true}});
  const refused = async url => (String(url).endsWith('/api/hosted/data') ? Response.json({ok: false, error: 'Your data is kept on our servers.'}, {status: 409}) : Response.json({ok: true, schedule: null}));
  const answer = await deleteData(storage, {fetcher: refused, key: 'JPF1.made.up'});
  assert.deepEqual([answer.ok, answer.error, !!storage.settings().hostedSearch.deleteOwed, storage.settings().hostedSearch.on], [false, 'Your data is kept on our servers.', false, true]);
});

test('a take-back our site refuses for moved data is not kept owed: once the data is back nothing goes out by itself, and the yes stands', async () => {
  const yes = {version: 3, at: '2027-01-01'}, asked = [];
  const storage = storageWith({store: 'notion', storeConsent: {yes, owed: 0, known: true}});
  const site = async url => { asked.push(new URL(url).pathname); return Response.json({ok: false, error: 'Your data is kept on our servers.'}, {status: 409}); };
  const answer = await withdraw(storage, {fetcher: site, key: 'JPF1.made.up'});
  assert.notEqual(answer.error, 'not available');
  assert.deepEqual([answer.ok, storage.settings().storeConsent.owed, storage.settings().storeConsent.yes], [false, 0, yes]);
  const before = asked.length;
  await repeatWithdrawn(storage, {fetcher: site, key: 'JPF1.made.up'});
  assert.equal(asked.length, before);
});
