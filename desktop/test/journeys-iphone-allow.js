// J: yes to the copy, Allow on the iPhone at once, a quit, then the first upload: the Allow is kept and reaches our site by itself (1 Jan 2027, the owner's Mac: a 409 and the press was lost).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPhoneLink} from '../lib/phone-link.js';

test('J: an Allow pressed before the first upload survives a restart and is sent after it; "on" only once the site took it', async () => {
  const files = new Map([['phone-link.sealed', JSON.stringify({phones: [{id: 'p1', model: 'iPhone17,3', allowed: '2027-01-01T10:00:00Z'}], owed: [], past: []})]]);
  let settings = {storeConsent: {yes: {version: 3, at: '2027-01-01T10:00:00Z'}}};
  const storage = {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text), seal: text => text, unseal: text => text, settings: () => settings, saveSettings: change => { settings = {...settings, ...change}; }};
  const took = [], call = async (_, route, {method, body}) => { if (!route.endsWith('/store')) return {ok: true, phones: []}; if (method === 'PUT') { if (!settings.storeCopiedAt) return {ok: false, status: 409}; took.push(body); } return {ok: true}; };
  const app = () => createPhoneLink({storage, lists: async () => ({}), call, twin: () => false, hasKey: () => true});   // a new one is the app opened again
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const first = app();
    assert.deepEqual(await first.storeAccess('p1', true), {ok: true, waiting: true});
    const again = app();
    assert.deepEqual([again.view().phones[0].reads, took], ['waiting', []]);
    settings = {...settings, storeCopiedAt: '2027-01-01T10:05:00Z', storeId: 'copy-1'};   // the first round ended well
    assert.deepEqual(await again.sendWaiting(), {sent: 1});
    assert.deepEqual([took, again.view().phones[0].reads], [[{id: 'p1', allow: true, store: 'copy-1'}], true]);
  } finally { delete process.env.JOBADABRA_SERVER_STORE; }
});
