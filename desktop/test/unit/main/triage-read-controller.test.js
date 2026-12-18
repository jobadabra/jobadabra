// The controller's triage read: handed to the extension only when no application is open, answered through the same route, never a store row or a session (lib/background-apply-controller.js, lib/triage-reader.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {markedSession} from '../../../lib/session-tab.js';
import {createTriageReader} from '../../../lib/triage-reader.js';

const make = ({open = [], ready = true, startGate = null, wakes = [], reader} = {}) => {
  const calls = [], starts = [];
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => null, queue: () => calls.push('store.queue'), claim: () => calls.push('store.claim')},
    browser: {ready: () => ready, start: async () => { starts.push('start'); await startGate; return {owner: 'o1'}; }, wake: async () => { wakes.push('wake'); return true; }},
    ...(reader ? {reader} : {}),
    terminals: {list: () => open, byUrl: () => null, startForm: () => calls.push('terminals.startForm'), record: () => null, report: () => {}},
    config: () => ({}), log: () => {}, token: () => 'fictional', port: 1});
  return {controller, calls, starts};
};
const poll = controller => controller.handle({action: 'poll', owner: 'o1'});

test('a queued read reaches the extension as a read command that carries the session mark, and its report resolves the read', async () => {
  const {controller, calls} = make(), pending = controller.triageRead({url: 'https://jobs.example.test/a'});
  const {jobs} = await poll(controller);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'read');
  assert.equal(markedSession(jobs[0].url), jobs[0].session, 'the tab address names the read');
  assert.deepEqual((await poll(controller)).jobs, [], 'one read is out at a time');
  const answer = await controller.handle({action: 'triage-read', owner: 'o1', session: jobs[0].session, botCheck: false, loginWall: true, accountCreation: false});
  assert.deepEqual(answer, {ok: true});
  assert.deepEqual(await pending, {eligible: true, captcha: false, login: true, accountCreation: false, allFactsSaved: null});
  assert.deepEqual(calls, [], 'no store row, no session, no claim');
});

test('every read asks the browser to start, so a hidden browser that closed since the last read is launched again', async () => {
  const {controller, starts} = make();
  const first = controller.triageRead({url: 'https://jobs.example.test/first'});
  await poll(controller);   // the app now knows its owner
  const before = starts.length;
  const second = controller.triageRead({url: 'https://jobs.example.test/second'});
  await new Promise(resolve => setImmediate(resolve));
  try {
    assert.equal(starts.length, before + 1, 'start is idempotent and cheap; a read must not trust an owner remembered from a browser that may be gone');
  } finally {
    controller.cancelTriage();
    await Promise.all([first, second]);
  }
});

test('a Cancel pressed while the browser is starting drops that read: it is never queued behind the Cancel', async () => {
  let open; const startGate = new Promise(resolve => { open = resolve; });
  const {controller} = make({startGate}), pending = controller.triageRead({url: 'https://jobs.example.test/slow'});
  controller.cancelTriage();
  open();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual((await poll(controller)).jobs, [], 'nothing is handed to the extension after Cancel');
  assert.equal(await pending, null, 'the read ends unread');
});

test('a read is never handed out while an application is open, and never starts beside one', async () => {
  const held = {id: 's1', url: 'https://jobs.example.test/held', background: {}};
  const {controller} = make({open: [held]});
  assert.deepEqual(await controller.triageRead({url: 'https://jobs.example.test/b'}), {unreadable: true, why: 'busy'}, 'refused at once, not queued');
  const {jobs} = await poll(controller);
  assert.deepEqual(jobs, []);
});

test('a read goes out beside applications that only wait for the person, and not beside one still being filled or sent', async () => {
  const held = (id, state) => ({id, url: `https://jobs.example.test/${id}`, background: {mode: 'fill', state}});
  const waiting = [held('h1', 'ready_for_review'), held('h2', 'needs_user_handoff'), held('h3', 'manual_submit_required')];
  const {controller, calls} = make({open: waiting});
  assert.equal(controller.canRead(), true);
  const pending = controller.triageRead({url: 'https://jobs.example.test/new'});
  const {jobs} = await poll(controller);
  assert.deepEqual(jobs.map(job => job.mode), ['read'], 'handed out, and no held form is touched');
  assert.deepEqual(calls, []);
  controller.cancelTriage();
  await pending;
  for (const state of ['queued', 'preflight', 'filling', 'waiting_to_submit', 'submitting', undefined]) {
    const busy = make({open: [...waiting, held('h4', state)]}).controller;
    assert.equal(busy.canRead(), false, String(state));
    assert.equal(busy.cannotRead(), 'busy', String(state));
    assert.deepEqual(await busy.triageRead({url: 'https://jobs.example.test/new'}), {unreadable: true, why: 'busy'}, String(state));
  }
  assert.equal(make({ready: false}).controller.canRead(), false, 'no browser, no read');
});

