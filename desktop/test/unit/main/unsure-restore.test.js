// Guard: safety — a form whose Submit has no known result stays closed after a restart, so nobody can send it a second time from a filled copy (A128, lib/unsure-restore.js).
// Why (22 Dec 2026, live on 0.9.87): two such forms were filled again after an update, with "Form filled: a few things left for you" beside "Was it sent?".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {afterPressOf, pressedUnsure} from '../../../renderer/ready-groups.js';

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
  const force = state => { for (const key of sections.keys()) sections.set(key, JSON.stringify(state)); };   // the job's one saved run, as another version left it
  return {store, events, force};
}
async function readyForm() {
  const r = rig(), config = {mode: 'fill', chosenAt: '2026-12-19T11:00:00Z'};
  await r.store.queue(URL, SESSION, 'fill', config);
  await r.store.claim(URL, SESSION, OWNER);
  assert.equal((await r.store.ready(URL, SESSION, OWNER, judged)).state, 'ready_for_review');
  return r;
}

async function pressedUnknown(after = '') {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  const state = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', after, after ? NOW : 0);
  assert.equal(state.reason, 'submission_outcome_unknown');
  return r;
}
const restart = r => r.store.interrupted(URL, SESSION, {quit: true, kept: true});
const unsure = state => pressedUnsure({state: state.state, reason: state.reason, unsurePress: state.unsurePress});

/** The same run as a version before this one left it: being filled again after the unknown press (`unsurePress`). */
async function refilling(r, state = 'queued') {
  const held = await r.store.read(URL);
  r.force({...held, state, reason: '', manualOverride: false, handoffAt: 0, unsurePress: true, owner: state === 'queued' ? '' : OWNER});
  return r;
}

test('after a restart it stays closed and asks whether it went through, with or without a kept copy, however often the app restarts', async () => {
  for (const kept of [true, false]) {
    const r = await pressedUnknown(), before = await r.store.read(URL);
    for (let n = 0; n < 3; n += 1) assert.equal(await r.store.interrupted(URL, SESSION, {quit: true, kept, updated: n === 1, resumeOnUpdate: n === 1}), null);
    const after = await r.store.read(URL);
    assert.deepEqual(after, before, 'nothing about it changed');
    assert.equal(unsure(after), true);
    assert.equal((await r.store.claim(URL, SESSION, OWNER)).ok, false, 'no browser fills it');
    assert.equal((await r.store.reserve(URL, SESSION, OWNER, judged, {})).submit, false);
    assert.equal(r.events.filter(e => e.kind === 'Background submit reserved').length, 1);
  }
});

test('a Full automation run stays closed the same way', async () => {
  const r = rig();
  await r.store.queue(URL, SESSION, 'auto', {mode: 'auto', chosenAt: '2026-12-19T11:00:00Z', autoConfirmedAt: '2026-12-19T11:00:00Z'});
  await r.store.claim(URL, SESSION, OWNER);
  await r.store.handoff(URL, SESSION, OWNER, 'incomplete_or_uncertain');
  await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.equal(await restart(r), null);
  assert.equal((await r.store.read(URL)).state, 'needs_user_handoff');
});

test('one an earlier version was filling again when the app closed goes back to the question, its attempt kept', async () => {
  for (const state of ['queued', 'preflight', 'filling']) {
    const r = await refilling(await pressedUnknown(), state), {attempt, submittedAt} = await r.store.read(URL);
    const back = await restart(r);
    assert.deepEqual([back.state, back.reason, back.manualOverride, back.attempt, back.submittedAt], ['needs_user_handoff', 'submission_outcome_unknown', true, attempt, submittedAt], state);
    assert.equal(await restart(r), null, 'and stays there');
  }
});

test('such a run still going is never Ready and never pressed; every end of it is the question again', async () => {
  const r = await refilling(await pressedUnknown(), 'filling');
  const done = await r.store.ready(URL, SESSION, OWNER, judged);
  assert.deepEqual([done.state, done.reason, done.manualOverride], ['needs_user_handoff', 'submission_outcome_unknown', true]);
  assert.deepEqual(await r.store.personPress(URL, SESSION, async () => ({ok: true})), {ok: false, why: 'not_ready'});
  for (const reason of ['stopped', 'incomplete_or_uncertain', 'captcha_runtime']) {
    const again = await refilling(await pressedUnknown(), 'filling');
    assert.equal((await again.store.handoff(URL, SESSION, OWNER, reason)).reason, 'submission_outcome_unknown', reason);
  }
});

test('"It was not sent" ends it, also one being filled again, and the job can be applied to again', async () => {
  for (const state of ['', 'queued', 'filling']) {
    const r = await pressedUnknown();
    if (state) await refilling(r, state); else await restart(r);
    const settled = await r.store.notSent(URL);
    assert.deepEqual([settled.state, settled.reason, settled.manualOverride, settled.unsurePress, unsure(settled)], ['needs_user_handoff', 'not_sent', true, false, false]);
    assert.equal(await restart(r), null);
    assert.equal(await r.store.ended(URL), true, 'nothing of the old run holds the job');
    assert.equal((await r.store.queue(URL, 's-new', 'fill', {mode: 'fill', chosenAt: '2026-12-19T12:00:00Z'})).session, 's-new');
  }
});

test('one the site refused, or that never left the page, was not sent, so it comes back filled in Background; it is never pressed by itself and keeps saying it was refused', async () => {
  for (const after of ['refused', 'spam', 'unsent']) {
    const r = await pressedUnknown(after), {attempt} = await r.store.read(URL), back = await restart(r);
    assert.deepEqual([back.state, back.mode, back.unsurePress, back.attempt], ['queued', 'fill', true, attempt], after);
    await r.store.claim(URL, SESSION, OWNER);
    assert.equal((await r.store.reserve(URL, SESSION, OWNER, judged, {})).submit, false);
    const done = await r.store.ready(URL, SESSION, OWNER, judged);
    assert.deepEqual([done.state, done.reason, afterPressOf(done)], ['needs_user_handoff', 'submission_outcome_unknown', after]);
    assert.equal((await restart(r)).state, 'queued');
    assert.equal((await restart(r)).state, 'needs_user_handoff', 'a page that will not stay open is the person\'s after two reopenings');
  }
  assert.equal(await (await pressedUnknown('refused')).store.interrupted(URL, SESSION, {quit: true, kept: false}), null, 'no kept copy: nothing to fill it from');
});

// A159 (owner, 22 Dec 2026): the word the app read after the press is its own evidence and survives every restart; before, an update turned "the form is still open" back into "Was it sent?".
test('a form that was still open after the press, or a page that moved on, is no proof: it stays closed, and it keeps what the app read after the press', async () => {
  for (const [after, left] of [['form', 'form'], ['moved', 'moved']]) {
    const r = await pressedUnknown(after);
    assert.equal(await restart(r), null, after);
    const state = await r.store.read(URL);
    assert.deepEqual([state.state, unsure(state), afterPressOf(state)], ['needs_user_handoff', true, left]);
    assert.equal(await restart(r), null);
  }
});
