// The person's own Send in a Background form (liveSubmit) is held as a press, as Full automation's: one reserved attempt, an unconfirmed outcome is "check whether it went through", never refilled or sent again.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const URL = 'https://jobs.example.test/a13', SESSION = 's-a13', OWNER = 'hidden-browser';
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
function rig() {
  const sections = new Map(), events = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === URL ? {id: 'job-a13', url: URL, stage: 'Kit ready'} : null;
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let n = 0;
  const make = extra => createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${++n}`, ...extra});
  return {store: make(), events, withOwner: sendOwner => make({sendOwner})};
}
async function readyForm() {
  const r = rig(), config = {mode: 'fill', chosenAt: '2026-12-19T11:00:00Z'};
  await r.store.queue(URL, SESSION, 'fill', config);
  await r.store.claim(URL, SESSION, OWNER);
  assert.equal((await r.store.ready(URL, SESSION, OWNER, judged)).state, 'ready_for_review');
  return r;
}

test('the Send is held as a press before the click, with one reserved attempt', async () => {
  const r = await readyForm();
  let during = null;
  const result = await r.store.personPress(URL, SESSION, async () => { during = await r.store.read(URL); return {ok: true}; });
  assert.equal(result.ok, true);
  assert.equal(during.state, 'submitting', 'held as a press before the click: a crash mid-press is never refilled');
  const state = await r.store.read(URL);
  assert.equal(state.state, 'submitting');
  assert.ok(state.attempt && state.humanPressAt);
  assert.equal(r.events.filter(e => e.kind === 'Background submit reserved').length, 1);
});

test('no receipt: the unchanged page never hands it over as incomplete; the extension\'s unknown outcome holds it as "check whether it went through"', async () => {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  const reread = await r.store.ready(URL, SESSION, OWNER, {...judged, requiredComplete: false});
  assert.equal(reread.state, 'submitting', 'the form judge reading the unchanged form does not overwrite the press');
  const held = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.deepEqual([held.state, held.reason, !!held.attempt], ['needs_user_handoff', 'submission_outcome_unknown', true]);
});

test('a second Send is refused, and a relaunch holds it as unknown, never refilled', async () => {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  let pressedAgain = false;
  const again = await r.store.personPress(URL, SESSION, async () => { pressedAgain = true; return {ok: true}; });
  assert.equal(again.ok, false); assert.equal(pressedAgain, false, 'never pressed twice');
  const relaunch = await r.store.interrupted(URL, SESSION, {quit: true, kept: true});
  assert.deepEqual([relaunch.state, relaunch.reason], ['needs_user_handoff', 'submission_outcome_unknown'], 'not queued to be refilled');
  assert.equal(await r.store.endHandoff(URL, SESSION), null, '"Fill it again" cannot start it over');
  assert.equal((await r.store.restore(URL, SESSION)), null);
});

test('a press that never happened (the button was covered) puts the form back at Ready, with no attempt used', async () => {
  const r = await readyForm();
  const result = await r.store.personPress(URL, SESSION, async () => ({ok: false, why: 'covered'}));
  assert.deepEqual(result, {ok: false, why: 'covered'});
  const state = await r.store.read(URL);
  assert.deepEqual([state.state, state.attempt, state.humanPressAt], ['ready_for_review', undefined, undefined]);
  assert.equal(r.events.length, 0);
});

test('a confirmed outcome of the person\'s press is a receipt', async () => {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  const done = await r.store.humanReceipt(URL, SESSION, OWNER, NOW);
  assert.equal(done.state, 'receipt_confirmed');
});

test('after the Send the controller caches it as pressed, so the 3-minute sweep can say Verify outcome with no extension (Codex on #4938)', async () => {
  const {createBackgroundApplyController} = await import('../../../lib/background-apply-controller.js');
  const record = {id: 's1', url: URL, background: {state: 'ready_for_review'}, outcome: ''}, asked = [];
  for (const throws of [false, true]) {
    record.background = {state: 'ready_for_review'};
    const controller = createBackgroundApplyController({}, {
      store: {personPress: async (_u, _s, press) => press(), read: async () => ({session: 's1', mode: 'fill', state: 'submitting', attempt: 'a1'}),
        interrupted: async (url, session, options) => { asked.push([session, options.afterMs]); return null; }},
      browser: {start: async () => ({owner: 'o'})}, terminals: {list: () => [record], record: id => (id === 's1' ? record : null), report: () => {}, byUrl: () => null}, notify: () => {}});
    const pressed = controller.submitControl('s1', async () => { if (throws) throw new Error('lost'); return {ok: true}; });
    if (throws) await assert.rejects(pressed); else assert.deepEqual(await pressed, {ok: true});
    assert.equal(record.background.state, 'submitting', throws ? 'a press that may have clicked is cached too' : 'cached as pressed');
    await controller.sweepStalled();
  }
  assert.deepEqual(asked.map(([session]) => session), ['s1', 's1'], 'the sweep asks the store about it');
});

test('a press while their "No" waits on the site presses nothing and asks nothing again', async () => {
  const r = await readyForm();
  const store = r.withOwner({ask: async () => ({ok: false, why: 'sending'})});
  let pressed = false;
  assert.deepEqual(await store.personPress(URL, SESSION, async () => { pressed = true; return {ok: true}; }), {ok: false, why: 'sending'});
  assert.equal(pressed, false);
  assert.equal((await store.read(URL)).state, 'ready_for_review');
});
