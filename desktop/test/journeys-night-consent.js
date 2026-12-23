// Scenario (23 Dec 2026): the person switched "Consent boxes" off, and a fill on our servers still got the default (on), so it would tick every consent for them.
// Guard: safety — the switch goes with the batch, and the night's stand-in answers the extension with it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildBatch} from '../lib/ready-batch.js';
import {createStandIn} from '../ready-fill/stand-in.mjs';
import {mayAcceptConsents, readFillSettings, withValues} from '../../extension/fill-settings.js';

const URL_ = 'https://boards.example.com/a/1';
const batchWith = async settings => (await buildBatch([{code: 'j1', url: URL_, title: 'SRE', company: 'Acme'}], {store: {findJob: async () => ({id: 'x'}), kit: async () => ({answers: []})},
  me: async () => ({contact: {first_name: 'Ada'}, resume: {data: 'Q1ZC'}}), facts: async () => ({}), settings: () => settings})).batch;

// What the extension in the night's browser would do with what the stand-in tells it.
async function asTheExtension(batch) {
  const app = await createStandIn(batch);
  const call = async (path, init = {}) => (await fetch(`http://127.0.0.1:${app.port}${path}`, init)).json();
  try {
    const me = await call(`/extension/me?url=${encodeURIComponent(URL_)}`);
    const values = await readFillSettings({storage: {get: async () => ({}), remove: async () => {}}, ask: call});
    app.reset(URL_);   // the same form filled again later (Fill again on a held form): the same answer
    const later = mayAcceptConsents(withValues({}, await readFillSettings({storage: {get: async () => ({}), remove: async () => {}}, ask: call})), await call(`/extension/me?url=${encodeURIComponent(URL_)}`));
    return {me, later, config: withValues({}, values), allowed: mayAcceptConsents(withValues({}, values), me)};
  } finally { await app.close(); }
}

test('a server fill ticks consents only when the person\'s switch is on', async () => {
  const off = await asTheExtension(await batchWith({acceptConsents: false}));
  assert.equal(off.allowed, false);
  assert.equal(off.config.acceptConsents, false);
  assert.deepEqual(off.me.contact, {first_name: 'Ada'}, 'the switch is not one of the person\'s details on a form');
  assert.equal(off.later, false);
  for (const settings of [{}, {acceptConsents: true}]) {
    const on = await asTheExtension(await batchWith(settings));
    assert.equal(on.allowed, true);
    assert.equal(on.me.acceptConsents, true);   // said outright: a reader may take a missing value as "the person decides"
    assert.equal(on.later, true);
    assert.equal(on.config.checkEligibility, true);
  }
});

test('a batch that does not say (an older app, settings that cannot be read, a damaged value) leaves every consent to the person', async () => {
  const unread = await batchWith(null);
  const older = {...await batchWith({}), contact: {first_name: 'Ada'}}, damaged = {...older, contact: {first_name: 'Ada', acceptConsents: 'yes'}};
  for (const batch of [unread, older, damaged, {jobs: older.jobs}]) {
    const got = await asTheExtension(batch);
    assert.equal(got.allowed, false);
    assert.equal(got.later, false);
    assert.equal(got.config.acceptConsents, false);
  }
});
