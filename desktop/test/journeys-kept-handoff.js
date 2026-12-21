// The owner's run of 18 Dec 2026 (via coordinator 27), registered by journeys.test.js: a Background form the check handed over with one question left, its form kept, then the app restarted.
// It said "This form was closed" and Fill it again did nothing. Now the restart queues it again to be refilled from its kept answers (the same Needs you card), and with nothing kept Continue goes on under the same id.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {fillAgain} from '../lib/fill-again.js';
import {liveButtons, liveCard} from '../renderer/live-card.js';

const url = 'https://jobs.example.test/doctor-desk', NOW = Date.parse('2026-12-18T10:00:00Z');
function world() {
  const app = {id: 'app', url, stage: 'Kit ready'};
  const sections = new Map([['Background Apply', JSON.stringify({version: 1, session: 'old', mode: 'fill', chosenAt: 'c1', owner: 'o1', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', manualOverride: true, handoffAt: NOW - 60000})]]);
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const records = new Map([['old', {id: 'old', url, title: 'Analyst', company: 'Example Clinic', kind: 'form', outcome: '', startedAt: '2026-12-17T10:00:00Z',
    background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', manualOverride: true}}]]);
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id),
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const kept = new Set(['old']), keeper = {has: id => kept.has(id), sweep: () => {}, settle: () => {}, snap: async () => null, snapAll: async () => 0, launch: async job => job};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, keeper, uuid: () => 'new1-xyz', terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode: 'fill', chosenAt: 'c1'}), browser: {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, sessionsWithPage: async () => new Set(), wake: () => {}},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {store, controller, records, kept, force: next => sections.set('Background Apply', JSON.stringify(next))};
}

test('scenario: a form left with one question comes back after a restart, and with nothing kept Continue goes on with the same application', async () => {
  const w = world();
  assert.deepEqual(await w.controller.sweepInterrupted(), [], 'nothing is handed over as closed');
  const back = await w.store.read(url);
  assert.deepEqual([back.state, back.mode, back.manualOverride], ['queued', 'fill', false], 'queued again, to be refilled from its kept answers');
  assert.notEqual(liveCard(back, null).kind, 'closed', 'the card does not say the form was closed');
  const v = world(); v.kept.clear();
  assert.deepEqual(await v.controller.sweepInterrupted(), ['old']);
  const card = liveCard(await v.store.read(url), null);
  assert.equal(card.kind, 'closed', 'a hand-off without a kept page says it closed');
  assert.equal(liveButtons(card).row[0], 'fillAgain', 'the recovery action leads the card');
  const result = await fillAgain(v.records.get('old'), {controller: v.controller, read: next => v.store.read(next)});
  assert.equal(result.ok, true, result.error);
  const on = await v.store.read(url);
  assert.deepEqual([on.session, on.state], ['old', 'queued'], 'the same application, never a second one');
});

test('scenario: a form whose Submit has no known result is filled again after a restart, still asks, and never becomes Ready', async () => {
  const w = world();
  const state = await w.store.read(url);
  await w.force({...state, reason: 'submission_outcome_unknown', attempt: 'a1', submittedAt: NOW - 5000});
  w.records.get('old').background.reason = 'submission_outcome_unknown';
  assert.deepEqual(await w.controller.sweepInterrupted(), [], 'not handed over again: it is queued');
  const back = await w.store.read(url);
  assert.deepEqual([back.state, back.mode, back.unsurePress, back.attempt], ['queued', 'fill', true, 'a1']);
  assert.equal(liveCard(back, null).kind, 'unsure', 'the drawer keeps asking whether the first Submit went through');
});
