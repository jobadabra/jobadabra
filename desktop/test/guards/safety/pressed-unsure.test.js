// Guard: safety — an application whose Submit was pressed and never confirmed (owner's run, 13 Dec 2026): without this the same application could be sent twice, by Full automation, the schedule, our servers or a
// button that fills the form again. Only the person's "It was not sent" in the app's own window opens the job again, and then only they press Submit. The store is the real one; made-up jobs, no browser, no site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createCloudSide} from '../../../lib/background-apply-cloud.js';
import {markNotSent} from '../../../lib/job-flags.js';
import {leaveOut, mayTake} from '../../../lib/scheduled-apply.js';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import * as terminals from '../../../lib/terminals.js';
import {cancellable} from '../../../renderer/session-state.js';

const URL1 = 'https://jobs.example.test/1', here = path.resolve(import.meta.dirname, '../../..');
const AUTO = {mode: 'auto', chosenAt: '2026-12-01T10:00:00Z', autoConfirmedAt: '2026-12-01T10:00:01Z', auto: {waitMin: 0}}, FILL = {mode: 'fill', chosenAt: '2026-12-01T10:00:00Z'};
const PROOF = {answer: 'ready', requiredComplete: true, pageCurrent: true, botCheck: false, safe: true, step: 'final', signature: 'form-1', submitControl: 'send'};
const SECTION = 'app-1:Background Apply';

