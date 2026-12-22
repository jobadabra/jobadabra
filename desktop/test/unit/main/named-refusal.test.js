// A Send the site refused, naming what it still needs (A169): the person answers and sends again; nothing presses by itself, and a confirmation that follows the error is still taken.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createAfterEdit} from '../../../lib/named-refusal.js';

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

// A199: the person completes the refused form on its page: the run goes on by itself, once, after they rest; emptying it again takes it back.
test('a completed refused form is judged again after the edits rest, and emptied again goes back', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const row = {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', refusedAt: NOW}};
  let empty = 1;
  const did = [], edited = createAfterEdit({item: () => row, left: async () => empty, goOn: async () => did.push('on'), back: async () => did.push('back'), log: () => {}, wait: 4000});
  const rest = async ms => { t.mock.timers.tick(ms); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  edited('a'); await rest(4000);
  assert.deepEqual(did, [], 'a required field is still empty');
  empty = 0; edited('a'); await rest(3000); edited('a'); await rest(3000);
  assert.deepEqual(did, [], 'they are still at it');
  await rest(1000);
  assert.deepEqual(did, ['on']);
  row.background = {...row.background, state: 'ready_for_review', reason: ''};
  edited('a'); await rest(4000);
  assert.deepEqual(did, ['on'], 'Ready and complete: left alone');
  empty = 1; edited('a'); await rest(4000);
  assert.deepEqual(did, ['on', 'back']);
  row.background = {mode: 'fill', state: 'ready_for_review', refusedAt: 0};
  edited('a'); await rest(4000);
  assert.deepEqual(did, ['on', 'back'], 'a form nothing was refused on is not this watcher\'s');
});

test('in Full automation too it only turns Ready: the gate gives no permit, and taken back it is "Not sent" again', async () => {
  const r = rig(), config = {mode: 'auto', chosenAt: '2026-12-19T11:00:00Z', autoConfirmedAt: '2026-12-19T11:00:00Z', auto: {waitMin: 0}};
  await r.store.queue(URL, SESSION, 'auto', config);
  await r.store.claim(URL, SESSION, OWNER);
  await r.store.ready(URL, SESSION, OWNER, judged);
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  await refusal(r);
  await r.store.resume(URL, SESSION, OWNER);
  assert.equal((await r.store.ready(URL, SESSION, OWNER, judged)).state, 'ready_for_review');
  // They untick it again: taken back to "Not sent" (the refusal is kept), and completed again it is Ready again.
  const back = await r.store.handoff(URL, SESSION, OWNER, 'incomplete_or_uncertain', () => true);
  assert.deepEqual([back.state, back.reason, back.refusedAt, back.afterMissing], ['needs_user_handoff', 'incomplete_or_uncertain', NOW, ['Data Consent']]);
  await r.store.resume(URL, SESSION, OWNER);
  const ready = await r.store.ready(URL, SESSION, OWNER, judged);
  assert.deepEqual([ready.state, ready.mode, ready.autoConfirmedAt], ['ready_for_review', 'fill', '']);
  assert.equal((await r.store.reserve(URL, SESSION, OWNER, judged, config)).submit, false);
});

test('an edit while a form is being judged never starts a second judgment beside it', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const row = {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', refusedAt: NOW}};
  let runs = 0, finish = () => {};
  const edited = createAfterEdit({item: () => row, left: async () => 0, goOn: () => { runs++; return new Promise(resolve => { finish = resolve; }); }, back: async () => {}, log: () => {}, wait: 4000});
  const rest = async ms => { t.mock.timers.tick(ms); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  edited('a'); await rest(4000);
  edited('a'); await rest(4000);
  assert.equal(runs, 1);
  finish(); await rest(0); await rest(4000);
  assert.equal(runs, 2, 'the later edit is judged once the first is over');
});
