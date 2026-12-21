// The owner's scenario of 18 Dec 2026 (via coordinator 27, "Only forward"), registered by journeys.test.js: "when I click for an application 'Send' which is in 'Ready to send' ... I expect it
// to stay there while it's being sent and then to move directly to 'Sent'/Applied. For now, it gets queued and goes back to 'Needs you' ... something from 'Ready to send' can move only forward."
// The real store and controller (no browser, no AI call): a Background form reaches Ready, its Submit press brings a new question, Continue filling fills it again, the employer confirms.
// At every step the Applying list puts it in Ready to send, until Sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillAgain} from '../lib/fill-again.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {pipelineStage} from '../renderer/pipeline-stage.js';
import {lineOf, nextStep, readyStep} from '../renderer/next-step.js';
import {readyCount, readyGroups} from '../renderer/ready-groups.js';
import {endSending, markSending, sending} from '../renderer/ready-sending.js';

const url = 'https://jobs.example.test/lakeside', NOW = Date.parse('2026-12-18T10:00:00Z');
const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, submitControl: 'Send', signature: 'page-1', botCheck: false};

function world({looking = async () => {}} = {}) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map();
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    if (entity === 'events' && method === 'add') return {id: 'e1', ...args};
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const records = new Map();
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null,
    report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', status: 'running', outcome: ''}), records.get(given.id))};
  let ids = 0;
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, uuid: () => `run${++ids}-xyz`, terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode: 'fill', chosenAt: 'c1'}), browser: {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, sessionsWithPage: async () => { await looking(store); return new Set(); }, wake: () => {}},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  // The window's view of a run: its record with the store's state as the controller words it (background-apply-controller.js cache).
  const row = async () => {
    const state = await store.read(url), item = [...records.values()].find(each => each.id === state.session);
    return {...item, background: {mode: state.mode, state: state.state, reason: state.reason || '', readyAt: state.readyAt || 0, readyToSendAt: state.readyToSendAt || 0, pending: state.pending}};
  };
  return {store, controller, records, row};
}
const stageOf = item => { const stage = pipelineStage(item), facts = {sending: sending(item.id), form: item.background}; return [stage, lineOf((stage === 'needs' ? nextStep : readyStep)(item, facts))]; };

// Why-changed: a new question after Send kept the form in Ready to send (18 Dec 2026) — owner, 21 Dec 2026, live: "IN ready to send should be only the button "Send"... No further action from the user."
test('scenario: Send on a form in Ready to send keeps it there; a new question moves it to Needs you, and answered it is Ready again, until Sent', async () => {
  const w = world();
  const first = await w.controller.enqueue([{url, title: 'Analyst', company: 'Lakeside Payments'}], 'fill');
  assert.equal(first.ok, true, first.error);
  const session = first.sessions[0];
  assert.equal((await w.store.claim(url, session, 'o1')).ok, true);
  assert.equal((await w.store.ready(url, session, 'o1', proof)).state, 'ready_for_review');
  let item = await w.row();
  assert.deepEqual(stageOf(item), ['ready', 'Filled. Only Send is left.'], 'filled and saved: Ready to send, only Submit left');
  assert.equal(readyCount(readyGroups([], [item])), 1);

  // The person presses Submit in its drawer (live-view-handlers.js liveSubmit): the row says Sending…, still in Ready to send.
  markSending(item.id, Date.now());   // clock: relative ready-sending.js sending() compares against its own real clock (2 min)
  assert.deepEqual(stageOf(item), ['ready', 'Sending…']);

  // The page answers with a new question: the check after the press hands the form back. Before the fix this went to Needs you.
  await w.store.ready(url, session, 'o1', {...proof, answer: 'needs_person', safe: false, signature: 'page-2'});
  item = await w.row();
  assert.equal(item.background.state, 'needs_user_handoff');
  assert.deepEqual(stageOf({...item, background: {...item.background, pending: ['What is your notice period?']}}), ['needs', '1 question: “What is your notice period?”'], 'something is left for the person: Needs you, the question named');
  assert.equal(item.background.readyToSendAt, 0, 'no longer ready, also while it is filled again');

  // Continue filling in its drawer fills it again (lib/fill-again.js): the app is at work on it, so it is under Filling.
  const again = await fillAgain(item, {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(again.ok, true, again.error);
  endSending(item.id);   // as the window does (pages/session-actions.js fillAgainSession): the same id goes on, so the earlier press must not say Sending… for the new form
  item = await w.row();
  assert.equal(item.id, session, 'the same application goes on');
  assert.equal(pipelineStage(item), 'filling', 'the app fills it again');
  assert.equal((await w.store.claim(url, item.id, 'o1')).ok, true);
  await w.store.ready(url, item.id, 'o1', {...proof, signature: 'page-3'});
  assert.deepEqual(stageOf(await w.row()), ['ready', 'Filled. Only Send is left.'], 'filled again: waiting for Submit in Ready to send');

  // The person presses Submit and the employer's page confirms it: Sent, the only way out.
  await w.store.humanReceipt(url, item.id, 'o1', NOW);
  assert.deepEqual(stageOf(await w.row())[0], 'sent');
});

// The store's side of the same rule (lib/background-apply-store.js ready): only a Background form is stamped (Full automation waiting to send by itself was never in Ready to send),
// and a restart that restores the run from its kept copy keeps the stamp.
test('the Ready stamp: a Background form only, kept through a restart\'s restore', async () => {
  const w = world(), first = await w.controller.enqueue([{url, title: 'Analyst', company: 'Lakeside Payments'}], 'fill');
  const session = first.sessions[0];
  await w.store.claim(url, session, 'o1');
  const stamp = (await w.store.ready(url, session, 'o1', proof)).readyToSendAt;
  assert.equal(typeof stamp, 'number');
  const back = await w.store.interrupted(url, session, {quit: true, kept: true});
  assert.deepEqual([back.state, back.readyToSendAt], ['queued', stamp], 'restored, still in Ready to send');
  const auto = world(), queued = await auto.store.queue(url, 'auto1', 'auto', {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'});
  await auto.store.claim(url, queued.session, 'o1');
  assert.equal((await auto.store.ready(url, queued.session, 'o1', proof)).readyToSendAt, undefined, 'Full automation waits to send by itself: never in Ready to send');
});

// Why (A91, seen live by the owner, 21 Dec 2026, 0.9.84): one Continue seconds after an update emptied a form that had 8 of 8 answers. The answers themselves: test/unit/main/continue-application.test.js.
test('scenario: the app restarts and brings a Ready form back while the person presses Continue: the same application goes on, and no second one starts', async () => {
  let restarting = false;
  const w = world({looking: async store => { if (restarting) { restarting = false; assert.equal((await store.restore(url, session)).state, 'queued', 'the restart queued it itself'); } }});
  const session = (await w.controller.enqueue([{url, title: 'Analyst', company: 'Lakeside'}], 'fill', {chosenAt: 'c1'})).sessions[0];
  assert.equal((await w.store.claim(url, session, 'o1')).ok, true);
  await w.store.ready(url, session, 'o1', proof);
  const item = await w.row();
  assert.equal(pipelineStage(item), 'ready');
  restarting = true;
  const pressed = await fillAgain(item, {controller: w.controller, read: next => w.store.read(next)});
  assert.deepEqual([pressed.ok, pressed.how, pressed.sessions, w.records.size], [true, 'running', [session], 1], pressed.error);
  const after = await w.row();
  assert.deepEqual([after.id, after.background.state, after.background.reason, pipelineStage(after)], [session, 'queued', '', 'ready'], 'still being brought back, in Ready to send (Reopening the saved form…)');
});