// One job in the real store; `restart()` is the same data in a new run of the app.
function rig() {
  const sections = new Map([['app-1:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], app = {id: 'app-1', url: URL1, stage: 'Kit ready'};
  let id = 0;
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === URL1 ? app : null;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const restart = () => createBackgroundApplyStore({}, {call, now: () => 1000, realNow: () => 1000, uuid: () => `attempt-${++id}`});
  return {restart, events, state: () => JSON.parse(sections.get(SECTION)), put: state => sections.set(SECTION, JSON.stringify(state))};
}
// Submit pressed and no answer: here (Full automation on this computer), or on our servers.
async function pressed({cloud = false} = {}) {
  const r = rig(), store = r.restart();
  await store.queue(URL1, 'run-1', 'auto', AUTO);
  if (cloud) { await store.sendToCloud(URL1, 'run-1'); await store.fromCloud(URL1, 'run-1', {state: 'unknown'}); } else {
    await store.claim(URL1, 'run-1', 'browser');
    await store.ready(URL1, 'run-1', 'browser', PROOF);
    assert.equal((await store.reserve(URL1, 'run-1', 'browser', PROOF, AUTO)).submit, true);
    await store.receipt(URL1, 'run-1', r.state().attempt, false);
  }
  assert.equal(r.state().reason, 'submission_outcome_unknown');
  return r;
}

test('before the person says anything the job starts nowhere, also after a restart', async () => {
  for (const cloud of [false, true]) {
    const r = await pressed({cloud});
    for (const [mode, config] of [['auto', AUTO], ['fill', FILL]]) assert.equal((await r.restart().queue(URL1, 'run-2', mode, config)).session, 'run-1', `${mode}: the old run is kept`);
    assert.equal(await r.restart().ended(URL1), false, 'Apply in Chrome does not start afresh');
  }
});

test('after "It was not sent" the form can be filled again, as often as needed, and only the person can send it', async () => {
  for (const cloud of [false, true]) {
    const r = await pressed({cloud});
    assert.ok(await r.restart().notSent(URL1));
    assert.equal(await r.restart().ended(URL1), true, 'Apply in Chrome starts afresh');
    for (const run of ['run-2', 'run-3']) {
      const store = r.restart(), state = await store.queue(URL1, run, 'fill', FILL);
      assert.deepEqual([state.session, state.state, state.mode], [run, 'queued', 'fill']);
      await store.claim(URL1, run, 'browser');
      assert.equal((await store.ready(URL1, run, 'browser', PROOF)).state, 'ready_for_review', 'it waits for the person');
      assert.equal((await store.reserve(URL1, run, 'browser', PROOF, AUTO)).submit, false);
      assert.equal(await store.sendToCloud(URL1, run), null);
      await store.handoff(URL1, run, 'browser', 'stopped');
    }
  }
});

// A325 (24 Dec 2026): the same application goes on after "No, it wasn't". It is never sent by itself, and a press made after that answer is a press like any other.
test('after "It was not sent" the same application goes on, for the person\'s own Send only, and a later press holds it again', async () => {
  for (const cloud of [false, true]) {
    const r = await pressed({cloud}), carry = mode => r.restart().carryOn(URL1, 'run-1', {mode, pageGone: true});
    assert.equal(await carry('fill'), null, 'before the answer nothing goes on');
    const reserved = r.events.splice(0), said = await r.restart().notSent(URL1);
    if (!cloud) r.events.push(...reserved);   // the settled press's own reservation reaches the store after the answer (reserveBehind)
    assert.deepEqual([said.session, said.mode, said.autoConfirmedAt, said.attempt, said.submittedAt], ['run-1', 'fill', '', '', 0]);
    assert.equal((await carry('auto')).mode, 'fill', 'never back in Full automation');
    const store = r.restart();
    await store.claim(URL1, 'run-1', 'browser');
    assert.equal((await store.ready(URL1, 'run-1', 'browser', PROOF)).state, 'ready_for_review');
    assert.equal((await store.reserve(URL1, 'run-1', 'browser', PROOF, AUTO)).submit, false);
    assert.equal(await store.sendToCloud(URL1, 'run-1'), null);
    assert.equal((await store.personPress(URL1, 'run-1', async () => ({ok: true}))).ok, true, 'their own Send');
    assert.equal(await carry('fill'), null, 'pressed again: it waits for its own answer');
    r.put({...r.state(), state: 'needs_user_handoff', reason: 'stopped', manualOverride: true, attempt: '', submittedAt: 0});   // a Stop saved over the press: only the store's events still know it
    assert.equal(await carry('fill'), null, 'the reserved press counts, whatever the run says');
  }
});

test('a run that only carries the word "not sent", with no press counted, does not go on', async () => {
  const r = rig(), store = r.restart();
  await store.queue(URL1, 'run-1', 'auto', AUTO);
  for (const more of [{reason: 'not_sent'}, {reason: 'not_sent', notSentAt: 5}, {reason: 'stopped', notSentAt: 5}]) {
    r.put({...r.state(), state: 'needs_user_handoff', manualOverride: true, ...more});
    assert.equal(await r.restart().carryOn(URL1, 'run-1', {mode: 'auto', pageGone: true}), null, JSON.stringify(more));
  }
});

test('after "It was not sent" Full automation refuses the job for good: a batch, a later fill\'s end, and a restart', async () => {
  for (const cloud of [false, true]) {
    const r = await pressed({cloud});
    await r.restart().notSent(URL1);
    await assert.rejects(r.restart().queue(URL1, 'run-2', 'auto', AUTO), error => error.code === 'NOT_ELIGIBLE' && /pressed.*yourself/i.test(error.message));
    const store = r.restart();
    await store.queue(URL1, 'run-2', 'fill', FILL); await store.handoff(URL1, 'run-2', '', 'stopped');
    await assert.rejects(r.restart().queue(URL1, 'run-3', 'auto', AUTO), {code: 'NOT_ELIGIBLE'});
  }
});

test('an item already queued for Full automation neither presses nor goes to our servers once the person said "It was not sent"', async () => {
  const r = await pressed({cloud: true});
  await r.restart().notSent(URL1);
  r.put({...r.state(), session: 'run-2', mode: 'auto', state: 'queued', reason: '', manualOverride: false, owner: '', chosenAt: AUTO.chosenAt, autoConfirmedAt: AUTO.autoConfirmedAt});   // as a run queued by another path would be saved
  const store = r.restart();
  assert.equal(await store.sendToCloud(URL1, 'run-2'), null);
  await store.claim(URL1, 'run-2', 'browser'); await store.ready(URL1, 'run-2', 'browser', PROOF);
  assert.deepEqual([(await store.reserve(URL1, 'run-2', 'browser', PROOF, AUTO)).submit, r.state().reason], [false, 'attempt_already_reserved']);
});

test('a scheduled run on our servers cannot take the job, before and after "It was not sent"', async () => {
  for (const said of [false, true]) {
    const r = await pressed(), store = r.restart();
    terminals._reset();
    if (said) await store.notSent(URL1);
    const side = createCloudSide({store, terminals, serial: work => work(), itemFor: id => terminals.get(id), cache() {}, tell() {}, notify() {}, tellAway() {}, log() {}, applied: () => ({add() {}}), now: () => 1000, closeSession: async () => true});
    assert.equal(await side.adopt({url: URL1, session: 'run-2', title: '', company: ''}, AUTO), null);
    assert.notEqual(r.state().state, 'cloud');
  }
});

test('"It was not sent" answers only a press without a confirmation', async () => {
  const r = rig(), store = r.restart();
  assert.equal(await store.notSent(URL1), null, 'never applied to');
  await store.queue(URL1, 'run-1', 'auto', AUTO);
  assert.equal(await store.notSent(URL1), null, 'queued');
  await store.claim(URL1, 'run-1', 'browser'); await store.ready(URL1, 'run-1', 'browser', PROOF); await store.reserve(URL1, 'run-1', 'browser', PROOF, AUTO);
  assert.equal(await store.notSent(URL1), null, 'being sent now');
  await store.receipt(URL1, 'run-1', r.state().attempt, true);
  assert.equal(await store.notSent(URL1), null, 'confirmed by the site');
});

test('both schedules leave the job out from then on', () => {
  let settings = {scheduledApply: {taken: ['https://jobs.example.test/9']}};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
  leaveOut(storage, URL1); leaveOut(storage, URL1);
  assert.deepEqual(settings.scheduledApply.taken, ['https://jobs.example.test/9', URL1]);
  const job = {url: URL1, code: 'J1', status: 'saved', stage: 'Kit ready', kit: true, fit: 90};
  assert.equal(mayTake([job]).length, 1);
  assert.deepEqual(mayTake([job], {taken: settings.scheduledApply.taken}), []);
  assert.deepEqual(markNotSent(storage, {jobs: [{url: URL1}, {url: 'https://jobs.example.test/9'}]}).jobs.map(each => !!each.notSent), [true, false], 'every reader of the job list knows it, so the tab and the report never call it automatic');
  assert.deepEqual(mayTake([{...job, notSent: true}]), [], 'for good: also once the list of jobs taken before has let it go (it keeps the last 500)');
  assert.deepEqual(mayTake([job], {open: () => true}), [], 'and while it waits to be checked: its application is open');
});

// The window's own buttons, over a controller that records what it is asked.
function windowRig(choice) {
  terminals._reset();
  const handlers = new Map(), calls = [], dialogs = [];
  let settings = {};
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, appLog() {}, here, getWindow: () => null, nativeImage: {createFromPath: () => ({})}, extensionGate: () => null, DEMO: false,
    storage: {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}, dialog: {showMessageBox: async (_w, options) => { dialogs.push(options); return {response: choice}; }},
    review: {queueClose() {}, forget() {}}, server: {}, claudeConsent: async () => true, apply: {applyOne: async () => { calls.push('fill again'); return {ok: true}; }},
    pipeline: {unapply: async () => { calls.push('Kit ready'); return {ok: true}; }, setStatus: async (_s, _u, status) => { calls.push(status); return {ok: true}; }},
    background: () => ({notSent: async (url, {keeps} = {}) => { calls.push(`not sent ${url}${keeps ? ' kept' : ''}`); return true; }, cancel: async () => { calls.push('cancel'); return {ok: true}; }, handOver: async () => { calls.push('hand over'); return {ok: true}; }})});
  terminals.startForm({id: 'a', url: URL1, company: 'Northwind'});
  terminals.record('a').background = {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'};
  return {act: (name, ...args) => handlers.get(name)({}, ...args), calls, dialogs, settings: () => settings};
}

test('the window asks "was it sent?": No opens the job again, Yes marks it Applied, Cancel changes nothing', async () => {
  const no = windowRig(1);
  assert.deepEqual(await no.act('sessionFinish', 'a'), {ok: true, submitted: false});
  assert.deepEqual([no.calls, no.settings().scheduledApply.taken, terminals.get('a')], [['Kit ready', `not sent ${URL1}`], [URL1], null]);
  const yes = windowRig(0);
  assert.deepEqual(await yes.act('sessionFinish', 'a'), {ok: true, submitted: true});
  assert.deepEqual(yes.calls, ['applied']);
  const cancel = windowRig(2);
  assert.equal((await cancel.act('sessionFinish', 'a')).cancelled, true);
  assert.deepEqual(cancel.calls, []);
  assert.ok(terminals.get('a'));
  terminals._reset();
});

// Why (owner, 13 Dec 2026, "Yes, remove it (Recommended)"): the button "It was not sent" was followed by the same question once more. The press is the answer.
test('the button "It was not sent" is the answer: no question follows, and it answers only a press without a confirmation', async () => {
  const w = windowRig(2);
  // Why-changed: it ended the session (A325, 24 Dec 2026, live on 0.9.110): owner, 21 Dec 2026: "We never want to reset a sessions. We just want to continue/resume until we get it done."
  assert.deepEqual(await w.act('sessionFinish', 'a', 'notSent'), {ok: true, submitted: false, kept: true});
  assert.deepEqual([w.calls, w.dialogs.length, w.settings().scheduledApply.notSent, terminals.get('a')?.outcome], [[`not sent ${URL1} kept`], 0, [URL1], ''], 'the session stays, its job keeps its stage, and both schedules leave it out');
  const held = windowRig(2);
  terminals.record('a').background = {mode: 'fill', state: 'ready_for_review'};
  assert.equal((await held.act('sessionFinish', 'a', 'notSent')).ok, false, 'a form that was never pressed has no such answer');
  const own = windowRig(2);
  terminals.record('a').background = undefined;
  assert.equal((await own.act('sessionFinish', 'a', 'notSent')).cancelled, true, 'a form in the person\'s own browser is still asked');
  assert.equal(own.dialogs.length, 1);
  // A Send in their own Chrome that nothing confirmed (one owner per application, 4/4): "No" ends the question only. The form may still be open there, so its session and its job stay as they are.
  const sent = windowRig(2);
  terminals.record('a').background = undefined;
  terminals.noteSent('a', 5000);
  assert.equal(terminals.get('a').sentAt, 5000);
  assert.deepEqual(await sent.act('sessionFinish', 'a', 'notSent'), {ok: true, submitted: false, kept: true});
  assert.deepEqual([sent.dialogs.length, sent.calls, terminals.get('a').sentAt], [0, [], 0]);
  for (const answer of ['sent', 'applied', 1, {}]) await assert.rejects(async () => windowRig(0).act('sessionFinish', 'a', answer), /contract/i);
  terminals._reset();
});

test('no other button fills it again: Start again and Open in my browser refuse, Cancel asks the same question, Cancel all leaves it', async () => {
  const w = windowRig(2);
  for (const [name, ...rest] of [['sessionRestart'], ['sessionReopen', false]]) assert.match((await w.act(name, 'a', ...rest)).error, /do not send it again/i, name);
  assert.equal((await w.act('sessionCancel', 'a')).cancelled, true);
  assert.match(w.dialogs[0].message, /^Was the application to Northwind sent\?$/);
  assert.deepEqual(await w.act('sessionsCancelAll'), {ok: true, count: 0});
  assert.deepEqual([w.calls, cancellable(terminals.list())], [[], []]);
  terminals._reset();
});

// A159 (owner, 22 Dec 2026, asked via AskUserQuestion through coordinator 27: "check gmail. if no confirmation email. means not sent. so we can reset the sessinos"): the app itself may say it too, in one place only,
// lib/unknown-settle.js, a day after the press and only on a Gmail check that read the mail (its own guard: test/unit/main/unknown-settle.test.js). The extension still has no such word.
test('only the window, or the Gmail evidence a day later, says "It was not sent": the extension\'s channel has no such word, and only these callers exist', async () => {
  const asked = [], controller = createBackgroundApplyController({settings: () => ({}), saveSettings() {}}, {store: {notSent: async url => { asked.push(url); return null; }, read: async () => null}, browser: {ready: () => true, start: async () => ({owner: 'browser'})}, log() {}});
  for (const word of ['notSent', 'not_sent', 'not-sent']) for (const key of ['action', 'op', 'type', 'event']) await Promise.resolve().then(() => controller.handle({[key]: word, url: URL1, session: 'a', owner: 'browser', reason: 'not_sent'})).catch(() => {});
  assert.deepEqual(asked, []);
  const callers = fs.readdirSync(path.join(here, 'lib')).filter(name => name.endsWith('.js') && /\.notSent\(/.test(fs.readFileSync(path.join(here, 'lib', name), 'utf8')));
  assert.deepEqual(callers.sort(), ['apply-handlers.js', 'background-apply-controller.js', 'session-handlers.js', 'unknown-settle.js']);
});

test('the extension cannot write the person\'s word as a hand-off reason', async () => {
  const r = rig(), store = r.restart();
  await store.queue(URL1, 'run-1', 'auto', AUTO); await store.claim(URL1, 'run-1', 'browser');
  await store.handoff(URL1, 'run-1', 'browser', 'not_sent');
  assert.equal(r.state().notSentAt, undefined);
  assert.equal((await r.restart().queue(URL1, 'run-2', 'fill', FILL)).session, 'run-1', 'still held for the person');
});
