// A form the check handed back is the person's: their press of the page's own Submit in the live view, with no receipt, is held as a press (one reserved attempt, "check whether it went through"), never refilled.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const URL = 'https://jobs.example.test/a13-own', SESSION = 's-own', OWNER = 'hidden-browser', RESERVED = 'Background submit reserved';
function rig() {
  const sections = new Map(), events = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === URL ? {id: 'job-own', url: URL, stage: 'Kit ready'} : null;
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let n = 0;
  return {store: createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${++n}`}), events};
}
async function handedBack(reason = 'incomplete_or_uncertain') {
  const r = rig();
  await r.store.queue(URL, SESSION, 'fill', {mode: 'fill', chosenAt: '2026-12-19T11:00:00Z'});
  await r.store.claim(URL, SESSION, OWNER);
  assert.equal((await r.store.handoff(URL, SESSION, OWNER, reason)).reason, reason);
  return r;
}
const reserved = r => r.events.filter(e => e.kind === RESERVED);

test('the page\'s own Submit on a handed-back form, with no receipt, is held as an unknown outcome with one reserved attempt (ae run 14)', async () => {
  const r = await handedBack();
  const state = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.equal(state.state, 'needs_user_handoff');
  assert.equal(state.reason, 'submission_outcome_unknown', 'Applying offers Verify outcome, not "incomplete"');
  assert.ok(state.attempt && state.humanPressAt, 'held as a press');
  assert.equal(reserved(r).length, 1);
  assert.equal(reserved(r)[0].source, 'Your Submit on the page');
  assert.equal((await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown')).attempt, state.attempt, 'a second report reserves nothing more');
  assert.equal(reserved(r).length, 1);
  const relaunch = await r.store.interrupted(URL, SESSION, {quit: true, kept: true});
  assert.deepEqual([relaunch.state, relaunch.mode, relaunch.unsurePress, relaunch.attempt], ['queued', 'fill', true, state.attempt], 'after a relaunch the kept form is filled again and it still asks (lib/unsure-restore.js)');
  assert.equal(await r.store.endHandoff(URL, SESSION), null, '"Fill it again" cannot start it over');
  assert.equal(await r.store.restore(URL, SESSION), null, 'nothing else refills it');
  assert.equal(reserved(r).length, 1, 'no second press is reserved');
});

test('any other hand-over reason on a held form keeps the existing hand-over unchanged', async () => {
  for (const reason of ['captcha_runtime', 'sign_in_required', 'needs_user', 'incomplete_or_uncertain']) {   // words-ok: our own hand-off reason ids, not page knowledge
    const r = await handedBack();
    const state = await r.store.handoff(URL, SESSION, OWNER, reason);
    assert.equal(state.reason, 'incomplete_or_uncertain', reason);
    assert.equal(state.attempt, undefined, reason);
    assert.equal(reserved(r).length, 0, reason);
  }
});

test('a form the person stopped or cancelled is never turned into a press', async () => {
  for (const reason of ['stopped', 'cancelled']) {
    const r = await handedBack(reason);
    const state = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
    assert.equal(state.reason, reason);
    assert.equal(reserved(r).length, 0, reason);
  }
});

test('a form already pressed or receipted is never upgraded again', async () => {
  const r = await handedBack();
  const first = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.equal(reserved(r).length, 1);
  assert.equal((await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown')).attempt, first.attempt);
  const sent = rig();
  await sent.store.queue(URL, SESSION, 'fill', {mode: 'fill', chosenAt: '2026-12-19T11:00:00Z'});
  await sent.store.claim(URL, SESSION, OWNER);
  await sent.store.handoff(URL, SESSION, OWNER, 'incomplete_or_uncertain');
  const pressedAt = NOW;
  await sent.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  const receipt = await sent.store.humanReceipt(URL, SESSION, OWNER, pressedAt);
  assert.equal(receipt.state, 'receipt_confirmed', 'the page\'s own confirmation, read after the held press');
  assert.deepEqual(await sent.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown'), {ok: false}, 'a receipted form is never handed over again');
  assert.equal(reserved(sent).length, 1);
});
