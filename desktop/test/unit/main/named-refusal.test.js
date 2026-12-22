// A Send the site refused, naming what it still needs (A169): the person answers and sends again; nothing presses by itself, and a confirmation that follows the error is still taken.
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
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${++n}`});
  return {store, events};
}
async function readyForm() {
  const r = rig(), config = {mode: 'fill', chosenAt: '2026-12-19T11:00:00Z'};
  await r.store.queue(URL, SESSION, 'fill', config);
  await r.store.claim(URL, SESSION, OWNER);
  assert.equal((await r.store.ready(URL, SESSION, OWNER, judged)).state, 'ready_for_review');
  return r;
}


const refusal = (r, missing = ['Data Consent'], after = 'form') => r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', after, NOW, missing);
async function pressed() { const r = await readyForm(); await r.store.personPress(URL, SESSION, async () => ({ok: true})); return r; }
const reserved = r => r.events.filter(e => e.kind === 'Background submit reserved').length;

test('the refusal is a question again, not "Was it sent?": the used attempt is remembered', async () => {
  const r = await pressed();
  const state = await refusal(r);
  assert.deepEqual([state.state, state.reason, state.mode, state.attempt, state.submittedAt], ['needs_user_handoff', 'incomplete_or_uncertain', 'fill', '', 0]);
  assert.deepEqual([state.afterMissing, state.refusedPress, state.refusedAt], [['Data Consent'], 'attempt-1', NOW]);
  assert.equal(reserved(r), 1);
});

test('after the answer the form becomes Ready and the person\'s own Send presses it once more', async () => {
  const r = await pressed();
  await refusal(r);
  assert.equal((await r.store.resume(URL, SESSION, OWNER)).state, 'filling');
  assert.equal((await r.store.ready(URL, SESSION, OWNER, judged)).state, 'ready_for_review');
  let presses = 0;
  assert.equal((await r.store.personPress(URL, SESSION, async () => { presses += 1; return {ok: true}; })).ok, true);
  assert.equal(presses, 1);
});

test('no name from the page, or another word for it, stays "Was it sent?"', async () => {
  for (const [missing, after] of [[[], 'form'], [['Data Consent'], 'spam'], [['Data Consent'], '']]) {
    const r = await pressed();
    const state = await refusal(r, missing, after);
    assert.equal(state.reason, 'submission_outcome_unknown', `${missing} ${after}`);
    assert.ok(state.attempt);
  }
});

test('the site\'s error stood and it was sent after all: the confirmation of that press is taken', async () => {
  const r = await pressed();
  await refusal(r);
  assert.equal((await r.store.receipt(URL, SESSION, 'attempt-1', false)).ok, false, 'a late "no receipt" changes nothing');
  assert.equal((await r.store.receipt(URL, SESSION, 'attempt-1', true)).state, 'receipt_confirmed');
});

test('a restart fills it again for the person, never as Full automation and never as "Was it sent?"', async () => {
  const r = await pressed();
  await refusal(r);
  const back = await r.store.restore(URL, SESSION);
  assert.notEqual(back?.reason, 'submission_outcome_unknown');
  assert.notEqual(back?.mode, 'auto');
});

test('a form the person cancelled stays cancelled', async () => {
  const r = await readyForm();
  await r.store.handoff(URL, SESSION, OWNER, 'cancelled');
  assert.equal((await refusal(r)).refusedPress, undefined);
});