test('without the downloaded browser a read says so and starts nothing', async () => {
  const {controller} = make({ready: false});
  assert.equal(controller.cannotRead(), 'noBrowser');
  assert.deepEqual(await controller.triageRead({url: 'https://jobs.example.test/c'}), {unreadable: true, why: 'noBrowser'});
});

test('a report from another owner or for another session changes nothing', async () => {
  const {controller} = make(), pending = controller.triageRead({url: 'https://jobs.example.test/d'});
  const {jobs} = await poll(controller);
  assert.deepEqual(await controller.handle({action: 'triage-read', owner: 'stranger', session: jobs[0].session, botCheck: false}), {ok: false});
  assert.deepEqual(await controller.handle({action: 'triage-read', owner: 'o1', session: 'other', botCheck: false}), {ok: false});
  controller.cancelTriage();
  assert.equal(await pending, null);
});

test('Cancel ends a read that is out', async () => {
  const {controller} = make(), pending = controller.triageRead({url: 'https://jobs.example.test/e'});
  await poll(controller);
  assert.equal(controller.cancelTriage(), 1);
  assert.equal(await pending, null);
});

test('Cancel tells the extension to close the page of the read it ended, once (#2624)', async () => {
  const {controller} = make(), pending = controller.triageRead({url: 'https://jobs.example.test/f'});
  const {jobs} = await poll(controller);
  controller.cancelTriage();
  await pending;
  assert.deepEqual((await poll(controller)).closes, [{session: jobs[0].session}], 'the poll names the read to close');
  assert.deepEqual((await poll(controller)).closes, [], 'and only once');
});

test('an application waits for a read that is out, and is claimed on the next poll once the read ended', async () => {
  const queued = {id: 's2', url: 'https://jobs.example.test/q', background: {}};
  let open = [], claims = 0;
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => ({session: 's2', state: 'queued', mode: 'background'}), claim: async () => { claims += 1; return {ok: true, state: {mode: 'background'}}; }},
    browser: {ready: () => true, start: async () => ({owner: 'o1'})},
    terminals: {list: () => open, byUrl: () => null, record: () => null, report: () => {}},
    config: () => ({mode: 'background'}), log: () => {}, token: () => 'fictional', port: 1});
  const pending = controller.triageRead({url: 'https://jobs.example.test/a'});
  assert.equal((await poll(controller)).jobs[0].mode, 'read', 'the read is out');
  open = [queued];   // the person starts an application while the read is out
  assert.deepEqual((await poll(controller)).jobs, [], 'no claim and no second read while a read is out');
  assert.equal(claims, 0);
  controller.cancelTriage();
  await pending;
  assert.deepEqual((await poll(controller)).jobs.map(job => job.session), ['s2'], 'the application starts once the read ended');
  assert.equal(claims, 1);
});

// Why (13 Dec 2026, measured in the practice app): Apply pressed on 3 jobs quickly queued the first application while the other two form reads still waited. The application waited for the reads
// and the reads for the application, until both reads timed out at 150 s.
const besideReads = async state => {
  const item = {id: 's3', url: 'https://jobs.example.test/first', background: {mode: 'auto', state}};
  let open = [], claims = 0;
  const reader = createTriageReader({now: () => 0, set: () => 0, clear: () => {}});   // a clock that never moves: nothing here may be freed by a timeout
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => ({session: 's3', state, mode: 'auto'}), claim: async () => { claims += 1; return {ok: true, state: {session: 's3', state: 'preflight', mode: 'auto'}}; }},
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: async () => true}, reader,
    terminals: {list: () => open, byUrl: () => null, record: () => null, report: () => {}},
    config: () => ({mode: 'auto'}), log: () => {}, token: () => 'fictional', port: 1});
  const reads = [2, 3].map(n => controller.triageRead({url: `https://jobs.example.test/read-${n}`}));
  await new Promise(resolve => setImmediate(resolve));   // both reads are in the queue
  open = [item];
  return {controller, reads, claims: () => claims};
};

