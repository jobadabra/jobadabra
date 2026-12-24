// The store calls of the background applications: the person's job goes first, and a fill's own steps do not read back what this app just wrote. A press always reads the store.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CALLS, createStoreLane, KNOWN_MS} from '../../../lib/background-apply-lane.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const NOW = Date.parse('2026-12-21T13:30:00Z'), URL_1 = 'https://jobs.example.test/1';
const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, pageCurrent: true, factsOnly: true, submitControl: 'Send', botCheck: false, signature: 'x'};

test('the job the person is at goes before the ones that wait, and never waits behind three slow calls', async () => {
  const lane = createStoreLane({now: () => NOW}), order = [], ends = [];
  const ask = url => lane.run({url}, () => { order.push(url); return new Promise(done => ends.push(done)); });
  for (const url of ['a', 'b', 'c', 'd', 'e']) ask(url);
  await flush();
  assert.deepEqual(order, ['a', 'b', 'c'], `${CALLS} at once`);
  lane.front('e');   // the person opened it while it waited
  await flush();
  assert.deepEqual(order, ['a', 'b', 'c', 'e'], 'theirs starts beside the three');
  ends[0](); await flush();
  assert.deepEqual(order, ['a', 'b', 'c', 'e'], 'the extra place is only theirs');
  ends[1](); await flush();
  assert.deepEqual(order, ['a', 'b', 'c', 'e', 'd']);
});

function rig(state) {
  let kept = JSON.stringify({version: 1, continues: 1, session: 's1', mode: 'fill', state: 'queued', owner: '', manualOverride: false, chosenAt: 'x', queuedAt: NOW - 1000, ...state}), failing = false, at = NOW;
  const calls = [];
  const call = async (_s, entity, method, args) => {
    calls.push(`${entity}.${method}`);
    if (method === 'get') return {id: 'a1', url: args.url, stage: 'Kit ready'};
    if (method === 'section') return kept;
    if (method === 'set_section') { if (failing) throw new Error('Notion is busy'); kept = args.markdown; return null; }
    return entity === 'events' && method === 'list' ? [] : null;
  };
  const store = createBackgroundApplyStore({}, {call, now: () => at, realNow: () => at, uuid: () => 'attempt-1', log: () => {}});
  return {store, calls, saved: () => JSON.parse(kept), set: next => { kept = JSON.stringify({...JSON.parse(kept), ...next}); }, fail: on => { failing = on; }, later: ms => { at += ms; }, took: () => calls.splice(0)};
}

test('a fill: one read when it starts, then only its writes', async () => {
  const {store, took} = rig();
  await store.claim(URL_1, 's1', 'b');
  assert.deepEqual(took(), ['applications.get', 'applications.section', 'applications.set_section']);
  await store.checkpoint(URL_1, 's1', 'b', {...proof, step: 'middle'});
  await store.ready(URL_1, 's1', 'b', proof);
  assert.deepEqual(took(), ['applications.set_section', 'applications.set_section'], 'was 6 calls');
});

test('a run cancelled on another computer while it waited in line is not taken', async () => {
  const {store, set} = rig();
  await store.read(URL_1);   // this app knows it as queued
  set({state: 'needs_user_handoff', manualOverride: true, reason: 'cancelled'});
  assert.equal((await store.claim(URL_1, 's1', 'b')).why, 'handed-over');
});

test("the person's Send reads the store before it presses, and its confirmation is one write", async () => {
  const {store, took} = rig();
  await store.claim(URL_1, 's1', 'b'); await store.ready(URL_1, 's1', 'b', proof); took();
  let pressed = 0;
  assert.equal((await store.personPress(URL_1, 's1', async () => { pressed++; return {ok: true}; })).ok, true);
  // The state is read from the store before the press; the job's record (its id never changes) is the one this app already looked up (A298 follow-up, 24 Dec 2026).
  assert.deepEqual(took().slice(0, 1), ['applications.section']);
  assert.equal((await store.receipt(URL_1, 's1', 'attempt-1', true)).state, 'receipt_confirmed');
  assert.deepEqual(took().filter(call => call !== 'events.add'), ['applications.set_section'], 'the reservation is written beside the chain (send-at-once.test.js)');
  const other = rig();
  await other.store.claim(URL_1, 's1', 'b'); await other.store.ready(URL_1, 's1', 'b', proof);
  other.set({state: 'needs_user_handoff', manualOverride: true, reason: 'stopped'});   // changed in the store by something else
  assert.deepEqual(await other.store.personPress(URL_1, 's1', async () => { pressed++; return {ok: true}; }), {ok: false, why: 'not_ready'}, 'what the app remembers never lets a press through');
  assert.equal(pressed, 1);
});

test('Full automation reads the store at every step and again at its press', async () => {
  const {store, took} = rig({mode: 'auto', autoConfirmedAt: 'x'});
  await store.claim(URL_1, 's1', 'b'); took();
  await store.checkpoint(URL_1, 's1', 'b', {...proof, step: 'middle'});
  assert.deepEqual(took(), ['applications.get', 'applications.section', 'applications.set_section']);
  await store.ready(URL_1, 's1', 'b', proof);
  assert.deepEqual(took(), ['applications.get', 'applications.section', 'applications.set_section']);
  await store.reserve(URL_1, 's1', 'b', proof, {auto: {waitMin: 0}});
  assert.deepEqual(took().slice(0, 2), ['applications.get', 'applications.section']);
});

test('a write that failed is not remembered, and what is remembered grows old', async () => {
  const {store, took, fail, later} = rig();
  await store.claim(URL_1, 's1', 'b'); took();
  fail(true);
  await assert.rejects(store.checkpoint(URL_1, 's1', 'b', {...proof, step: 'middle'}));
  fail(false); took();
  assert.equal((await store.checkpoint(URL_1, 's1', 'b', {...proof, step: 'middle'})).state, 'filling');
  assert.deepEqual(took(), ['applications.get', 'applications.section', 'applications.set_section'], 'read again after the failure');
  later(KNOWN_MS + 1);
  await store.ready(URL_1, 's1', 'b', proof);
  assert.deepEqual(took(), ['applications.get', 'applications.section', 'applications.set_section']);
});
