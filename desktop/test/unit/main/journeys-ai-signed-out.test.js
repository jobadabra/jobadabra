// A background application whose AI is signed out: nothing new is started, the one at work ends at once, and the queue goes on by itself (lib/ai-hold.js).
// Why (2 Jan 2027, a real person's batch: "no answer", "not signed in", six forms standing at "Filling" for hours): every queued job opened against the same signed-out AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAiHold} from '../../../lib/ai-hold.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {finishedHandoff} from '../../../lib/background-apply-store.js';
import {createAnnounce} from '../../../lib/background-announce.js';
import {checkEnd} from '../../../lib/check-resume.js';
import {wasReady} from '../../../renderer/ready-groups.js';

const NOW = Date.now();   // clock: relative — one moment for the file: every age below is counted from it
const job = (session, state) => ({version: 1, session, mode: 'fill', chosenAt: 'c1', state, owner: 'o1'});
const rig = (states, {login = 'signed-out', now = () => NOW, at = new Date(NOW).toISOString()} = {}) => {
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
  let clock = NOW;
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
  control.settings.aiPaused = {engine: 'codex', reason: 'credits', at: new Date(NOW).toISOString()};
  assert.equal(await control.controller.deadEnd({session: 'a', why: 'ai_stopped'}), null, 'other stops are left as they were');
});

test('a program that cannot say whether it is signed in holds the queue for the usual hour, not for ever', async () => {
  let clock = NOW;
  const control = rig(three(), {login: 'unknown', now: () => clock});
  assert.deepEqual(control.started(await control.poll()), []);
  clock += 2 * 3600_000;
  assert.deepEqual(control.started(await control.poll()).sort(), ['a', 'b', 'c']);
});

// The cases the review found before the first upload (2 Jan 2027).
const settle = () => new Promise(resolve => setImmediate(resolve));
const holdOver = (probe, {at = new Date(NOW).toISOString(), engine = 'codex'} = {}) => {
  const settings = {aiEngine: engine, aiPaused: {engine, reason: 'signedOut', at}};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: () => '', path: name => name};
  return {settings, hold: createAiHold(storage, {probe, now: () => NOW})};
};

test('scenario: a look that began before a newer sign-out does not clear it', async () => {
  let answer;
  const {settings, hold} = holdOver(() => new Promise(resolve => { answer = resolve; }));
  assert.equal(hold.holds(), true);
  settings.aiPaused = {engine: 'codex', reason: 'signedOut', at: new Date(NOW + 1000).toISOString()};
  answer('signed-in');
  await settle();
  assert.equal(settings.aiPaused?.reason, 'signedOut');
});

test('scenario: after a restart an old sign-out holds the queue until the first look answers', async () => {
  let answer, back = 0;
  const {hold} = holdOver(() => new Promise(resolve => { answer = resolve; }), {at: new Date(NOW - 2 * 60 * 60 * 1000).toISOString()});
  assert.equal(hold.holds(() => back++), true, 'nothing starts before the program has answered');
  answer('unknown');
  await settle();
  assert.equal(hold.holds(), false, 'it cannot say: only the usual hour holds');
  assert.equal(back, 1, 'the queue is woken');
});

test('scenario: a look that fails after "signed out" does not hold the queue for good', async () => {
  let clock = NOW, calls = 0;
  const settings = {aiEngine: 'codex', aiPaused: {engine: 'codex', reason: 'signedOut', at: new Date(clock).toISOString()}};
  const hold = createAiHold({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)},
    {probe: async () => { if (calls++) throw new Error('no answer'); return 'signed-out'; }, now: () => clock});
  hold.holds(); await settle();
  clock += 2 * 60 * 60 * 1000;
  hold.holds(); await settle();
  assert.equal(hold.holds(), false);
});

test('scenario: a ready form whose refill finds the AI signed out leaves Ready to send', () => {
  assert.equal(wasReady({readyToSendAt: 1, state: 'needs_user_handoff', reason: 'ai_stopped'}), false);
  assert.equal(wasReady({readyToSendAt: 1, state: 'needs_user_handoff', reason: 'review_requested'}), true);
});

test('scenario: after a solved check a signed-out AI is a filling that did not go on, and the notice names the AI', () => {
  assert.deepEqual(checkEnd({state: 'needs_user_handoff', reason: 'ai_stopped', check: {solved: true}}), ['failed', 'ai-stopped', 'solved']);
  const said = [];
  createAnnounce((...args) => said.push(args)).announce({id: 'a', url: 'https://jobs.example.test/a', background: {}}, 'ai_stopped', {});
  assert.match(String(said[0][1]), /The AI cannot answer/);
});

test('scenario: an old "signed in" answer says nothing about a later sign-out: it holds until its own look answers', async () => {
  let clock = NOW, answer;
  const settings = {aiEngine: 'codex', aiPaused: {engine: 'codex', reason: 'signedOut', at: new Date(clock).toISOString()}};
  const hold = createAiHold({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)}, {probe: () => new Promise(resolve => { answer = resolve; }), now: () => clock});
  hold.holds(); answer('signed-in'); await settle();
  assert.equal(settings.aiPaused, null);
  settings.aiPaused = {engine: 'codex', reason: 'signedOut', at: new Date(clock + 1000).toISOString()};
  clock += 2 * 60 * 60 * 1000;
  assert.equal(hold.holds(), true);
});
