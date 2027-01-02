// Guard: data. What the person pressed on their iPhone before the move is written before it, and the move never commits while one waits, cannot be opened, or nobody can say (lib/presses-before-move.js). Made-up data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {FOLDER} from '../../../lib/home-move.js';
import * as pause from '../../../lib/moving-pause.js';
import {moveToOurServers} from '../../../lib/server-move.js';
import {WHOLE_WORDS} from '../../../lib/store-consent.js';
import {createStorage} from '../../../lib/storage.js';
import {cacheFolder} from '../../../lib/store/server.js';

/** One move with `phones`; `during(n)`: what happens while the n-th copy runs. */
async function moved(phones, during = () => {}) {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-presses-move-')), {encrypt: v => v, decrypt: v => v}), calls = [];
  storage.saveSettings({store: 'notion', notionIds: {NOTION_PROFILE_PAGE_ID: 'profile-page'}, storeConsent: {yes: {version: WHOLE_WORDS}}});
  for (const [name, value] of [['NOTION_TOKEN', 'ntn_test'], ['JOBADABRA_DEVICE_TOKEN', 'DT1.a.b'], ['JOBADABRA_DEVICE_ACCOUNT', 'acc_one']]) storage.setSecret(name, value);
  let copies = 0;
  const run = async () => {
    const cache = path.join(storage.path(FOLDER), path.relative(storage.path('data'), cacheFolder(storage, 'acc_one')));
    fs.mkdirSync(cache, {recursive: true}); fs.writeFileSync(path.join(cache, 'tracker.sqlite'), 'the cache');
    await during(++copies);
    return {code: 0, stdout: JSON.stringify({ok: true, counts: {}, held: {}, joined: [], left: []})};
  };
  const done = await moveToOurServers(storage, {run, phones, call: async (_, act) => { calls.push(act); return {ok: true}; }, log: () => {}, wait: async () => {}, boardsOf: async () => undefined});
  return {done, copies, calls, storage, home: storage.settings().store, paused: pause.moving()};
}
/** An iPhone's presses at our site, and what was written here, each with whether the pause held. */
function iPhone(waiting = [], more = {}) {
  const phone = {waiting, written: [], unread: 0, uncollected: async () => ({left: phone.waiting.length, unread: phone.unread}),
    collect: async () => { for (const press of phone.waiting.splice(0)) phone.written.push([press, pause.moving()]); }, ...more};
  return phone;
}

test('the presses waiting at our site are written first, outside the pause, and once each', async () => {
  const phone = iPhone(['save', 'dismiss']), {done, copies, home} = await moved(phone);
  assert.deepEqual([done.ok, copies, home, phone.written], [true, 2, 'server', [['save', false], ['dismiss', false]]]);
});

test('one that comes during the check is left for after the switch: one check, and it is written once, on our servers', async () => {
  const phone = iPhone(), {done, copies, home, paused} = await moved(phone, copy => { if (copy === 2) phone.waiting.push('save'); });
  assert.deepEqual([done.ok, copies, home, paused, phone.written, phone.waiting], [true, 2, 'server', false, [], ['save']]);
  await phone.collect(); await phone.collect();   // the next look, also of an app started again
  assert.deepEqual([phone.written, phone.waiting], [[['save', false]], []]);
});

test('no commit while a press waits, cannot be opened, or our site does not say: still on Notion, not paused', async () => {
  const cases = {'its job is not known yet': iPhone(['save'], {collect: async () => {}}), 'cannot be opened': iPhone(['?'], {unread: 1}), 'no answer': iPhone([], {uncollected: async () => null}),
    'the phones cannot be read': iPhone([], {uncollected: async () => { throw new Error('cannot open'); }})};
  for (const [why, phone] of Object.entries(cases)) {
    const {done, calls, home, paused} = await moved(phone);
    assert.deepEqual([done.ok, done.reason, calls, home, paused], [false, 'presses', ['begin'], 'notion', false], why);
  }
  const late = iPhone(), stopped = await moved(late, copy => { if (copy === 2) { late.waiting.push('?'); late.unread = 1; } });
  assert.deepEqual([stopped.done.reason, stopped.calls, stopped.home, stopped.paused], ['presses', ['begin'], 'notion', false], 'one that cannot be opened comes during the check');
});
