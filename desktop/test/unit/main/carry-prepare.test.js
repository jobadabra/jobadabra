// Guard: privacy — without the person's yes to preparing, the facts about them must never be written to the account; with it, our server must get them.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {carryPrepare} from '../../../lib/store/carry-prepare.js';

test('the facts reach the account only with the yes to preparing', async () => {
  const rows = new Map();
  const call = async (storage, entity, method, args) => (method === 'get' ? rows.get(args.id) ?? null : void rows.set(args.id, args.data));
  const build = async () => ({version: 1, madeAt: new Date().toISOString(), contact: {name: 'Ada Example'}});   // clock: relative to this run: it only has to differ between two builds
  for (const answer of [{ok: false, status: 404}, {ok: true, version: 1, agreed: false}]) {
    assert.equal(await carryPrepare({}, {call, build, ask: async () => answer}), false);
  }
  assert.equal(rows.size, 0);
  const ask = async () => ({ok: true, version: 1, agreed: true});
  assert.equal(await carryPrepare({}, {call, build, ask}), true);
  assert.equal(rows.get('prepare_inputs').contact.name, 'Ada Example');
  assert.equal(await carryPrepare({}, {call, build, ask}), false, 'the same facts are not written again');
});
