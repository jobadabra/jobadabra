// Guard: data — a filled Background form an app restart closed is reopened and refilled, never handed over as closed; each judged step is kept; an ended job drops its form.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';

const JOB = 'https://jobs.example.test/role-1';
const handoff = {url: 'https://jobs.example.test/apply/1', storage: {cookies: [{name: 'sid', value: 'fictional', domain: 'jobs.example.test', path: '/', secure: true, httpOnly: true, expires: -1}], origins: []},
  snapshot: {fields: [{id: 'first', name: 'first', type: 'text', label: 'First name', value: 'Ada'}], files: []}};
const lock = {seal: text => `sealed:${Buffer.from(text).toString('base64')}`, unseal: sealed => Buffer.from(sealed.slice(7), 'base64').toString()};   // stands in for the Keychain-held key (lib/storage.js seal)
const keptIn = () => createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-keeper-')), lock);

test('a held tab is read into its kept form; no tab, a hang or a failure keeps nothing and never throws', async () => {
  const kept = keptIn(), logged = [];
  const keeper = createFormKeeper({kept, page: async id => (id === 's1' ? 'ws://127.0.0.1/s1' : null), read: async () => handoff, send: async () => {}, log: (...args) => logged.push(args)});
  assert.equal((await keeper.snap({id: 's1', url: JOB})).answers.length, 1);
  assert.equal(await keeper.snap({id: 's2', url: JOB}), null, 'no tab');
  const hung = createFormKeeper({kept, page: async () => 'ws://x', read: () => new Promise(() => {}), send: async () => {}, readMs: 20});
  assert.equal(await hung.snap({id: 's3', url: JOB}), null, 'a page that does not answer is skipped');
  const broken = createFormKeeper({kept, page: async () => { throw new Error('browser gone'); }, read: async () => handoff, send: async () => {}, log: (...args) => logged.push(args)});
  assert.equal(await broken.snap({id: 's4', url: JOB}), null);
  assert.equal(logged.at(-1)[1], 'filled form not kept');
  const sessions = [{id: 's1', url: JOB, background: {state: 'ready_for_review'}, outcome: ''}, {id: 's5', url: JOB, background: {state: 'queued'}, outcome: ''}, {id: 's6', url: JOB, background: {state: 'filling'}, outcome: 'Applied'}];
  assert.equal(await keeper.snapAll(sessions), 1, 'at a quit only forms a tab holds, of jobs still open');
});

