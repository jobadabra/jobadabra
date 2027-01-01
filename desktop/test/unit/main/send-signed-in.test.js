// A moved account lets only its signed-in computer send (jobadabra-web api/ready-lock.js movedRefusal): this computer shows its sign-in when it asks, and says when it has none instead of waiting silently.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sendHolds} from '../../../lib/background-apply-batch.js';
import {lock} from '../../../lib/ready-site.js';
import {createSendOwner} from '../../../lib/send-owner.js';

const URL = 'https://jobs.example.test/one', KEY = `JPF1.${'a'.repeat(32)}.${'b'.repeat(32)}`, DEVICE = 'DT1.phone1.secret';
const storage = (settings = {}, token = DEVICE) => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => ({JOBADABRA_DEVICE_TOKEN: token, ANTHROPIC_API_KEY: KEY}[name] || '')});
async function asked(kept, token) {
  let seen;
  await lock(storage(kept, token), {do: 'take', job: 'j1'}, {fetcher: async (_url, init) => { seen = init; return {ok: true, status: 200, text: async () => '{"ok":true,"turn":1}'}; }});
  return seen;
}

test('a moved or moving account: the request carries this computer\'s sign-in, and never follows a redirect with it', async () => {
  for (const kept of [{store: 'server'}, {store: 'notion', serverMove: {to: 'server', state: 'copying'}}, {store: 'server', serverMove: {to: 'mac', state: 'copying'}}]) {
    const init = await asked(kept);
    assert.deepEqual([init.headers['x-account-device'], init.redirect], [DEVICE, 'error'], JSON.stringify(kept));
  }
});

test('an account that has not moved, or no sign-in: nothing of it is sent', async () => {
  for (const [kept, token] of [[{}], [{store: 'notion'}], [{store: 'notion', serverMove: {to: 'mac', state: 'done'}}], [{store: 'server'}, '']]) {
    const init = await asked(kept, token);
    assert.equal('x-account-device' in init.headers, false, JSON.stringify(kept));
    assert.equal(JSON.stringify(init).includes(DEVICE), false);
  }
});

test('the site says this computer is signed out, or on another account: the Send says so, at the take and at the permit', async () => {
  for (const refusal of [{ok: false, status: 401, error: 'signed out'}, {ok: false, status: 403, error: 'other account'}]) {
    for (const at of ['take', 'send']) {
      const owner = createSendOwner(storage(), {site: async (_s, body) => (body.do === at ? refusal : {ok: true, turn: 1}), on: () => true, there: () => false, log: () => {}});
      assert.deepEqual(await owner.ask(URL, 'attempt-1', {person: true}), {ok: false, why: 'signed_out'}, `${at} ${refusal.status}`);
    }
  }
  const owner = createSendOwner(storage(), {site: async () => ({ok: false, status: 401, error: 'no account'}), on: () => true, there: () => false, log: () => {}});
  assert.equal((await owner.ask(URL, 'attempt-1', {person: true})).why, 'silent', 'another 401 is still no answer');
});

test('the card hears why the Send waits', () => {
  assert.deepEqual(sendHolds({sendWaits: true, sendSignedOut: true}), {sendWaits: true, sendSignedOut: true});
  assert.deepEqual(sendHolds({sendSignedOut: true}), {}, 'said only while the Send waits');
});
