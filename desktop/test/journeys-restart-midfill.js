// Reproduce an update interrupting a partial fill with no ready judgment or saved form.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {GIVE_UP_MS} from '../lib/browser-unanswered.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {createFormKeeper} from '../lib/kept-forms-keeper.js';
import {KIT_SECTION} from '../lib/store/kit-section.js';
import {sessionDuration} from '../renderer/session-state.js';

const url = 'https://jobs.example.test/role', session = 'original-session', owner = 'restarted-browser';
const beforeUpdate = Date.parse('2026-12-18T08:15:00Z'), restart = beforeUpdate + 8 * 3600000;
const original = {mode: 'auto', chosenAt: 'original-choice', autoConfirmedAt: 'original-confirmation'};
const current = {mode: 'fill', chosenAt: 'later-choice', autoConfirmedAt: 'later-confirmation', auto: {waitMin: 10}};
const final = {answer: 'ready', step: 'final', submitControl: 'Submit', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, confidence: 1};

async function world({mode = 'auto', phase = 'filling', configure = async () => {}, batch = original, keeper = null} = {}) {
  let time = beforeUpdate, proofId = 0;
  const app = {id: 'fictional-app', url, stage: 'Kit ready'};
  const sections = new Map([[KIT_SECTION, '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === url ? app : null;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return; }
    if (entity === 'events' && method === 'list') return events.filter(event => event.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const makeStore = () => createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => 'fixture-attempt'});
  const old = makeStore();
  await old.queue(url, session, mode, {...batch, mode});
  if (phase !== 'queued') await old.claim(url, session, 'old-browser');
  if (phase === 'filling') await old.checkpoint(url, session, 'old-browser', {...final, step: 'middle'});
  await configure({old, events, sections, app});
  const saved = await old.read(url);
  const record = {id: session, url, startedAt: new Date(beforeUpdate).toISOString(), background: {...saved}};
  const logs = [];
  const terminals = {list: () => [record], record: id => id === session ? record : null, report: () => {}};
  time = restart;
  const store = makeStore();
  const controller = createBackgroundApplyController({}, {store, terminals, keeper, started: restart, now: () => time, stop: () => false,
    config: () => current, token: () => 'fictional', uuid: () => `fresh-proof-${++proofId}`, notify: () => {}, waiting: {add: () => {}},
    log: (...args) => logs.push(args), browser: {start: async () => ({owner}), wake: () => {}},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  /** The app started once more, `ms` later, over the same store and list: -> its controller. */
  const again = ms => { time += ms; return createBackgroundApplyController({}, {store: makeStore(), terminals, keeper, started: time, now: () => time, stop: () => false, config: () => current, token: () => 'fictional', uuid: () => `later-proof-${++proofId}`,
    notify: () => {}, waiting: {add: () => {}}, log: (...args) => logs.push(args), browser: {start: async () => ({owner}), wake: () => {}}, reader: {busy: () => false, take: () => null, takeEnded: () => []}}); };
  return {store, controller, record, events, logs, again, advance: ms => { time += ms; }};
}

const poll = controller => controller.handle({action: 'poll', owner});
const proofPayload = {action: 'ready', session, owner, requiredComplete: true, factsOnly: true, pageCurrent: true, safe: true};

test('an update resumes a partial fill with its own confirmation and starts the full wait on fresh proof', async () => {
  const {store, controller, record, events, advance} = await world();
  controller.markUpdatedStart([session]);

  const launched = await poll(controller);
  assert.deepEqual(launched.jobs.map(({session, mode, restored, resumed}) => [session, mode, restored, resumed]), [[session, 'auto', true, true]]);
  assert.equal(record.background.restored, false, 'a partial fill uses the normal progress card, which makes no promise about lost edits or sending');
  assert.deepEqual(launched.checks, []);
  assert.deepEqual(launched.handoffs, []);
  const state = await store.read(url);
  assert.deepEqual([state.session, state.owner, state.chosenAt, state.autoConfirmedAt, state.readyAt], [session, owner, original.chosenAt, original.autoConfirmedAt, 0]);
  assert.equal((await controller.handle({...proofPayload, proof: 'pre-restart-proof'})).recheck, true);
  assert.deepEqual(await controller.sweepInterrupted(), [], 'the startup sweep leaves the claimed recovery alone');
  assert.deepEqual((await poll(controller)).checks, []);

  const check = async () => {
    const {proof} = await controller.judgment({background: {session, owner}, sketch: {url}}, final);
    return controller.handle({...proofPayload, proof});
  };
  const waiting = await check();
  assert.equal(waiting.submit, false);
  assert.equal(waiting.dueAt, restart + 10 * 60000);
  advance(10 * 60000 - 1);
  assert.deepEqual((await poll(controller)).checks, []);
  assert.equal((await check()).submit, false);
  assert.equal(events.length, 0);
  advance(1);
  assert.deepEqual((await poll(controller)).checks, [{session}]);
  assert.equal((await check()).submit, true, 'returns a one-shot permit to this fixture, with no browser or click');
  assert.equal(events.length, 1);
});

test('the startup sweep resumes a queued Background fill, and records one privacy-safe reason if it stalls', async () => {
  const {store, controller, logs, advance} = await world({phase: 'queued', mode: 'fill'});
  controller.markUpdatedStart([session]);
  assert.deepEqual(await controller.sweepInterrupted(), []);
  const results = await poll(controller);
  assert.deepEqual(results.jobs.map(({session, mode}) => [session, mode]), [[session, 'fill']]);
  for (let minute = 0; minute < GIVE_UP_MS / 60000; minute++) {   // the browser answers, so the fill has its full term (lib/browser-unanswered.js createFillWatch)
    assert.deepEqual(await controller.sweepStalled(), []);
    advance(60000);
  }
  assert.deepEqual(await controller.sweepStalled(), [session]);
  assert.deepEqual(await controller.sweepStalled(), []);
  assert.equal((await store.read(url)).reason, 'no_progress');
  assert.deepEqual(logs.filter(([, , data]) => data?.reason === 'no_progress').map(([, , data]) => data), [{session, mode: 'fill', reason: 'no_progress'}]);
});

test('an update never resumes work with a Stop, a manual gate or a possible prior press', async t => {
  const handoff = reason => ({old}) => old.handoff(url, session, 'old-browser', reason);
  const ready = ({old}) => old.ready(url, session, 'old-browser', {...final, signature: 'old-page'});
  const press = async ({old}) => {
    await ready({old});
    return old.reserve(url, session, 'old-browser', {...final, signature: 'old-page'}, {auto: {waitMin: 0}});
  };
  const cases = [
    ['Stop', {configure: handoff('stopped')}, 'stopped'],
    ['Cancel', {configure: handoff('cancelled')}, 'cancelled'],
    ['manual gate', {configure: handoff('captcha_runtime')}, 'captcha_runtime'],
    ['missing confirmation', {batch: {...original, autoConfirmedAt: ''}}, 'app_updated'],
    ['already applied', {configure: ({app}) => { app.stage = 'Applied'; }}, 'app_updated'],
    ['unknown receipt', {configure: press}, 'submission_outcome_unknown'],
    ['prior reservation on a stale filling record', {configure: ({events}) => events.push({app_id: 'fictional-app', kind: 'Background submit reserved'})}, 'submission_outcome_unknown'],
    ['previous submit', {configure: async ({old}) => {
      const {attempt} = await press({old});
      await old.receipt(url, session, attempt, true);
    }}, undefined],
  ];
  for (const [label, options, reason] of cases) await t.test(label, async () => {
    const {store, controller} = await world(options);
    controller.markUpdatedStart([session]);
    const result = await poll(controller);
    assert.deepEqual(result.jobs, []);
    assert.deepEqual(result.checks, []);
    assert.equal((await store.read(url)).reason, reason);
  });
  const stopped = await world();
  stopped.record.stuck = 'stopped';
  stopped.controller.markUpdatedStart([session]);
  assert.deepEqual((await poll(stopped.controller)).jobs, []);
  assert.equal((await stopped.store.read(url)).reason, 'stopped');
  const otherSession = await world({configure: async ({old, sections}) => {
    const existing = await old.read(url);
    sections.set('Background Apply', JSON.stringify({...existing, session: 'different-session'}));
  }});
  otherSession.controller.markUpdatedStart([session]);
  assert.deepEqual((await poll(otherSession.controller)).jobs, []);
  assert.equal((await otherSession.store.read(url)).session, 'different-session');
});

// Owner, 19 Dec 2026, asked via AskUserQuestion: "Yes, always continue (Recommended)": "An unfinished Background or Full automation job continues by itself after any restart, an update, a crash or the person's own quit, in its own mode
// with its own confirmation, through the same Submit gate." Until then a quit was a Stop, and a form already counting down ended at an update too.
test('the person\'s own quit, and an update during the countdown, both start the form over with a full new wait', async t => {
  const counting = {configure: ({old}) => old.ready(url, session, 'old-browser', {...final, signature: 'old-page'})};
  for (const [label, options, update] of [['a quit while filling', {}, false], ['a quit during the countdown', counting, false], ['an update during the countdown', counting, true]]) await t.test(label, async () => {
    const {store, controller, record, events} = await world(options);
    if (update) controller.markUpdatedStart([session]);
    const {jobs, checks, handoffs} = await poll(controller);
    assert.deepEqual([jobs.map(job => [job.session, job.mode]), checks, handoffs], [[[session, 'auto']], [], []]);
    const state = await store.read(url);
    assert.deepEqual([state.autoConfirmedAt, state.readyAt, record.background.dueAt], [original.autoConfirmedAt, 0, 0]);
    const {proof} = await controller.judgment({background: {session, owner}, sketch: {url}}, final);
    const first = await controller.handle({...proofPayload, proof});
    assert.deepEqual([first.submit, first.dueAt], [false, restart + 10 * 60000], 'the whole wait again, so the person can still stop it');
    assert.equal(events.length, 0);
  });
});

// ae's case, via coordinator 27, 19 Dec 2026: the list is saved 1.5 s after a change, so a kill right after a Stop leaves the card at Ready while the store says stopped.
test('a Stop saved just before the app was killed wins over a card that still says Ready', async () => {
  const {store, controller, record} = await world({configure: async ({old}) => {
    await old.ready(url, session, 'old-browser', {...final, signature: 'old-page'});
    await old.handoff(url, session, 'old-browser', 'stopped', undefined, 'user');
  }});
  record.background = {state: 'ready_for_review', mode: 'auto', manualOverride: false, reason: ''};
  assert.deepEqual(await controller.sweepInterrupted(), []);
  assert.deepEqual([record.background.state, record.background.reason, record.background.stopSource], ['needs_user_handoff', 'stopped', 'user'], 'the card follows the store before any browser asks');
  const {jobs, checks} = await poll(controller);
  assert.deepEqual([jobs, checks, (await store.read(url)).reason], [[], [], 'stopped']);
});

test('only saved answers from the same session, job and checkpoint can refill a resumed form', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cx-midfill-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const kept = createKeptForms(dir, {now: () => restart});
  const keeper = createFormKeeper({kept, page: async () => null, send: async () => { throw new Error('fixture never sends browser commands'); }});
  const checkpoint = 'https://jobs.example.test/form?role=1', otherJob = 'https://jobs.example.test/other';
  const field = {field: 'favorite', label: 'Favorite color', type: 'text'};
  const capture = value => ({url: checkpoint, snapshot: {fields: [{...field, id: field.field, value}]}});
  const marked = address => address + '#jobpilotto-fill=' + session;
  kept.save(session, otherJob, capture('Other role'));
  assert.equal(keeper.has(session, url), false);
  assert.equal(kept.answersFor(marked(checkpoint), [field], url), null);
  kept.save(session, url, capture('Blue'));
  const {controller} = await world({keeper});
  controller.markUpdatedStart([session]);
  assert.deepEqual((await poll(controller)).jobs.map(({mode, restored}) => [mode, restored]), [['auto', true]]);
  assert.equal(kept.answersFor(marked(checkpoint.replace('role=1', 'role=2')), [field], url), null);
  assert.equal(kept.answersFor(marked(checkpoint) + '-other', [field], url), null);
  const [answer] = kept.answersFor(marked(checkpoint), [field], url).answers;
  assert.equal(answer.value, 'Blue');
  assert.ok(answer.recheck, 'the saved answer still goes through its one-time check');
  const verdict = [{key: answer.recheck, answer: {...answer, value: 'Checked blue'}}];
  assert.equal(kept.markChecked(marked(checkpoint), verdict, otherJob), 0, 'a different job cannot update the kept answer');
  assert.equal(kept.markChecked(marked(checkpoint), verdict, url), 1);
  const [checked] = kept.answersFor(marked(checkpoint), [field], url).answers;
  assert.deepEqual([checked.value, checked.recheck], ['Checked blue', undefined]);
});

// The owner's live test of 0.9.87 (A130, 22 Dec 2026): the log of a form reopened after days said "Filling · 74h 54m", 27 s into its run.
test('a form reopened after a restart is timed from its reopening, not from the application\'s first start', async () => {
  const {controller, record} = await world({mode: 'fill'});
  controller.markUpdatedStart([session]);
  await poll(controller);
  assert.equal(record.background.state, 'preflight', 'the app is at work on it again');
  assert.equal(record.background.runAt, restart);
  assert.equal(sessionDuration(record, restart + 27000), '27s');
  assert.equal(sessionDuration({...record, background: {...record.background, runAt: 0}}, restart + 27000), '8h 00m', 'what it said before: the time since the first start');
});

// A136 as the owner changed it (24 Dec 2026, asked with choices: "Yes, once by itself"; before: "Say why, wait for you", which the 'manual gate' row above still holds for a form with no kept answers).
test('a filled form that waited at a site\'s check: after a restart it is opened once by itself, in Background; the check stands again, and the next restart leaves it to the person', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cp-check-once-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const kept = createKeptForms(dir, {now: () => restart});
  const keeper = createFormKeeper({kept, page: async () => null, send: async () => { throw new Error('fixture never sends browser commands'); }});
  kept.save(session, url, {url: 'https://jobs.example.test/form?role=1', snapshot: {fields: [{field: 'favorite', id: 'favorite', label: 'Favorite color', type: 'text', value: 'Blue'}]}});
  const atCheck = ({old}) => old.handoff(url, session, 'old-browser', 'captcha_runtime');   // words-ok: our own hand-off reason id
  const {store, controller, record, again} = await world({keeper, configure: atCheck});   // queued as Full automation, confirmed
  await controller.sweepInterrupted();   // the app's own look at start, which reads the forms already handed over too
  const opened = await poll(controller);
  assert.deepEqual(opened.jobs.map(job => [job.session, job.mode, job.restored]), [[session, 'fill', true]], 'opened again, never as Full automation');
  assert.equal(opened.jobs[0].held, undefined, 'not sent as a held start: the hidden browser refuses those over a row it keeps at a check, and the page would never open (found by the apply journey, 24 Dec 2026)');
  assert.deepEqual([(await store.read(url)).autoConfirmedAt, record.background.reopeningNeeds], ['', true], 'no confirmation to send with, and still the person\'s on the list');
  await controller.handle({action: 'manual', session, owner, reason: 'captcha_runtime'});   // the check stands again   // words-ok: our own hand-off reason id
  assert.equal((await store.read(url)).reason, 'captcha_runtime');   // words-ok: our own hand-off reason id
  const next = again(3600000);
  await next.sweepInterrupted();
  const later = await poll(next);
  assert.deepEqual([later.jobs, (await store.read(url)).reason, (await store.read(url)).manualOverride], [[], 'captcha_runtime', true], 'not a second time by itself');   // words-ok: our own hand-off reason id
});
