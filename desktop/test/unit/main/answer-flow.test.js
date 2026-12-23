// A person's answer into a form is one flow: a Use the page took is ok, one it refused is failed with "refused" (A122), a page that is gone or not held is a handoff; the answer and a throw pass on untouched (lib/answer-flow.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {trackHeld, trackUse} from '../../../lib/answer-flow.js';

function rig() {
  const sent = [], files = new Map();
  startFlowHealth({storage: {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text)}, version: '0.9.90', record: (kind, fields) => sent.push(fields), track: () => {}, enabled: () => true});
  return () => sent.filter(fields => fields.act === 'end').map(({route, outcome, reason}) => [route, outcome, reason || '']);
}

test('Use: filled is ok, a field the page did not take is failed "refused", no tab to ask is a handoff, and the word passes on', async t => {
  const ended = rig();
  t.after(() => startFlowHealth(null));
  const words = [];
  for (const word of ['filled', 'timeout', 'unavailable']) words.push(await trackUse(async () => word));
  assert.deepEqual(words, ['filled', 'timeout', 'unavailable']);
  assert.deepEqual(ended(), [['use', 'ok', ''], ['use', 'failed', 'refused'], ['use', 'handoff', 'unavailable']]);
});

test('Continue filling: taken is ok, a page gone is a handoff, a field refused is "refused", any other failure is "failed"; a throw is failed and goes on', async t => {
  const ended = rig();
  t.after(() => startFlowHealth(null));
  const answers = [{ok: true, written: [{ok: true}]}, {ok: false, gone: true}, {ok: false, written: [{ok: true}, {ok: false}]}, {ok: false, error: 'the browser did not answer'}];
  for (const answer of answers) assert.equal(await trackHeld(async () => answer), answer);
  await assert.rejects(trackHeld(async () => { throw new Error('boom'); }), /boom/);
  assert.deepEqual(ended(), [['held', 'ok', ''], ['held', 'handoff', 'gone'], ['held', 'failed', 'refused'], ['held', 'failed', 'failed'], ['held', 'failed', 'failed']]);
});

// A256 (23 Dec 2026): the owner's alert said "save: refused" and could not name why the page did not take the answer. A fixed code, never a question or an answer.
test('A256 a refused held answer says which way it was refused, as a fixed code', async t => {
  const ended = rig();
  t.after(() => startFlowHealth(null));
  for (const written of [[{ok: false, found: false}], [{ok: false, found: true, armed: true}], [{ok: false, found: true, armed: false}]]) await trackHeld(async () => ({ok: false, written}));
  assert.deepEqual(ended().map(each => each[2]), ['not-found', 'menu-armed', 'not-taken']);
});