test('live changes and clears are available to a cold reader without the quit snapshot', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-live-edits-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  let now = 100, edit = handoff;
  const kept = createKeptForms(dir, {...lock, now: () => now});
  const item = {id: 's1', url: JOB, background: {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'}};
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', read: async () => handoff, readEdit: async () => edit, send: async () => {}, editMs: 0});
  await keeper.snap(item);
  async function editAt(value, url = handoff.url) {
    now += 10;
    edit = {url, snapshot: {fields: [{...handoff.snapshot.fields[0], value, ...(value === '' ? {emptied: true} : {})}]}};
    await keeper.keepEdit(item.id, () => item);
    return createKeptForms(dir, {...lock, now: () => now}).read('s1');
  }
  let saved = await editAt('Edited');
  assert.deepEqual([saved.answers[0].answer.value, saved.at], ['Edited', 110]);
  assert.deepEqual(saved.cookies, handoff.storage.cookies.map(({expires, ...cookie}) => cookie));
  saved = await editAt('Wrong page', handoff.url + '?role=other');
  assert.deepEqual([saved.answers[0].answer.value, saved.at], ['Edited', 110]);
  saved = await editAt('Edited');
  assert.equal(saved.at, 110, 'unchanged values do not imply a new recoverable edit');
  saved = await editAt('');
  assert.deepEqual([saved.answers, saved.at], [[], 140]);
  item.background = {state: 'submitting'};
  assert.deepEqual((await editAt('Too late')).answers, [], 'a press cannot create a checkpoint');
});

test('an ended job drops its form; a closed app, a check or "Open in my browser" keep it for Fill it again; the cookies go back before the page loads', async () => {
  const kept = keptIn(), sent = [];
  const keeper = createFormKeeper({kept, page: async () => 'ws://x', read: async () => handoff, send: async (...args) => sent.push(args)});
  await keeper.snap({id: 's1', url: JOB});
  for (const reason of ['app_closed', 'captcha_runtime', 'opened_in_browser']) { keeper.settle('s1', {state: 'needs_user_handoff', reason, manualOverride: true}); assert.equal(keeper.has('s1'), true, reason); }
  const job = {session: 's1', url: JOB, mode: 'fill'};
  assert.equal(await keeper.launch(job, {state: 'preflight'}, 'queued'), job, 'positive control: a job never restored starts as before, no cookies sent');
  assert.equal(await keeper.launch(job, {restoredAt: 1}, 'preflight'), job, 'a restored job claimed again from preflight is not a reopening');
  assert.equal(sent.length, 0);
  assert.deepEqual(await keeper.launch(job, {restoredAt: 1}, 'queued'), {...job, restored: true, held: true});
  assert.deepEqual(sent, [['Storage.setCookies', {cookies: [{name: 'sid', value: 'fictional', domain: 'jobs.example.test', path: '/', secure: true, httpOnly: true}]}]]);
  assert.deepEqual(await keeper.launch(job, {restoredAt: 1, resumedAt: 1}, 'queued'), {...job, resumed: true, restored: true, held: true}, 'it went on once before: consent stays manual');
  assert.deepEqual(await keeper.launch(job, {restoredAt: 1, unsurePress: true}, 'queued'), {...job, restored: true}, 'a refill after an unknown press is not held: the extension would turn it back over its own pressed row');
  assert.deepEqual(await keeper.launch(job, {restoredAt: 1, reopenedBy: 'person'}, 'queued'), {...job, restored: true}, 'the person\'s own Fill it again');
  assert.deepEqual(await keeper.launch(job, {resumedAt: 1}, 'queued'), {...job, resumed: true, restored: true}, 'cut off mid-run');
  keeper.settle('s1', {state: 'needs_user_handoff', reason: 'stopped', manualOverride: true});
  assert.equal(keeper.has('s1'), true, 'a Stop keeps it (owner, 20 Dec 2026)');
  keeper.settle('s1', {state: 'needs_user_handoff', reason: 'cancelled', manualOverride: true});
  assert.equal(keeper.has('s1'), false);
  await keeper.snap({id: 's2', url: JOB});
  keeper.settle('s2', {state: 'receipt_confirmed'});
  assert.equal(keeper.has('s2'), false, 'sent: nothing to reopen');
});

// The owner's scenario (18 Dec 2026, via coordinator 27): the app restarted to load an update and 8 filled forms were closed, every answer lost.
test('after a restart a kept Background form is queued again and refilled: not handed over, no notice, its cookies back, its tab opened; each judged step is kept', async () => {
  const now = Date.parse('2026-12-18T10:00:00Z'), started = now - 5000, asked = [], notices = [], reseeded = [], snapped = [], woke = [];
  let state = {session: 's1', mode: 'fill', chosenAt: 'c1', state: 'ready_for_review', owner: 'old-browser', manualOverride: false};
  const records = {s1: {id: 's1', url: JOB}};
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => state,
      interrupted: async (_url, session, options) => { asked.push([session, options]); return options.kept ? (state = {...state, state: 'queued', owner: '', restoredAt: now}) : (state = {...state, state: 'needs_user_handoff', reason: 'app_closed', manualOverride: true}); },
      claim: async (_url, _session, owner) => (state.state === 'queued' ? {ok: true, state: (state = {...state, state: 'preflight', owner})} : {ok: false}),
      checkpoint: async () => (state = {...state, state: 'filling'})},
    browser: {start: async () => ({owner: 'o1'}), wake: async () => { woke.push(1); }, ready: () => true},
    terminals: {list: () => [{id: 's1', url: JOB, background: records.s1.background || {}, outcome: '', startedAt: new Date(started - 60000).toISOString()}], record: id => records[id] || null, report: () => {}},
    keeper: {has: id => id === 's1', launch: async (job, claimed, from) => (claimed.restoredAt && from === 'queued' ? (reseeded.push(job.session), {...job, restored: true}) : job), snap: async item => { snapped.push(item.id); }, settle: () => {}, sweep: () => 0, snapAll: async () => 0},
    config: () => ({mode: 'fill', chosenAt: 'c1'}), now: () => now, started, token: () => 't', notify: (...args) => notices.push(args), stop: () => false, log: () => {}});
  assert.deepEqual(await controller.sweepInterrupted(), [], 'nothing handed over');
  assert.deepEqual(asked, [['s1', {quit: true, kept: true}]]);
  assert.deepEqual([notices, records.s1.background.state, records.s1.background.restored], [[], 'queued', true], 'the card says it is coming back, no "app was closed"');
  assert.equal(woke.length, 1, 'the browser is asked to fill it now');
  const polled = await controller.handle({action: 'poll', owner: 'o1'});
  assert.deepEqual(polled.jobs.map(job => [job.session, job.restored]), [['s1', true]], 'its tab opens again, afresh over its dead one');
  assert.deepEqual(reseeded, ['s1'], 'with its cookies put back first');
  assert.equal(asked.length, 1, 'a poll never hands a reopened form over as closed');
  const {proof} = await controller.judgment({background: {session: 's1', owner: 'o1'}, sketch: {url: 'https://jobs.example.test/apply/1'}}, {answer: 'ready', step: 'middle', confidence: 1});
  await controller.handle({action: 'ready', owner: 'o1', session: 's1', proof, requiredComplete: true, safe: true});
  assert.deepEqual(snapped, ['s1'], 'the judged step is kept before the fill goes on');
});

