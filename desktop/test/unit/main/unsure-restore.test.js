// Guard: safety — a kept form whose Submit has no known result comes back after a restart, filled, and can never be pressed by itself again (A85, lib/unsure-restore.js).
// Why (owner, 21 Dec 2026, live: a site check met the press; after a restart the form was gone, only "Confirmed sent / not sent"): the kept copy was whole and nothing reopened it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {pressedUnsure} from '../../../renderer/ready-groups.js';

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

async function pressedUnknown() {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  const state = await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.equal(state.reason, 'submission_outcome_unknown');
  return r;
}
const restart = r => r.store.interrupted(URL, SESSION, {quit: true, kept: true});
const unsure = state => pressedUnsure({state: state.state, reason: state.reason, unsurePress: state.unsurePress});

test('after a restart the form is queued again in Background, keeps its attempt and still asks whether it went through', async () => {
  const r = await pressedUnknown(), back = await restart(r);
  assert.deepEqual([back.state, back.mode, back.unsurePress, !!back.attempt, back.manualOverride], ['queued', 'fill', true, true, false]);
  assert.equal(unsure(back), true, 'the drawer keeps saying a first Submit has no known result');
  assert.equal(r.events.filter(e => e.kind === 'Background submit reserved').length, 1);
});

test('filled again it is never Ready, never pressed; every end of it is "check whether it went through"', async () => {
  const r = await pressedUnknown();
  await restart(r);
  await r.store.claim(URL, SESSION, OWNER);
  const done = await r.store.ready(URL, SESSION, OWNER, judged);
  assert.deepEqual([done.state, done.reason, done.manualOverride], ['needs_user_handoff', 'submission_outcome_unknown', true]);
  assert.deepEqual(await r.store.personPress(URL, SESSION, async () => ({ok: true})), {ok: false, why: 'not_ready'});
  assert.equal((await r.store.reserve(URL, SESSION, OWNER, judged, {})).submit, false);
  for (const reason of ['stopped', 'incomplete_or_uncertain', 'captcha_runtime']) {
    const again = await pressedUnknown();
    await restart(again); await again.store.claim(URL, SESSION, OWNER);
    assert.equal((await again.store.handoff(URL, SESSION, OWNER, reason)).reason, 'submission_outcome_unknown', reason);
  }
});

test('a Full automation run comes back as Background: it cannot press', async () => {
  const r = rig();
  await r.store.queue(URL, SESSION, 'auto', {mode: 'auto', chosenAt: '2026-12-19T11:00:00Z', autoConfirmedAt: '2026-12-19T11:00:00Z'});
  await r.store.claim(URL, SESSION, OWNER);
  await r.store.handoff(URL, SESSION, OWNER, 'incomplete_or_uncertain');
  assert.equal((await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown')).mode, 'auto');   // the person's own press on the page, no receipt
  const back = await restart(r);
  assert.deepEqual([back.state, back.mode], ['queued', 'fill']);
});

test('no kept copy, a settled answer or a server press: it stays where it is', async () => {
  const none = await pressedUnknown();
  assert.equal(await none.store.interrupted(URL, SESSION, {quit: true, kept: false}), null);
  const said = await pressedUnknown();
  await said.store.notSent(URL);
  assert.equal(await restart(said), null);
});

test('their "It was not sent" while it is queued or filled again ends that run, and the job can be applied to again', async () => {
  for (const filling of [false, true]) {
    const r = await pressedUnknown();
    await restart(r);
    if (filling) await r.store.claim(URL, SESSION, OWNER);
    const settled = await r.store.notSent(URL);
    assert.deepEqual([settled.state, settled.reason, settled.manualOverride, settled.unsurePress, unsure(settled)], ['needs_user_handoff', 'not_sent', true, false, false]);
    assert.equal(await r.store.ended(URL), true, 'nothing of the old run holds the job');
    assert.equal((await r.store.queue(URL, 's-new', 'fill', {mode: 'fill', chosenAt: '2026-12-19T12:00:00Z'})).session, 's-new');
  }
});

test('a reload cut off by one more restart, queued or filling, is reopened again and still asks', async () => {
  for (const filling of [false, true]) {
    const r = await pressedUnknown(), first = await restart(r);
    if (filling) await r.store.claim(URL, SESSION, OWNER);
    const back = await restart(r);
    assert.deepEqual([back.state, back.mode, back.unsurePress, back.attempt], ['queued', 'fill', true, first.attempt]);
    const last = await restart(r);
    assert.deepEqual([last.state, last.reason], ['needs_user_handoff', 'submission_outcome_unknown'], 'the same bound as every reopening');
    assert.equal(r.events.filter(e => e.kind === 'Background submit reserved').length, 1);
  }
});

test('a run that had gone on once before is sent to the extension as an afresh form: it refuses a resumed or held one over its pressed row', async () => {
  const r = await readyForm(), keeper = createFormKeeper({kept: {read: () => null, write: () => {}}, page: async () => '', read: async () => null, send: async () => {}});
  const resumed = await r.store.interrupted(URL, SESSION, {quit: true, kept: true});
  assert.ok(resumed.resumedAt, 'positive control: the first restart went on as resumed');
  await r.store.claim(URL, SESSION, OWNER);
  await r.store.ready(URL, SESSION, OWNER, judged);
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  await r.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  await restart(r);
  const {state: claimed} = await r.store.claim(URL, SESSION, OWNER), job = {session: SESSION, url: URL, mode: 'fill'};
  assert.equal(claimed.unsurePress, true);
  assert.deepEqual(await keeper.launch(job, claimed, 'queued'), {...job, restored: true});
});

test('a page that will not stay open is the person\'s after two reopenings', async () => {
  const r = await pressedUnknown();
  for (let n = 0; n < 2; n += 1) {
    assert.equal((await restart(r)).state, 'queued');
    await r.store.claim(URL, SESSION, OWNER);
    await r.store.handoff(URL, SESSION, OWNER, 'page_unavailable');
  }
  assert.equal(await restart(r), null);
});
