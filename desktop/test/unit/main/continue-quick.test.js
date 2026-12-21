// Guard: safety — Continue goes by the run in memory only to choose its way (A60): the store's own state decides whether the form comes back, in which mode, and every refusal and fresh start.
// Why (21 Dec 2026, seen live): nine store calls in a row, ~21 s, from the press to the form. Conditions agreed with fa the same day. The real store, controller, keeper and kept file; engine and browser are stand-ins.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {fillAgain} from '../../../lib/fill-again.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const url = 'https://jobs.example.test/analyst', NOW = Date.parse('2026-12-21T10:00:00Z');
const HELD = {version: 1, session: 's1', owner: 'o1', mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', continues: 1, manualOverride: true, state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'};

/** One held form the app knows (`known`, read once by a poll), then `stored` written behind its back: another computer, or an answer the memory did not hear. */
async function world(known, stored = known, {open = false, reserved = false, stage = 'Kit ready'} = {}) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['Background Apply', JSON.stringify({...HELD, ...known})]]), calls = [];
  let down = false;
  const call = async (_storage, entity, method, args) => {
    calls.push(`${entity}.${method}`);
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return null; }
    if (down) throw new Error('the store does not answer');
    if (entity === 'events') return method === 'list' ? (reserved && args.kind === 'Background submit reserved' ? [{app_id: 'app', kind: args.kind}] : []) : args;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const closed = [], pages = new Set(open ? ['s1'] : []), fields = [{id: 'a', name: 'a', type: 'text', label: 'A', value: 'x'}];
  const records = new Map([['s1', {id: 's1', url, title: 'Analyst', company: 'Example Co', kind: 'form', outcome: '', startedAt: '2026-12-21T09:59:59Z', background: {mode: 'auto', state: HELD.state, reason: HELD.reason, manualOverride: true, ...known}}]]);
  const terminals = {list: () => [...records.values()], byUrl: () => [...records.values()].pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'quick-')), {now: () => NOW});
  kept.save('s1', url, {url: sessionTabUrl(url, 's1'), storage: {cookies: []}, snapshot: {fields, files: []}});
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, terminals, keeper: createFormKeeper({kept, page: async id => (pages.has(id) ? 'ws://page' : null), read: async () => ({url: sessionTabUrl(url, 's1'), storage: {cookies: []}, snapshot: {fields, files: []}}), send: async () => {}}), uuid: () => 'new1-xyz', started: NOW - 2000, now: () => NOW, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode: 'fill', chosenAt: 'c9'}), browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: () => {}, closeSession: async id => { closed.push(id); return pages.delete(id); }, sessionsWithPage: async () => new Set(pages)}, reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  await controller.handle({action: 'poll', owner: 'o1'});
  sections.set('Background Apply', JSON.stringify({...HELD, ...stored}));
  Object.assign(app, {stage});
  calls.length = 0;
  return {calls, breakStore: () => { down = true; }, closed, controller, store, state: () => JSON.parse(sections.get('Background Apply')), press: () => fillAgain(records.get('s1'), {controller, read: job => store.read(job)})};
}

test('Continue on a kept form the app knows asks the store four times before it answers, seven until the browser has the job; nine before', async () => {
  const w = await world({}), result = await w.press();
  assert.deepEqual([result.ok, result.how, w.state().state, w.state().mode], [true, 'kept', 'queued', 'auto'], result.error);
  assert.deepEqual([...w.calls].sort(), ['applications.get', 'applications.section', 'applications.set_section', 'events.list']);
  const polled = await w.controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual([polled.jobs.map(job => job.session), w.calls.length], [['s1'], 7]);
});

test('the memory says Full automation, the store says a bot check: the form comes back in Background', async () => {
  const w = await world({}, {reason: 'bot_check_unknown'}), result = await w.press();
  assert.deepEqual([result.ok, result.mode, w.state().mode, w.state().autoConfirmedAt], [true, 'fill', 'fill', '']);
});

test('the store alone refuses: pressed meanwhile, or cancelled on another computer, the kept form does not come back', async () => {
  const pressed = await world({}, {reason: 'submission_outcome_unknown', attempt: 'x', submittedAt: 5}), refused = await pressed.press();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /already pressed/);
  assert.equal(pressed.state().state, 'needs_user_handoff');
  const cancelled = await world({}, {reason: 'cancelled'}), fresh = await cancelled.press();
  assert.deepEqual([fresh.ok, fresh.how, cancelled.state().session !== 's1'], [true, 'fresh', true], fresh.error);
});

// Codex review on #5057: that page is what the person needs to see whether it was sent.
test('a page still open is never closed on memory alone: pressed meanwhile, it stays; still refillable, it is read and closed as before', async () => {
  const pressed = await world({}, {reason: 'submission_outcome_unknown', attempt: 'x', submittedAt: 5}, {open: true}), refused = await pressed.press();
  assert.deepEqual([refused.ok, pressed.closed], [false, []]);
  assert.match(refused.error, /already pressed/);
  // Every other reason the store has to say no, in the same order: asked first, nothing closed.
  for (const [why, stored, options] of [['being sent now', {state: 'submitting', manualOverride: false, reason: '', attempt: 'x', submittedAt: 5}, {}], ['a reserved press', {}, {reserved: true}], ['held by our servers', {state: 'cloud', manualOverride: false, reason: '', cloudAt: 5}, {}],
    ['already applied', {}, {stage: 'Applied'}], ['taken to their own browser', {reason: 'opened_in_browser'}, {}]]) {
    const w = await world({}, stored, {open: true, ...options}), before = w.state(), answer = await w.press();
    assert.deepEqual([w.closed, w.state().state, w.state().session, w.state().attempt], [[], before.state, 's1', before.attempt], `${why}: the page stays, in the same run`);
    if (before.manualOverride) assert.equal(answer.ok, false, why);   // a live run (being sent, at our servers) answers as already under way: nothing new starts
  }
  const silent = await world({}, {}, {open: true});
  silent.breakStore();
  assert.deepEqual([(await silent.press()).ok, silent.closed], [false, []], 'a store that does not answer');
  const held = await world({}, {}, {open: true}), result = await held.press();
  assert.deepEqual([result.ok, result.how, held.closed], [true, 'kept', ['s1']], result.error);
});

test('a refusal never rests on memory: "It was not sent" answered elsewhere lets the job be filled again', async () => {
  const w = await world({reason: 'submission_outcome_unknown', attempt: 'x', submittedAt: 5}, {reason: 'not_sent', attempt: 'x', submittedAt: 5, notSentAt: 6, mode: 'fill'}), result = await w.press();
  assert.equal(result.ok, true, result.error);
  assert.equal(w.state().mode, 'fill');
});

test('"It was not sent" reaches the app\'s own memory too', async () => {
  const w = await world({reason: 'submission_outcome_unknown', attempt: 'x', submittedAt: 5});
  assert.equal(w.controller.heldParts.lastRun('s1').reason, 'submission_outcome_unknown');
  assert.equal(await w.controller.notSent(url), true);
  assert.equal(w.controller.heldParts.lastRun('s1').reason, 'not_sent');
});