test('reads already waiting go out beside an application that is only queued, and the application starts right after them, with no clock', async () => {
  const {controller, reads, claims} = await besideReads('queued');
  try {
    for (const n of [2, 3]) {
      const {jobs} = await poll(controller);
      assert.deepEqual(jobs.map(job => [job.mode, job.url.split('#')[0]]), [['read', `https://jobs.example.test/read-${n}`]], `poll ${n - 1} hands out the waiting read`);
      assert.deepEqual((await poll(controller)).jobs, [], 'while it is out: no second read, no application');
      assert.equal(controller.canRead(), false, 'a new read is still refused, so reads can never hold the application back for good');
      assert.deepEqual(await controller.triageRead({url: 'https://jobs.example.test/late'}), {unreadable: true, why: 'busy'});
      await controller.handle({action: 'triage-read', owner: 'o1', session: jobs[0].session, simple: true});
    }
    assert.equal(claims(), 0);
    assert.deepEqual((await poll(controller)).jobs.map(job => [job.session, job.mode]), [['s3', 'auto']], 'the next poll starts the application');
    assert.equal(claims(), 1);
  } finally {
    controller.cancelTriage();
    await Promise.all(reads);
  }
});

test('a read already waiting still never goes out beside an application being opened, filled or sent, or in an unknown state', async () => {
  for (const state of ['preflight', 'filling', 'waiting_to_submit', 'submitting', undefined]) {
    const {controller, reads} = await besideReads(state);
    try { assert.deepEqual((await poll(controller)).jobs, [], String(state)); } finally {
      controller.cancelTriage();
      await Promise.all(reads);
    }
  }
});

// #3519: the extension tells the app which step a read is on; the app tells the Jobs window and writes where the read's time went to app.log.
test('a step report reaches the window, and the finished read writes one app.log line with where its time went', async () => {
  const lines = [], windowEvents = [];
  const {setWindowSignal} = await import('../../../lib/server-hooks.js');
  setWindowSignal((channel, payload) => windowEvents.push([channel, payload]));
  try {
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => null}, browser: {ready: () => true, start: async () => ({owner: 'o1'})},
    terminals: {list: () => [], byUrl: () => null, record: () => null, report: () => {}}, config: () => ({}), log: (...line) => lines.push(line), token: () => 'fictional', port: 1});
  const pending = controller.triageRead({url: 'https://jobs.example.test/steps'});
  const {jobs} = await poll(controller);
  assert.deepEqual(await controller.handle({action: 'triage-step', owner: 'o1', session: jobs[0].session, step: 'judging'}), {ok: true});
  assert.deepEqual(await controller.handle({action: 'triage-step', owner: 'o1', session: jobs[0].session, step: 'bogus'}), {ok: false});
  await controller.handle({action: 'triage-read', owner: 'o1', session: jobs[0].session, botCheck: false, loginWall: false, accountCreation: false});
  await pending;
  assert.deepEqual(windowEvents.map(([channel, payload]) => [channel, payload.step]), [['triageStep', 'browser'], ['triageStep', 'queued'], ['triageStep', 'opening'], ['triageStep', 'judging']]);
  const summary = lines.find(line => line[1] === 'triage: read finished')?.[2];
  assert.equal(summary?.url, 'https://jobs.example.test/steps');
  assert.equal(summary?.outcome, 'read');
  for (const key of ['totalMs', 'queueMs', 'openMs', 'judgeMs', 'planMs']) assert.equal(typeof summary[key], 'number', key);
  } finally { setWindowSignal(() => {}); }
});

// Why (10 Nov 2026, night burn-in 42721065574 + after-merge 42719857151): the hidden browser's extension asked for a queued read only on its 30 s tab report, so every read
// after the first waited 24-27 s (queueMs) for a look of 1.4-1.7 s. A queued read now wakes the owned worker's poll at once.
test('a queued read wakes the hidden browser at once, so the extension takes it without waiting for its 30 s report', async () => {
  const wakes = [], {controller} = make({wakes}), pending = controller.triageRead({url: 'https://jobs.example.test/wake'});
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(wakes, ['wake'], 'one wake per queued read');
    const {jobs} = await poll(controller);
    assert.equal(jobs[0]?.mode, 'read', 'the read the wake was for is the one handed out');
  } finally {
    controller.cancelTriage();
    await pending;
  }
});

