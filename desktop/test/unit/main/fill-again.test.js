// Fill it again (lib/fill-again.js): a background application whose form page is gone is filled again and waits at Ready for the person's own Submit; nothing is pressed.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)";
// via coordinator 27: a Full automation job filled again "stops at Ready for the person's Submit and never sends by itself").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillAgain} from '../../../lib/fill-again.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const url = 'https://jobs.example.test/analyst';
const NOW = Date.parse('2026-12-18T10:00:00Z');
const item = (background = {state: 'needs_user_handoff', reason: 'app_closed'}) => ({id: 'old', url, title: 'Analyst', company: 'Example Co', location: 'Geneva', workMode: 'Hybrid', background});
const fake = calls => ({
  stopOne: async id => { calls.push(['stop', id]); return {ok: true}; },
  enqueue: async (jobs, mode, batch, eligibility) => { calls.push(['enqueue', jobs, mode, batch, eligibility]); return {ok: true, sessions: ['s2']}; },
});

// The real store and controller (as apply-again-in-chrome.test.js builds them); Settings itself is a confirmed Full automation, the worst case.
function world(stored) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['Background Apply', JSON.stringify({version: 1, session: 'old', owner: 'o1', manualOverride: true, ...stored})]]);
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const records = new Map([['old', {...item({mode: stored.mode, state: stored.state, reason: stored.reason, manualOverride: true}), kind: 'form', outcome: '', startedAt: '2026-12-17T10:00:00Z'}]]);
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id),
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, uuid: () => 'new1-xyz', terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'}), browser: {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, wake: () => {}},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {store, controller, sections, records};
}

test('a Full automation job filled again is queued as Background automation, without its Full automation stamp, and stops at Ready: no countdown, no press', async () => {
  const w = world({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', linkedinConfirmedAt: 'l1', state: 'needs_user_handoff', reason: 'app_closed'});
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(result.ok, true, result.error);
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.mode, queued.state, queued.autoConfirmedAt, queued.linkedinConfirmedAt], ['fill', 'queued', undefined, undefined]);
  // The fill runs, and the form judge says the page is ready: a fill run waits for the person, it never counts down to a press.
  assert.equal((await w.store.claim(url, queued.session, 'o1')).ok, true);
  const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, submitControl: 'Send', signature: 'sig'};
  const ready = await w.store.ready(url, queued.session, 'o1', proof);
  assert.equal(ready.state, 'ready_for_review', 'not waiting_to_submit');
  const press = await w.store.reserve(url, queued.session, 'o1', proof, {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'});
  assert.equal(press.submit, false, 'the Submit gate refuses: only the person sends it');
});

test('the old run is handed over first, then the job is queued once, with its own choice stamp and eligibility', async () => {
  const calls = [];
  const result = await fillAgain(item(), {controller: fake(calls), read: async () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', allowIneligible: true, state: 'needs_user_handoff', reason: 'app_closed'})});
  assert.deepEqual(result, {ok: true, sessions: ['s2']});
  assert.deepEqual(calls, [['stop', 'old'], ['enqueue', [{url, title: 'Analyst', company: 'Example Co', location: 'Geneva', workMode: 'Hybrid'}], 'fill', {chosenAt: 'c1'}, {allowIneligible: true}]]);
});

test('a pressed Submit with no confirmation, a gone session or an unreadable run changes nothing', async () => {
  for (const [given, stored, words] of [
    [item({state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}), {mode: 'fill'}, /already pressed/],
    [item(), {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, /already pressed/],
    [null, {mode: 'fill'}, /no longer in the list/],
    [item(), null, /could not be read/],
  ]) {
    const calls = [];
    const result = await fillAgain(given, {controller: fake(calls), read: async () => stored});
    assert.equal(result.ok, false);
    assert.match(result.error, words);
    assert.deepEqual(calls, [], 'nothing stopped, nothing queued');
  }
});

// Coordinator 27, 18 Dec 2026 (live, a form the check handed to the person with one question left): "Fill it again" said nothing and started nothing, because the held hand-off still
// answered the store's queue as the live run (stopOne skips a run already handed over). It is ended first ('stopped'), so a new run starts; still nothing is pressed.
test('a form handed to the person before the press is filled again in a new run', async () => {
  const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'});
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(result.ok, true, result.error);
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.state, queued.mode, queued.session !== 'old'], ['queued', 'fill', true], 'a new run, queued to fill');
});

test('a run that cannot be started shows its reason', async () => {
  const calls = [], controller = {...fake(calls), enqueue: async () => ({ok: false, error: 'Confirm this Apply mode in Settings first.'})};
  const result = await fillAgain(item(), {controller, read: async () => ({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed'})});
  assert.deepEqual(result, {ok: false, error: 'Confirm this Apply mode in Settings first.'});
});

// Owner, 18 Dec 2026 (via coordinator 27, "Only forward"): a form from Ready to send answered in its drawer (Continue filling) is filled again in a run that stays in Ready to send:
// the new run carries the old run's readyToSendAt, so its row never moves back to Filling or Needs you (renderer/ready-groups.js wasReady).
test('a form from Ready to send filled again keeps its Ready stamp in the new run; one never in Ready gets none', async () => {
  const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyToSendAt: NOW - 5000});
  assert.equal((await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)})).ok, true);
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.state, queued.readyToSendAt], ['queued', NOW - 5000]);
  const plain = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed'});
  assert.equal((await fillAgain(plain.records.get('old'), {controller: plain.controller, read: next => plain.store.read(next)})).ok, true);
  assert.equal(JSON.parse(plain.sections.get('Background Apply')).readyToSendAt, undefined);
});
