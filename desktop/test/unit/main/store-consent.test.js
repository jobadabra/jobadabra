// Guard: privacy — nothing counts as agreed to the server store unless the site kept that yes for the words this app shows; off for everyone until the store ships (lib/store-consent.js).
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {WORDS, agreed, consentState, give, open, repeatWithdrawn, withdraw} from '../../../lib/store-consent.js';

const AT = '2026-12-31T10:00:00.000Z';
beforeEach(() => { process.env.JOBADABRA_SERVER_STORE = '1'; });
afterEach(() => { delete process.env.JOBADABRA_SERVER_STORE; });

const site = (patch = {}) => ({ok: true, store: {open: true, version: 1, agreed: false}, sensitive: {open: true, version: 2, agreed: false}, ...patch});
function rig(answers = {}) {
  let mine = {};
  const calls = [];
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : '')};
  const fetcher = async (url, {method, body}) => {
    calls.push(`${method} ${new URL(url).pathname}${body ? ` ${body}` : ''}`);
    const given = answers[method] ?? (method === 'GET' ? site() : {ok: true, agreedAt: AT});
    if (given === 'offline') throw new Error('offline');
    return Response.json(given, {status: given.status || 200});
  };
  return {storage, calls, options: {fetcher}, answers};
}

test('switched off: no request, never open, never agreed, even with a yes kept on the computer', async () => {
  const {storage, calls, options} = rig();
  storage.saveSettings({storeConsent: {yes: {store: {version: WORDS.store}}, owed: {}}});
  delete process.env.JOBADABRA_SERVER_STORE;
  assert.equal(await open(storage, 'store', options), false);
  assert.equal(agreed(storage, 'store'), false);
  assert.equal((await give(storage, 'store', options)).ok, false);
  assert.equal((await withdraw(storage, 'store', options)).ok, false);
  assert.deepEqual(calls, []);
});

test('open only when the site takes the yes in the words this app shows', async () => {
  assert.equal(await open(rig().storage, 'sensitive', rig().options), true);
  for (const answer of [site({sensitive: {open: false, version: 0}}), site({sensitive: {open: true, version: 3}}), {status: 404, error: 'no'}, 'offline']) {
    const {storage, options} = rig({GET: answer});
    assert.equal(await open(storage, 'sensitive', options), false);
  }
});

test('a yes counts here only after the site kept it, with the words\' version', async () => {
  const good = rig();
  assert.deepEqual(await give(good.storage, 'sensitive', good.options), {ok: true});
  assert.equal(agreed(good.storage, 'sensitive'), true);
  assert.equal(agreed(good.storage, 'store'), false, 'one yes is one yes');
  assert.deepEqual(good.calls, ['PUT /api/store/consent {"kind":"sensitive","version":2}']);
  for (const answer of ['offline', {status: 409, error: 'other words', version: 3}, {status: 404, error: 'not available'}]) {
    const bad = rig({PUT: answer});
    assert.equal((await give(bad.storage, 'sensitive', bad.options)).ok, false);
    assert.equal(agreed(bad.storage, 'sensitive'), false);
  }
});

test('taken back: gone here at once, told to the site until it confirms; taking back the store takes back both', async () => {
  const {storage, calls, options, answers} = rig();
  await give(storage, 'store', options);
  await give(storage, 'sensitive', options);
  answers.DELETE = 'offline';
  assert.deepEqual(await withdraw(storage, 'store', options), {ok: false});
  assert.equal(agreed(storage, 'store'), false);
  assert.equal(agreed(storage, 'sensitive'), false);
  answers.DELETE = {ok: true};
  assert.equal(await repeatWithdrawn(storage, options), true);
  const sent = calls.length;
  await repeatWithdrawn(storage, options);
  assert.equal(calls.length, sent, 'confirmed: not told again');
  assert.equal(calls.at(-1), 'DELETE /api/store/consent {"kind":"store"}');
});

test('the site\'s record is read back: a yes it holds counts here (another computer), one it no longer holds does not', async () => {
  const {storage, options, answers} = rig();
  answers.GET = site({store: {open: true, version: 1, agreed: true, agreedAt: AT}});
  assert.deepEqual((await consentState(storage, options)).store, {open: true, agreed: true});
  answers.GET = site();
  assert.deepEqual((await consentState(storage, options)).store, {open: true, agreed: false});
});

test('a take-back of the store the site has not confirmed stays a take-back of both, whatever a later read says', async () => {
  const {storage, calls, options, answers} = rig();
  await give(storage, 'store', options);
  await give(storage, 'sensitive', options);
  answers.DELETE = 'offline';
  await withdraw(storage, 'store', options);
  answers.GET = site({store: {open: true, version: 1, agreed: true, agreedAt: AT}, sensitive: {open: true, version: 2, agreed: true, agreedAt: AT}});   // the site never heard it
  await consentState(storage, options);
  assert.equal(agreed(storage, 'sensitive'), false);
  const puts = () => calls.filter(call => call.startsWith('PUT')).length, before = puts();
  assert.equal((await give(storage, 'sensitive', options)).ok, false, 'a new yes waits: the take-back still on its way would undo it at the site');
  assert.equal(puts(), before);
  answers.DELETE = {ok: true};
  assert.equal((await give(storage, 'sensitive', options)).ok, true, 'told first, then the new yes');
  assert.equal(agreed(storage, 'sensitive'), true);
});