test('a check of 4 jobs on a fake clock: each read is handed out when it is queued (queueMs 0, was up to 30 s each), so 4 reads take 6 s, not about 2 min', async () => {
  const LOOK_MS = 1500, REPORT_MS = 30000;   // a measured light look; the extension's tab report period (extension/report-alarm.js, Chrome's shortest alarm)
  let t = 0;
  const done = [], wakes = [];
  const reader = createTriageReader({now: () => t, set: () => 0, clear: () => {}, onDone: summary => done.push(summary)});
  const {controller} = make({wakes, reader});
  for (const n of [1, 2, 3, 4]) {
    const before = wakes.length, pending = controller.triageRead({url: `https://jobs.example.test/check-${n}`});
    await new Promise(resolve => setImmediate(resolve));
    if (wakes.length === before) t = Math.floor(t / REPORT_MS + 1) * REPORT_MS;   // not woken: the read waits for the extension's next report
    const {jobs} = await poll(controller);
    t += LOOK_MS;
    await controller.handle({action: 'triage-read', owner: 'o1', session: jobs[0].session, simple: true});
    await pending;
  }
  assert.deepEqual(done.map(summary => summary.queueMs), [0, 0, 0, 0], 'no read waits for a report');
  assert.equal(t, 4 * LOOK_MS, 'the check takes its reads, nothing else');
});

test('a read queued while another is out wakes the browser when that one is reported, not at the next 30 s report (/code-review of the wake)', async () => {
  const wakes = [], {controller} = make({wakes});
  const first = controller.triageRead({url: 'https://jobs.example.test/out'});
  const [out] = (await (async () => { await new Promise(resolve => setImmediate(resolve)); return poll(controller); })()).jobs;
  const second = controller.triageRead({url: 'https://jobs.example.test/queued'});
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(wakes, ['wake'], 'queued behind a read that is out: no wake yet, the extension could not take it');
    await controller.handle({action: 'triage-read', owner: 'o1', session: out.session, simple: true});
    await first;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(wakes, ['wake', 'wake'], 'the read out ended: the queued one wakes the browser');
    assert.equal((await poll(controller)).jobs[0]?.url.split('#')[0], 'https://jobs.example.test/queued');
  } finally {
    controller.cancelTriage();
    await second;
  }
});

// Why (13 Dec 2026, live check on a busy Mac): polls took 18-27 s, and a read's news waited behind them past its 30 s.
test('a read\'s news is taken while a poll is still at work, and a read the app gave up on hears that it is over', async () => {
  let free; const gate = new Promise(resolve => { free = resolve; }), slowStart = {};
  const {controller} = make(slowStart), pending = controller.triageRead({url: 'https://jobs.example.test/news'});
  const {jobs: [{session}]} = await poll(controller);
  let turnOver = false;
  const turn = controller.handOver('nobody', () => gate).then(() => { turnOver = true; });   // a turn of the app's own queue
  assert.deepEqual(await controller.handle({action: 'triage-step', owner: 'o1', session, step: 'opened'}), {ok: true});
  assert.equal(turnOver, false, 'answered before the turn that was there first');
  assert.deepEqual(await controller.handle({action: 'triage-step', owner: 'wrong', session, step: 'looking'}), {ok: false}, 'another owner changes nothing');
  controller.cancelTriage();
  assert.equal(await pending, null);
  assert.deepEqual(await controller.handle({action: 'triage-step', owner: 'o1', session, step: 'pressing'}), {ok: false, over: true});
  free(); await turn;
});

test('the opened tab and the second try are in app.log, not in the dialog\'s steps', async () => {
  const lines = [], windowEvents = [];
  const {setWindowSignal} = await import('../../../lib/server-hooks.js');
  setWindowSignal((channel, payload) => windowEvents.push(payload.step));
  try {
    const controller = createBackgroundApplyController({}, {
      store: {read: async () => null}, browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: async () => true},
      terminals: {list: () => [], byUrl: () => null, record: () => null, report: () => {}}, config: () => ({}), log: (...line) => lines.push(line), token: () => 'fictional', port: 1});
    const pending = controller.triageRead({url: 'https://jobs.example.test/log'});
    const {jobs: [{session}]} = await poll(controller);
    await controller.handle({action: 'triage-step', owner: 'o1', session, step: 'opened'});
    await controller.handle({action: 'triage-read', owner: 'o1', session, unreadable: true, opened: false});
    controller.cancelTriage();
    await pending;
    assert.deepEqual(lines.filter(line => line[1] === 'triage: read step').map(line => line[2].step), ['opening', 'opened', 'again']);
    assert.deepEqual(windowEvents, ['browser', 'queued', 'opening']);
  } finally { setWindowSignal(() => {}); }
});
