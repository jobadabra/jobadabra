// Flow health on 0.9.63 (Windows, 17 Dec 2026), registered by journeys.test.js: a Background batch filled two forms and handed each back to the person after the form check (fields
// only they could answer). Flow health reported both as failed and the site's alert said "Apply in the background is broken in 0.9.63". Played here through the app's real session
// list and the real tracker: a filled form handed back is the person's turn; a form where nothing went in is still a failure.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApplyFlowWatch} from '../lib/apply-flow-watch.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {startFlowHealth} from '../lib/flow-health.js';
import * as terminals from '../lib/terminals.js';

test('scenario: a Background batch whose forms are handed back with fields left reads as the person\'s turn, not broken', async () => {
  const sent = [], timers = [];
  const setTimer = (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer = timer => { if (timer) timer.on = false; };
  terminals._reset();
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.63', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer, clearTimer});
  const watch = createApplyFlowWatch({setTimer, clearTimer});
  terminals.onChange(watch.session);
  try {
    const settled = () => new Promise(resolve => setImmediate(resolve));
    const state = (id, value, reason = '') => { terminals.record(id).background = {mode: 'fill', state: value, reason}; terminals.report(id, {event: 'note', message: 'step'}); };
    for (const id of ['ashby', 'greenhouse']) { terminals.startForm({id, url: `https://jobs.example.test/${id}`}); state(id, 'queued'); await settled(); state(id, 'filling'); }
    watch.form({id: 'ashby', total: 14, left: 1});
    state('ashby', 'needs_user_handoff', 'incomplete_or_uncertain');
    state('greenhouse', 'needs_user_handoff', 'incomplete_or_uncertain');
    watch.form({id: 'greenhouse', total: 11, left: 1});   // its report came after the hand-off
    for (const timer of timers.filter(item => item.on && item.ms <= 60_000)) { timer.on = false; timer.fn(); }
    const ends = sent.filter(item => item.flow === 'background' && item.act === 'end').map(item => item.outcome);
    assert.deepEqual(ends, ['handoff', 'handoff'], 'both are the person\'s turn: nothing for the alert to call broken');
  } finally { startFlowHealth(null); terminals.onChange(() => {}); terminals._reset(); }
});


test('scenario: a failed Show in a window leaves the filled form ready to retry', async () => {
  const url = 'https://jobs.example.test/window';
  const initial = {version: 1, session: 'held', owner: 'browser', mode: 'fill', state: 'ready_for_review'};
  let saved = initial, writes = 0;
  const store = createBackgroundApplyStore({}, {call: async (storage, entity, method, args) => {
    if (method === 'get') return {id: 'job', url};
    if (method === 'section') return JSON.stringify(saved);
    if (method === 'set_section') { saved = JSON.parse(args.markdown); writes++; return; }
    assert.fail(`unexpected store action ${method}`);
  }});
  const args = [url, 'held', 'browser', 'opened_in_window'];
  const failed = await store.handoff(...args, async () => false);
  assert.equal(failed.ok, false);
  assert.deepEqual(await store.read(url), initial);
  assert.equal(writes, 0);

  await store.handoff(...args, async () => true);
  assert.equal((await store.read(url)).reason, 'opened_in_window');
  assert.equal(writes, 1);

  saved = {...initial, state: 'submitting', attempt: 'fixture'};
  const pressed = await store.handoff(...args, async () => assert.fail('a pending submit cannot be transferred'));
  assert.equal(pressed.ok, false);
  assert.equal((await store.read(url)).attempt, 'fixture');
  assert.equal(writes, 1);
});