test('positive control: with nothing kept the same restart hands the form over as before', async () => {
  const asked = [], now = Date.parse('2026-12-18T10:00:00Z');
  let state = {session: 's1', mode: 'fill', chosenAt: 'c1', state: 'ready_for_review', manualOverride: false};
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => state, interrupted: async (_url, session, options) => { asked.push(options); return (state = {...state, state: 'needs_user_handoff', reason: 'app_closed', manualOverride: true}); }},
    browser: {start: async () => ({owner: 'o1'})}, terminals: {list: () => [{id: 's1', url: JOB, background: {}, outcome: '', startedAt: new Date(now - 60000).toISOString()}], record: () => ({}), report: () => {}},
    keeper: {has: () => false, settle: () => {}, sweep: () => 0}, now: () => now, started: now - 5000, token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  assert.deepEqual(await controller.sweepInterrupted(), ['s1']);
  assert.deepEqual(asked, [{quit: true}]);
});

// Found by the real-browser restart step, 20 Dec 2026: the form was filled up to its check, the press after a restart started an empty one.
test('a form that stops at a captcha is kept at that moment; a page with no form yet is not', async () => {
  for (const [reason, kept] of [['captcha_runtime', ['s1']], ['captcha_preflight', []], ['sign_in_required', []]]) {
    const snapped = [], record = {id: 's1', url: JOB, background: {state: 'filling'}};
    const controller = createBackgroundApplyController({}, {
      store: {read: async () => ({session: 's1', mode: 'fill', state: 'filling'}), handoff: async () => ({session: 's1', mode: 'fill', state: 'manual_submit_required', reason, manualOverride: true})},
      browser: {start: async () => ({owner: 'o1'})}, terminals: {list: () => [record], record: () => record, report: () => {}},
      keeper: {has: () => false, settle: () => {}, sweep: () => 0, outlives: createFormKeeper({kept: keptIn()}).outlives, snap: async item => { snapped.push(item.id); }}, token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
    await controller.handle({action: 'manual', owner: 'o1', session: 's1', reason});
    assert.deepEqual(snapped, kept, reason);
  }
});

// Why (A58, 21 Dec 2026: 4 of 5 answers lost and nobody told us): a form that reached its answers and has no kept copy after a read is told to `missing`, once per read, with why; one with nothing filled or a copy already kept says nothing.
test('a form that reached Ready and could not be kept is told with its cause; one with a copy, or none reached, is not', async () => {
  const kept = keptIn(), said = [], ready = {state: 'ready_for_review', readyAt: 1}, early = {state: 'filling'};
  const keeper = createFormKeeper({kept, page: async id => (id === 'lost' ? null : 'ws://held'), read: async () => handoff, send: async () => {}, missing: (item, code) => said.push([item.id, code])});
  await keeper.snap({id: 'lost', url: JOB, background: ready}, {handed: true});
  await keeper.snap({id: 'early', url: JOB, background: {...early}}, {handed: true});
  await keeper.snap({id: 'kept', url: JOB, background: ready}, {handed: true});
  assert.deepEqual(said, [['lost', 'unread']]);
  const failing = createFormKeeper({kept: {...kept, read: () => null, save: () => null, unprove() {}, files: undefined}, page: async () => 'ws://held', read: async () => handoff, send: async () => {}, missing: (item, code) => said.push([item.id, code])});
  await failing.snap({id: 'nowrite', url: JOB, background: ready});
  assert.deepEqual(said.at(-1), ['nowrite', 'not-saved']);
  const throwing = createFormKeeper({kept, page: async () => null, read: async () => handoff, send: async () => {}, missing: () => { throw new Error('reporter broke'); }, log: () => {}});
  assert.equal(await throwing.snap({id: 'never-breaks', url: JOB, background: ready}), null, 'the read goes on');
});
