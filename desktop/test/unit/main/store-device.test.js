// Guard: data and privacy — this computer's token is kept as a secret and nowhere else, goes only to our site, and a refused code signs nothing in (lib/store/device.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import * as device from '../../../lib/store/device.js';

const storage = () => createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-device-')), {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()});
const site = (...answers) => {
  const calls = [];
  return {calls, fetcher: async (url, init) => {
    calls.push({url, method: init.method, redirect: init.redirect, auth: init.headers.authorization, body: init.body && JSON.parse(init.body)});
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body), {status: next.status || 200});
  }};
};
const TOKEN = `DT1.dev_${'a'.repeat(32)}.${'b'.repeat(64)}`;

test('a code signs this computer in; the token and the account id are only in the secrets', async () => {
  const one = storage(), {calls, fetcher} = site({body: {ok: true, minutes: 10, ask: 'q'}}, {body: {ok: true, token: TOKEN, device: 'dev_x', account: 'acc_made_up'}});
  const asked = await device.start(' A@b.c ', {fetcher});
  assert.deepEqual(await device.verify(one, {email: ' A@b.c ', code: ' 123456 ', ask: asked.ask}, {fetcher, name: 'Demo Mac', key: async () => ''}), {ok: true});
  assert.deepEqual(calls[1].body, {email: 'A@b.c', code: '123456', ask: 'q', kind: device.KIND, name: 'Demo Mac'});
  assert.ok(calls.every(call => call.url.startsWith('https://www.jobadabra.top/api/device/') && call.redirect === 'error'));
  assert.deepEqual(device.signedIn(one), {token: TOKEN, account: 'acc_made_up'});
  for (const file of fs.readdirSync(one.dir)) assert.doesNotMatch(fs.readFileSync(path.join(one.dir, file), 'utf8'), /DT1\.|acc_made_up/, file);
});

test('a refused code, an unreachable site and an odd answer sign nothing in', async () => {
  for (const answer of [{status: 400, body: {ok: false, error: 'wrong'}}, new Error('offline'), {body: {ok: true}}, {body: {ok: true, token: TOKEN}}]) {
    const one = storage(), got = await device.verify(one, {email: 'a@b.c', code: '1', ask: 'q'}, {fetcher: site(answer).fetcher, key: async () => ''});
    assert.equal(got.ok, false);
    assert.equal(device.signedIn(one).token, '');
  }
});

test('sign-in is offered only when the site says so', async () => {
  for (const [answer, yes] of [[{status: 401, body: {ok: false, error: 'signed out', offered: true}}, true], [{status: 401, body: {ok: false, error: 'signed out'}}, false], [{status: 404, body: {}}, false], [new Error('offline'), false]]) {
    assert.equal(await device.offered({}, {fetcher: site(answer).fetcher, key: async () => 'JPF1.made.up'}), yes);
  }
});

test('without this install\'s proof nothing is asked and nothing is offered', async () => {
  const stand = site({status: 401, body: {ok: false, offered: true}});
  assert.equal(await device.offered({}, {fetcher: stand.fetcher, key: async () => { throw new Error('no token'); }}), false);
});

test('the engine is given the same site as the app, and only with the account store chosen', async () => {
  const {pipelineEnv} = await import('../../../lib/pipeline-env.js');
  const {SITE} = await import('../../../lib/updater.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-account-env-'));
  const storage = chosen => { const made = createStorage(dir, {encrypt: value => value, decrypt: value => value}); made.saveSettings({store: chosen}); return made; };
  assert.equal(pipelineEnv(storage('server'), {}).JOBADABRA_SITE, SITE);
  assert.equal(pipelineEnv(storage('sqlite'), {}).JOBADABRA_SITE, undefined);
});

test('signing out tells the site and removes the token, also when the site cannot be told', async () => {
  for (const [answer, told] of [[{body: {ok: true}}, true], [new Error('offline'), false]]) {
    const one = storage(), {calls, fetcher} = site(answer);
    one.setSecret('JOBADABRA_DEVICE_TOKEN', TOKEN);
    one.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'acc_made_up');
    assert.deepEqual(await device.signOut(one, {fetcher}), {ok: true, told});
    assert.deepEqual([calls[0].method, calls[0].auth, calls[0].body.id], ['DELETE', `Bearer ${TOKEN}`, `dev_${'a'.repeat(32)}`]);
    assert.equal(device.signedIn(one).token, '');
    assert.ok(device.signedIn(one).account, 'the account id stays: it names the cache with the unsent changes');
  }
});

test('signing in carries this computer\'s proof, so that it can be switched off if it is lost', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-proof-')), {encrypt: v => v, decrypt: v => v});
  let sent;
  const fetcher = async (url, init) => { sent = init.headers; return new Response(JSON.stringify({ok: true, token: 'DT1.a.b', account: 'acc'})); };
  await device.verify(storage, {email: 'a@example.com', code: '123456', ask: 'x'}, {fetcher, key: async () => 'JPF1.made.up'});
  assert.equal(sent['x-api-key'], 'JPF1.made.up');
});
