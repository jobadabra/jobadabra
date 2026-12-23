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
    return {me, config: withValues({}, values), allowed: mayAcceptConsents(withValues({}, values), me)};
  } finally { await app.close(); }
}

test('a server fill ticks consents only when the person\'s switch is on', async () => {
  const off = await asTheExtension(await batchWith({acceptConsents: false}));
  assert.equal(off.allowed, false);
  assert.equal(off.config.acceptConsents, false);
  assert.deepEqual(off.me.contact, {first_name: 'Ada'}, 'the switch is not one of the person\'s details on a form');
  for (const settings of [{}, {acceptConsents: true}]) {
    const on = await asTheExtension(await batchWith(settings));
    assert.equal(on.allowed, true);
    assert.equal(on.config.checkEligibility, true);
  }
});
