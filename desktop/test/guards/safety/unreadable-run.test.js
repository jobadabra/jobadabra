// Guard: safety — a job whose saved run cannot be read is never taken as "nothing there": no new application, no second send, no lost answers. Only the person's Cancel ends it.
// Why (21 Dec 2026, seen live): the store handed such a run back with backslashes; two reopened applications stood on "Filling" for good, refused at every poll, and nobody was told.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {HELD_MS} from '../../../lib/browser-unanswered.js';
import {fillAgain} from '../../../lib/fill-again.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {clearForChrome, moveOut} from '../../../lib/one-live-form.js';
import {NOT_STARTED, reportStanding, UNREAD, UNREADABLE_WORDS, unreadableRun} from '../../../lib/run-unreadable.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const url = 'https://jobs.example.test/analyst', NOW = Date.parse('2026-12-21T10:00:00Z'), RUN = 'Background Apply', JOB = {url, title: 'Analyst', company: 'Example Co'};
/** What the store gave back for a run that holds a list, before the fix (src/stores/notion_blocks.py). */
const damaged = state => JSON.stringify(state).replace(/([\\*`[\]])/g, '\\$1');
const REOPENED = {version: 1, continues: 1, session: 'old', owner: '', mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', state: 'queued', reason: '', manualOverride: false, reopens: [NOW - 60000]};
const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'sig'};
const config = {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', auto: {waitMin: 0}};
let made = 0;

function world({text = damaged(REOPENED), reserved = false, row = true} = {}) {
  const app = {id: `app-${++made}`, url, stage: 'Kit ready', apply_readiness: ''}, sections = new Map([[RUN, text]]), events = reserved ? [{app_id: app.id, kind: 'Background submit reserved'}] : [], logs = [], notices = [], started = [];
  const time = {at: NOW};
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return null; }
    if (entity === 'events' && method === 'list') return events.filter(each => each.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const log = (_area, line, about) => logs.push([line, about]), records = new Map();
  if (row) records.set('old', {id: 'old', ...JOB, kind: 'form', outcome: '', startedAt: new Date(NOW).toISOString(), background: {mode: 'auto', state: 'queued', reason: '', manualOverride: false}});
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(each => each.url === u && !each.outcome).pop() || null, record: id => records.get(id) || null, report: (id, {message}) => { records.get(id).note = message; }, remove: id => records.delete(id),
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'unreadable-')), {now: () => NOW}), fields = [{id: 'a', name: 'a', field: 'a', label: 'Notice period', kind: 'text', type: 'text', value: 'one month'}];
  kept.save('old', url, {url: sessionTabUrl(url, 'old'), storage: {cookies: []}, snapshot: {fields, files: []}});
  const store = createBackgroundApplyStore({}, {call, log, now: () => time.at, realNow: () => time.at, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, terminals, log, keeper: createFormKeeper({kept, page: async () => null, read: async () => null, send: async () => {}}), uuid: () => `new${made}xyz`, started: NOW - 1000, now: () => time.at, stop: () => false, port: 1, token: () => 'fictional',
    notify: (...given) => notices.push(given), config: () => config, reader: {busy: () => false, take: () => null, takeEnded: () => []},
    browser: {ready: () => true, start: async () => { started.push('browser'); return {owner: 'o2'}; }, wake: async () => true, closeSession: async () => true, pageSocket: async () => null, sessionsWithPage: async () => new Set()}});
  return {app, sections, events, logs, notices, started, records, kept, store, controller, time, poll: () => controller.handle({action: 'poll', owner: 'o2'}), answers: () => kept.answersFor(sessionTabUrl(url, 'old'), fields)?.answers.map(each => each.value)};
}
const said = w => w.logs.filter(([line]) => line === 'a saved background application could not be read');

test('every step of the store refuses such a run, and none writes over it', async () => {
  const w = world();
  for (const step of [() => w.store.read(url), () => w.store.queue(url, 'new', 'auto', config), () => w.store.ended(url), () => w.store.claim(url, 'old', 'o2'), () => w.store.ready(url, 'old', 'o2', proof), () => w.store.reserve(url, 'old', 'o2', proof, config),
    () => w.store.carryOn(url, 'old', {mode: 'auto', pageGone: true}), () => w.store.sendToCloud(url, 'old'), () => w.store.personPress(url, 'old', async () => assert.fail('nothing is pressed'))]) await assert.rejects(step, {code: 'RUN_UNREADABLE'});
  for (const reason of ['stopped', 'opened_in_browser', 'needs_user']) assert.deepEqual(await w.store.handoff(url, 'old', 'o2', reason), {ok: false, why: 'unreadable'});
  assert.equal(w.sections.get(RUN), damaged(REOPENED));
  assert.deepEqual(w.events, [], 'no attempt reserved');
  assert.equal(said(w).length, 1, 'said once, however often it is read');
});

test('no send: a run that turns unreadable just before its Submit gets no permit', async () => {
  const w = world({text: JSON.stringify({...REOPENED, reopens: undefined})});
  assert.equal((await w.store.claim(url, 'old', 'o2')).ok, true);
  assert.equal((await w.store.ready(url, 'old', 'o2', proof)).state, 'waiting_to_submit');
  const good = w.sections.get(RUN);
  w.sections.set(RUN, good.slice(0, -9));
  await assert.rejects(w.store.reserve(url, 'old', 'o2', proof, config), {code: 'RUN_UNREADABLE'});
  assert.deepEqual(w.events, []);
});

test('no new application: Apply on the same job skips it with the reason, and its row is there to cancel, also when the person had removed it', async () => {
  for (const row of [true, false]) {
    const w = world({row}), result = await w.controller.enqueue([JOB], 'auto', config);
    assert.equal(result.ok, false);
    assert.match(result.error, /can't be read\. Cancel it in Applying first/);
    assert.deepEqual(result.outcomes.map(each => [each.status, each.reason, each.fault]), [['skipped', UNREADABLE_WORDS, undefined]]);
    assert.deepEqual([w.sections.get(RUN), w.started], [damaged(REOPENED), []]);
    assert.deepEqual([...w.records.values()].map(each => each.background.reason), [UNREAD]);
  }
});

test('Apply in Chrome beside it is refused too', async () => {
  const w = world(), term = {list: () => [...w.records.values()], remove: () => assert.fail('its row stays')};
  const refused = await clearForChrome(url, {term, release: job => w.controller.releaseEnded(job), move: old => moveOut(old, {background: w.controller, read: async () => null, keep: () => assert.fail('nothing is moved')})});
  assert.deepEqual(refused, {ok: false, error: UNREADABLE_WORDS});
});

test('no lost answers: Continue is refused with the reason and the kept form stays', async () => {
  const w = world(), answer = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.deepEqual([answer.ok, answer.code, answer.error], [false, 'run-unreadable', UNREADABLE_WORDS]);
  assert.deepEqual([w.answers(), w.sections.get(RUN), w.records.size], [['one month'], damaged(REOPENED), 1]);
});

test('Cancel ends it, and the job can be applied to again; one whose Submit may have been pressed asks "did it go?" and starts nothing', async () => {
  const w = world();
  await w.poll();
  assert.deepEqual(await w.controller.cancel('old'), {ok: true, closed: true});
  assert.equal(JSON.parse(w.sections.get(RUN)).reason, 'cancelled');
  w.records.delete('old');
  assert.equal((await w.controller.enqueue([JOB], 'auto', config)).ok, true);
  assert.equal(JSON.parse(w.sections.get(RUN)).mode, 'fill', 'what it said about sending by itself is unknown, so the person sends it');

  const pressed = world({reserved: true});
  await pressed.poll();
  assert.deepEqual(await pressed.controller.cancel('old'), {ok: false, why: 'unsure', closed: false});
  assert.equal(pressed.records.get('old').background.reason, 'submission_outcome_unknown');
  const again = await pressed.controller.enqueue([JOB], 'fill', {...config, mode: 'fill'});
  assert.deepEqual([again.ok, again.outcomes[0].status, pressed.started], [false, 'busy', ['browser']], 'the browser of the first poll only');
});

test('its row says so at the first poll, once, and it goes on by itself when the run can be read', async () => {
  const w = world();
  for (let i = 0; i < 3; i += 1) assert.deepEqual((await w.poll()).jobs, []);
  const {background, note} = w.records.get('old');
  assert.deepEqual([background.state, background.reason], ['needs_user_handoff', UNREAD]);
  assert.match(note, /can't be read/);
  assert.deepEqual([said(w).length, w.logs.filter(([line]) => /skipped this poll/.test(line)).length], [1, 0]);
  w.sections.set(RUN, JSON.stringify(REOPENED));   // what the fixed store reads
  const {jobs} = await w.poll();
  assert.deepEqual(jobs.map(job => [job.session, job.mode]), [['old', 'auto']]);
  assert.equal(w.records.get('old').background.state, 'preflight');
  assert.deepEqual(w.answers(), ['one month']);
});

test('a job that stands in the queue under a browser that answers comes back after three minutes and can be continued', async () => {
  const w = world({text: JSON.stringify(REOPENED)});
  await w.controller.sweepStalled();
  w.time.at += HELD_MS;
  await w.controller.sweepStalled();
  const run = JSON.parse(w.sections.get(RUN));
  assert.deepEqual([run.state, run.reason, w.records.get('old').background.reason], ['needs_user_handoff', NOT_STARTED, NOT_STARTED]);
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.deepEqual([result.ok, result.how, w.answers()], [true, 'kept', ['one month']]);
});

test('the report is one failed background attempt with a fixed code, and a report that fails changes nothing', () => {
  const sent = [], start = (...given) => { sent.push(given); return {step: name => sent.push([name]), end: (...end) => sent.push(end)}; };
  const log = () => {}, report = reason => reportStanding(reason, start);
  assert.equal(unreadableRun('one-job', 431, {log, report}).code, 'RUN_UNREADABLE');
  unreadableRun('one-job', 431, {log, report});
  reportStanding(NOT_STARTED, start);
  assert.deepEqual(sent, [['background', 'fill'], ['queue'], ['failed', 'run-unreadable'], ['background', 'fill'], ['queue'], ['failed', 'not-started']]);
  assert.doesNotThrow(() => reportStanding(UNREAD, () => { throw new Error('no tracker'); }));
});
