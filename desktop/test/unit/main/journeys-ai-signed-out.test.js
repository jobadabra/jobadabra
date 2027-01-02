// A background application whose AI is signed out: nothing new is started, the one at work ends at once, and the queue goes on by itself (lib/ai-hold.js).
// Why (2 Jan 2027, a real person's batch: "no answer", "not signed in", six forms standing at "Filling" for hours): every queued job opened against the same signed-out AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAiHold} from '../../../lib/ai-hold.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {finishedHandoff} from '../../../lib/background-apply-store.js';

const job = (session, state) => ({version: 1, session, mode: 'fill', chosenAt: 'c1', state, owner: 'o1'});
const rig = (states, {login = 'signed-out', now = () => Date.now(), at = new Date().toISOString()} = {}) => {
  const settings = {aiEngine: 'codex', aiPaused: {engine: 'codex', reason: 'signedOut', at}}, asked = [], said = {login};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: () => '', path: name => name};
  const item = id => ({id, url: `https://jobs.example.test/${id}`, background: {}, outcome: ''}), handed = [], records = new Map(Object.keys(states).map(id => [id, item(id)]));
  const controller = createBackgroundApplyController(storage, {
    store: {read: async address => states[address.split('/').pop()],
      claim: async (_address, session) => ({ok: true, state: Object.assign(states[session], {state: 'preflight', owner: 'o1'})}),
      handoff: async (_address, session, _owner, reason) => { handed.push(`${session}:${reason}`); return Object.assign(states[session], {state: 'needs_user_handoff', manualOverride: true, reason}); }},
    browser: {start: async () => ({owner: 'o1'}), wake: async () => true},
    terminals: {list: () => [...records.values()], record: id => records.get(id) || null, report: () => {}},
    keeper: {launch: async ({session}) => ({session}), settle: () => {}, has: () => false},
    aiHold: createAiHold(storage, {probe: async engine => { asked.push(engine); return said.login; }, now}),
    config: () => ({mode: 'fill', chosenAt: 'c1'}), token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  const poll = async () => { const answer = await controller.handle({action: 'poll', owner: 'o1'}); await new Promise(resolve => setImmediate(resolve)); return answer; };
  const started = answer => answer.jobs.map(each => each.session);
  return {controller, settings, states, records, handed, asked, said, poll, started};
};
const three = () => ({a: job('a', 'queued'), b: job('b', 'queued'), c: job('c', 'queued')});

test('scenario: three jobs waiting for one signed-out AI: none starts, none is lost or sent, and all go on once it is signed in again', async () => {
  let clock = Date.now();
  const control = rig(three(), {now: () => clock});
  assert.deepEqual(control.started(await control.poll()), []);
  assert.deepEqual(Object.values(control.states).map(each => each.state), ['queued', 'queued', 'queued']);
  assert.ok([...control.records.values()].every(each => each.background.waitsForSlot), 'their rows say Queued');
  assert.deepEqual(control.handed, []);
  clock += 2 * 3600_000;
  assert.deepEqual(control.started(await control.poll()), [], 'still signed out after the hour: still held');
  control.said.login = 'signed-in';
  clock += 10 * 60_000;
  await control.poll();   // this look finds the sign-in
  assert.equal(control.settings.aiPaused, null);
  assert.deepEqual(control.started(await control.poll()).sort(), ['a', 'b', 'c']);
  assert.deepEqual(control.handed, []);
});

test('another AI chosen: the queue goes on at once', async () => {
  const control = rig(three());
  assert.deepEqual(control.started(await control.poll()), []);
  control.settings.aiEngine = 'cli';
  assert.deepEqual(control.started(await control.poll()).sort(), ['a', 'b', 'c']);
});

test('the job at work ends at once, is not marked as sent and can be applied again; only a sign-out does that', async () => {
  const control = rig({a: job('a', 'filling'), q: job('q', 'queued')});
  await control.poll();
  assert.equal(await control.controller.deadEnd({session: 'q', why: 'ai_stopped'}), null, 'a waiting job keeps waiting');
  assert.equal((await control.controller.deadEnd({session: 'a', why: 'ai_stopped'}))?.reason, 'ai_stopped');
  assert.deepEqual(control.handed, ['a:ai_stopped']);
  assert.equal(finishedHandoff(control.states.a), true);
  control.states.a = job('a', 'filling');
  control.settings.aiPaused = {engine: 'codex', reason: 'credits', at: new Date().toISOString()};
  assert.equal(await control.controller.deadEnd({session: 'a', why: 'ai_stopped'}), null, 'other stops are left as they were');
});

test('a program that cannot say whether it is signed in holds the queue for the usual hour, not for ever', async () => {
  let clock = Date.now();
  const control = rig(three(), {login: 'unknown', now: () => clock});
  assert.deepEqual(control.started(await control.poll()), []);
  clock += 2 * 3600_000;
  assert.deepEqual(control.started(await control.poll()).sort(), ['a', 'b', 'c']);
});
