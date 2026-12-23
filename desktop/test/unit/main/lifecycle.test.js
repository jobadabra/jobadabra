// Exercise the actual lifecycle callbacks with fake Electron and pipeline services.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {claimInstance, startWhenReady, installQuitHandling} from '../../../lib/lifecycle.js';
import {askedBy} from '../../../lib/quit-asker.js';
import {takeUpdateRecovery} from '../../../lib/update-apply-recovery.js';
import {startAutoSend} from '../../../lib/ready-auto.js';

function fixture({now = Date.now, choice = 0, busy = {kind: 'search'}, queue = [], sessions = [], listed = [], important = [], importantDone = Promise.resolve(), platform = 'darwin', ask = false, demo = false, smoke = false, dataJob = false, hasEngines = false, settings = {}} = {}) {
  const calls = [], handlers = {}, asked = [];
  let drain, timeout, engines = hasEngines;
  const idle = new Promise(resolve => { drain = resolve; });
  const app = {on: (event, fn) => { handlers[event] = fn; }, quit: () => calls.push('quit')};
  const storage = {settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); calls.push(patch); }};
  const window = {show: () => calls.push('show'), isDestroyed: () => false};
  const beforeQuit = installQuitHandling({app, platform, now, state: () => ({storage, window, demo, smoke}),
    pipeline: {running: () => busy, queued: () => queue, taskName: () => 'Search', freezeQueue: value => { assert.equal(value, storage); calls.push('freeze'); },
      stopRunning: () => { calls.push('stop'); engines = false; return Promise.resolve(); }, hasChildren: () => engines, whenIdle: () => idle},
    terminals: {running: () => sessions, list: () => listed, label: () => 'Company', shutdown: () => calls.push('shutdown')},
    critical: {labels: () => important, whenDone: () => importantDone},
    dataRunning: () => dataJob, stopDataJob: () => { calls.push('stop-data'); dataJob = false; return Promise.resolve(); },
    shouldAskOnQuit: () => ask, askWhyLeaving: () => calls.push('ask'),
    showDialog: (_parent, options) => { calls.push(options.buttons); return choice; }, icon: () => ({}), getWindows: () => [window],
    toWindow: (...args) => calls.push(args), notify: (...args) => calls.push(args), onCancel: () => calls.push('cancelled'), log: (area, text, data) => { if (text === 'quit asked') asked.push(data.by); }, later: (fn, ms) => { timeout = fn; assert.equal(ms, 300000); },
  });
  return {app, handlers, calls, asked, drain, idle, storage, timeout: () => timeout(), underWay: () => beforeQuit.underWay(), quit: () => beforeQuit({preventDefault: () => calls.push('prevent')})};
}

test('quit when done notifies, waits for idle, and allows the final quit without prompting again', async () => {
  const f = fixture(); f.quit();
  assert.ok(f.calls.some(value => Array.isArray(value) && value[0] === 'Jobadabra will quit when done'));
  assert.ok(!f.calls.includes('quit'));
  f.drain(); await f.idle; await new Promise(resolve => setImmediate(resolve));   // it also waits for important work (none here)
  assert.equal(f.calls.at(-1), 'quit');
  const count = f.calls.length; f.quit(); assert.equal(f.calls.length, count);
});
test('quit now freezes the queue before stopping work; cancel does neither', () => {
  const f = fixture({choice: 1}); f.quit(); assert.deepEqual(f.calls.slice(-3), ['freeze', 'stop', 'quit']);
  const cancel = fixture({choice: 2}); cancel.quit(); assert.ok(!cancel.calls.includes('quit')); assert.ok(!cancel.calls.includes('stop'));
});
test('quit now, and any other quit (will-quit), stop a running data job and wait for it before the app goes', async () => {
  const now = fixture({choice: 1, dataJob: true}); now.quit();
  assert.ok(!now.calls.includes('quit')); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(now.calls.slice(-3), ['stop', 'stop-data', 'quit']);
  // an unasked quit (update install, last window closed): will-quit holds until the job is gone, then quits again
  const other = fixture({busy: null, dataJob: true}); let prevented = false;
  other.handlers['will-quit']({preventDefault: () => { prevented = true; }});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prevented, true); assert.deepEqual(other.calls.slice(-2), ['stop-data', 'quit']);
  other.handlers['will-quit']({preventDefault: () => assert.fail('the second pass must go through')});
  assert.ok(other.calls.includes('shutdown'));
  const idle = fixture({busy: null}); idle.handlers['will-quit']({preventDefault: () => assert.fail('no job, no hold')});
});
test('sessions-only keep opens the running session; stop quits; waiting sessions do not block', async () => {
  const sessions = [{id: 's1', status: 'running'}];
  const keep = fixture({busy: null, sessions}); keep.quit(); assert.deepEqual(keep.calls.at(-1), ['session', 'open', {id: 's1'}]);
  const stop = fixture({busy: null, sessions, choice: 1}); stop.quit(); await new Promise(setImmediate); assert.equal(stop.calls.at(-1), 'quit', 'once the stop is recorded');
  const waiting = fixture({busy: null, sessions: [{id: 's1', status: 'input'}]}); waiting.quit(); assert.deepEqual(waiting.calls, []);
});
test('setup feedback is asked before quit and the timeout quits; demo and smoke bypass prompts', () => {
  const f = fixture({ask: true}); f.quit(); assert.ok(f.calls.includes('ask')); assert.ok(f.calls.some(value => value?.leaveAsked)); f.timeout(); assert.equal(f.calls.at(-1), 'quit');
  for (const options of [{demo: true}, {smoke: true}]) { const bypass = fixture(options); bypass.quit(); assert.deepEqual(bypass.calls, []); }
});
test('window close quits on Windows only; terminal shutdown runs on will-quit', () => {
  for (const platform of ['darwin', 'win32']) {
    const f = fixture({platform}); f.handlers['window-all-closed'](); assert.equal(f.calls.includes('quit'), platform === 'win32');
    f.handlers['will-quit'](); assert.equal(f.calls.at(-1), 'shutdown');
  }
});
test('instance ownership and ready/activate callbacks preserve startup ordering', async () => {
  const handlers = {}, calls = []; let window = null, ready = false;
  const app = {requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(), isReady: () => ready,
    on: (event, fn) => { handlers[event] = fn; }, quit: () => calls.push('quit')};
  const createWindow = () => { calls.push('create'); window = {isMinimized: () => true, restore: () => calls.push('restore'), show: () => calls.push('show'), focus: () => calls.push('focus')}; };
  const firstCopy = claimInstance({app, onDuplicate: () => calls.push('duplicate'), onSecondCopy: () => calls.push('second'), getWindow: () => window, createWindow});
  handlers['second-instance'](); assert.deepEqual(calls, []);
  await startWhenReady({app, firstCopy, start: () => calls.push('start'), getWindows: () => window ? [window] : [], createWindow});
  assert.deepEqual(calls, ['start']); ready = true; handlers['second-instance']();
  assert.deepEqual(calls.slice(-5), ['second', 'create', 'restore', 'show', 'focus']);   // the first copy logs the launch, then brings its window forward
  handlers.activate(); assert.equal(calls.filter(value => value === 'create').length, 1);
  window = null; handlers.activate(); assert.equal(calls.at(-1), 'create');
  app.requestSingleInstanceLock = () => false;
  assert.equal(claimInstance({app, onDuplicate: () => calls.push('duplicate'), getWindow: () => window, createWindow}), false);
  await Promise.resolve(); assert.deepEqual(calls.slice(-2), ['duplicate', 'quit']);
});
test('moving the app does not install activation callbacks or start a second instance', async () => {
  const handlers = {}; let starts = 0;
  const app = {whenReady: () => Promise.resolve(), on: (name, fn) => { handlers[name] = fn; }};
  await startWhenReady({app, firstCopy: false, start: () => { starts++; }});
  await startWhenReady({app, firstCopy: true, start: () => { starts++; return false; }});
  assert.equal(starts, 1); assert.deepEqual(handlers, {});
});

test('an export alone still asks before quitting, and Quit when done waits for it (6 Oct 2026: the app closed mid-export)', async () => {
  let finish;
  const exporting = new Promise(resolve => { finish = resolve; });
  const f = fixture({busy: null, important: ['Exporting your data'], importantDone: exporting});
  f.drain(); f.quit();
  assert.ok(f.calls.includes('prevent'));
  assert.ok(f.calls.some(value => Array.isArray(value) && value[0] === 'Quit when done'));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!f.calls.includes('quit'), 'not before the export is done');
  finish(); await exporting; await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls.at(-1), 'quit');
  const cancel = fixture({busy: null, important: ['Exporting your data'], choice: 2}); cancel.quit();
  assert.ok(!cancel.calls.includes('quit'));
});
test('both ways of staying (Cancel, keep sessions) tell the restart to stand down; stopping or quitting does not', () => {
  assert.ok(fixture({choice: 2}).quit() === undefined);
  const cancel = fixture({choice: 2}); cancel.quit(); assert.ok(cancel.calls.includes('cancelled'));
  const keep = fixture({busy: null, sessions: [{id: 's1', status: 'running'}]}); keep.quit(); assert.ok(keep.calls.includes('cancelled'));
  const now = fixture({choice: 1}); now.quit(); assert.ok(!now.calls.includes('cancelled'));
});

// Why (2026-10-28, owner: "Always close it but show that popup about the user confirming the quit considering there are active processes running"): a hidden-browser job has no terminal, so only its background state says it works.
test('quit with only an application filling in the hidden browser asks first; a finished or waiting-for-review one does not', () => {
  const job = state => ({id: 'a', kind: 'form', status: 'done', company: 'Air France', background: {state}});
  for (const state of ['queued', 'preflight', 'filling', 'waiting_to_submit', 'submitting']) {
    const f = fixture({busy: null, listed: [job(state)]}); f.quit();
    assert.deepEqual(f.calls.filter(Array.isArray).at(0), ['Keep working', 'Stop and quit'], `${state} asks`);
    assert.ok(!f.calls.includes('quit'), `${state} waits for the answer`);
  }
  for (const state of ['ready_for_review', 'needs_user_handoff', 'receipt_confirmed']) {
    const f = fixture({busy: null, listed: [job(state)]}); f.quit();
    assert.ok(!f.calls.includes('prevent'), `${state} quits without asking`);
  }
});

test('only an accepted installer quit records the partial fills it interrupted', async () => {
  const job = {id: 'partial', kind: 'form', background: {state: 'filling', mode: 'auto'}};
  const updateTried = {from: '0.9.70', to: '0.9.71'};
  const settings = {lastStartedVersion: updateTried.from, updateTried};
  const updating = fixture({busy: null, listed: [job], settings});
  askedBy('update');
  updating.quit();
  assert.ok(!updating.calls.includes('prevent'), 'the prepared update is allowed to close a recoverable fill');
  assert.equal(settings.updateRecovery, undefined, 'the quit has to finish first');
  updating.handlers['will-quit']();
  assert.deepEqual(settings.updateRecovery, {...updateTried, sessions: ['partial']});
  settings.lastStartedVersion = updateTried.to;
  assert.deepEqual(takeUpdateRecovery(updating.storage, true), ['partial']);
  assert.deepEqual(takeUpdateRecovery(updating.storage, true), [], 'the evidence can be used only once');
  settings.updateRecovery = {...updateTried, sessions: ['partial']};
  settings.lastStartedVersion = '0.9.72';
  assert.deepEqual(takeUpdateRecovery(updating.storage, true), [], 'a different version cannot use the evidence');

  for (const by of ['menu', 'update']) {
    const otherSettings = {lastStartedVersion: updateTried.from, updateTried};
    const stopped = fixture({busy: by === 'update' ? {kind: 'search'} : null, listed: [job], choice: 1, settings: otherSettings});
    askedBy(by);
    stopped.quit(); await new Promise(setImmediate);
    assert.ok(stopped.calls.includes('prevent'), 'the person gets the ordinary quit question');
    assert.ok(stopped.calls.includes('quit'), 'the person chose to stop and quit');
    stopped.handlers['will-quit']();
    assert.equal(otherSettings.updateRecovery, undefined);
    otherSettings.lastStartedVersion = updateTried.to;
    assert.deepEqual(takeUpdateRecovery(stopped.storage, true), [], 'a later version change cannot revive stopped work');
  }
});

test('the Ready quit guard preserves an accepted installer quit while its last send settles', async t => {
  const updateTried = {from: '0.9.70', to: '0.9.71'};
  const settings = {lastStartedVersion: updateTried.from, updateTried};
  const job = {id: 'partial', background: {state: 'filling', mode: 'auto'}};
  const updating = fixture({busy: null, listed: [job], settings});
  await new Promise(resolve => {
    let readyQuit;
    const app = {
      on: (_event, fn) => { readyQuit = fn; },
      quit: () => { updating.quit(); resolve(); },
    };
    t.after(startAutoSend(async () => {}, {app, powerMonitor: {on: () => {}}, quitWait: 1}));
    askedBy('update');
    updating.quit();
    readyQuit({defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }});
  });
  assert.ok(!updating.calls.includes('prevent'), 'the internal retry does not open an ordinary quit question');
  updating.handlers['will-quit']();
  assert.deepEqual(settings.updateRecovery, {...updateTried, sessions: ['partial']});
});

test('any quit with a data job and an engine child stops the job, then the children, and only then shuts down (31 Oct 2026, owner: quit ends every child)', async () => {
  const both = fixture({busy: null, dataJob: true, hasEngines: true});
  const events = [];
  both.handlers['will-quit']({preventDefault: () => events.push('hold')});
  await new Promise(resolve => setImmediate(resolve));
  both.handlers['will-quit']({preventDefault: () => events.push('hold')});
  await new Promise(resolve => setImmediate(resolve));
  both.handlers['will-quit']({preventDefault: () => assert.fail('nothing left to wait for')});
  assert.deepEqual(events, ['hold', 'hold']);
  assert.deepEqual(both.calls.filter(call => ['stop-data', 'stop', 'quit', 'shutdown'].includes(call)), ['stop-data', 'quit', 'stop', 'quit', 'shutdown']);
  const none = fixture({busy: null}); none.handlers['will-quit']({preventDefault: () => assert.fail('no child, no hold')});
  assert.ok(none.calls.includes('shutdown'));
});

// Windows tester on 0.9.2, 3 Nov 2026 (issue #3060): starting the app while it runs showed a "Jobadabra is already running" dialog instead of bringing the open window forward.
test('a second copy quits on its own, with no callback needed and no other app call', async () => {
  const calls = [];
  const app = new Proxy({requestSingleInstanceLock: () => false, whenReady: () => Promise.resolve(), on: () => {}, quit: () => calls.push('quit')},
    {get: (target, name) => { if (!(name in target)) throw new Error(`a second copy used app.${String(name)}`); return target[name]; }});
  assert.equal(claimInstance({app, getWindow: () => null, createWindow: () => calls.push('create')}), false);
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(calls, ['quit'], 'it quits at once and creates no window');
});

// Coordinator 27, 18 Dec 2026 (the owner's dev app): a copy opened while the app quit was told "this window is brought forward" by a window about to close.
// During a quit the first copy opens again once it has ended (app.relaunch, once), and brings nothing forward (the real two copies: integration/app/second-copy.test.js).
test('a launch during a quit asks to reopen the app after it and brings forward only the window still there', () => {
  const handlers = {}, calls = []; let underWay = false, window = {isMinimized: () => false, show: () => calls.push('show'), focus: () => calls.push('focus')};
  const app = {requestSingleInstanceLock: () => true, isReady: () => true, on: (event, fn) => { handlers[event] = fn; }, quit: () => calls.push('quit')};
  claimInstance({app, getWindow: () => window, createWindow: () => calls.push('create'), quitting: () => underWay, reopen: () => calls.push('reopen'), onSecondCopy: duringQuit => calls.push(`second ${duringQuit}`)});
  handlers['second-instance']();
  assert.deepEqual(calls, ['second false', 'show', 'focus']);
  underWay = true; handlers['second-instance']();
  assert.deepEqual(calls.slice(3), ['second true', 'show', 'focus', 'reopen'], 'the window comes forward (a cancelled quit keeps it) and the app reopens after a quit that goes on');
  window = null; handlers['second-instance']();
  assert.deepEqual(calls.slice(7), ['second true', 'reopen'], 'no new window in a quitting app');
});
test('a quit is under way once the quit check lets it through, not while it asks', () => {
  const idle = fixture({busy: null}); idle.quit();
  assert.ok(!idle.calls.includes('prevent')); assert.equal(idle.underWay(), true);
  const asking = fixture({choice: 2}); asking.quit();
  assert.ok(asking.calls.includes('prevent')); assert.equal(asking.underWay(), false, 'a quit held on a question: its window is there');
  const chosen = fixture({choice: 1}); chosen.quit();
  assert.equal(chosen.underWay(), true, 'Quit now');
});
test('a quit let through is under way for 30 s at most: a later guard may have cancelled it', () => {
  let clock = 1000;
  const f = fixture({busy: null, now: () => clock}); f.quit();
  clock += 29000; assert.equal(f.underWay(), true);
  clock += 2000; assert.equal(f.underWay(), false, 'Electron says nothing when a later guard cancels a quit');
});

// cs 4/4 (owner, 10 Nov 2026: "Yes + 'Stop and quit' in case 3"): the quit dialog's three Always on cases, one test each, with the real quit-dialog words.
import {keepCloudAuto} from '../../../lib/cloud-auto.js';
function cloudFixture(kind, choice, chosen = 'quit') {
  const calls = [], hand = {declined: 0}, handlers = {};
  const app = {on: (event, fn) => { handlers[event] = fn; }, quit: () => calls.push('quit')};
  const storage = {settings: () => ({}), saveSettings: () => {}};
  const window = {show: () => calls.push('show'), isDestroyed: () => false};
  keepCloudAuto(storage, {declineQuit: () => { hand.declined++; }});
  const before = installQuitHandling({app, platform: 'darwin', state: () => ({storage, window}), pipeline: {running: () => null, queued: () => [], taskName: () => 'Search', freezeQueue() {}, stopRunning: () => Promise.resolve(), hasChildren: () => false, whenIdle: () => Promise.resolve()},
    terminals: {running: () => [], list: () => [{id: 's1', company: 'Acme', background: {mode: 'auto', state: 'filling'}}], label: () => 'Company', shutdown() {}}, shouldAskOnQuit: () => false,
    showDialog: (_parent, options) => { calls.push(options.buttons); return choice; }, icon: () => ({}), getWindows: () => [window], toWindow: (...args) => calls.push(args), onCancel: () => calls.push('cancelled'),
    cloudQuit: {offerFor: () => kind, chooseCloud: async (_s, asked) => { calls.push(`choose ${asked}`); return chosen; }}});
  return {calls, hand, quit: () => before({preventDefault: () => calls.push('prevent')})};
}
const settle = () => new Promise(resolve => setImmediate(resolve));
test('Always on off, e-mail on file: the third button turns it on and quits; Stop and quit and Keep working keep their meaning', async () => {
  const turn = cloudFixture('off', 2); turn.quit(); await settle();
  assert.deepEqual(turn.calls.find(Array.isArray), ['Keep working', 'Stop and quit', 'Turn on Always on and quit']);
  assert.deepEqual(turn.calls.slice(3), ['choose off', 'quit']);
  const stop = cloudFixture('off', 1); stop.quit(); await settle();
  assert.ok(!stop.calls.some(value => String(value).startsWith('choose')), 'no Always on on Stop and quit');
  assert.equal(stop.calls.at(-1), 'quit');
  const keep = cloudFixture('off', 0); keep.quit(); await settle();
  assert.ok(!keep.calls.includes('quit') && keep.calls.includes('cancelled'));
});
test('Always on off, no e-mail yet (or it could not be turned on): the app stays open and shows Always on\'s card', async () => {
  const setup = cloudFixture('setup', 2, 'stay'); setup.quit(); await settle();
  assert.deepEqual(setup.calls.find(Array.isArray), ['Keep working', 'Stop and quit', 'Set up Always on…']);
  assert.ok(!setup.calls.includes('quit'));
  assert.deepEqual(setup.calls.filter(value => Array.isArray(value) && value[0] === 'openTarget'), [['openTarget', {card: 'always-on'}]]);
  assert.ok(setup.calls.includes('cancelled') && setup.calls.includes('show'));
});
test('Always on on: Hand over and quit quits (the departure hook hands them over); Stop and quit stops them and tells the cloud hand-over not to send', async () => {
  const hand = cloudFixture('on', 2); hand.quit(); await settle();
  assert.deepEqual(hand.calls.find(Array.isArray), ['Keep working', 'Stop and quit', 'Hand over and quit']);
  assert.equal(hand.calls.at(-1), 'quit');
  assert.equal(hand.hand.declined, 0);
  const stop = cloudFixture('on', 1); stop.quit(); await settle();
  assert.equal(stop.hand.declined, 1, 'this quit hands nothing over');
  assert.equal(stop.calls.at(-1), 'quit');
});
test('the quit dialog is the old one without an offer, and lib/lifecycle.js listens first so a held quit is never handed over before the answer', () => {
  const f = fixture({busy: null, sessions: [{id: 's1', status: 'running'}]}); f.quit();
  assert.deepEqual(f.calls.find(Array.isArray), ['Keep working', 'Stop and quit']);
  const order = [];
  const app = {on: event => order.push(`on ${event}`), prependListener: event => order.push(`prepend ${event}`), quit() {}};
  installQuitHandling({app, platform: 'darwin', state: () => ({}), pipeline: {}, terminals: {}});
  assert.ok(order.includes('prepend before-quit') && !order.includes('on before-quit'), order.join(', '));
});

test('code review (cs 4/4): "Quit now" in the searches-and-sessions dialog says it stops them, so it hands nothing over', () => {
  const storage = {settings: () => ({}), saveSettings() {}}, hand = {declined: 0};
  keepCloudAuto(storage, {declineQuit: () => { hand.declined++; }});
  const app = {on() {}, quit() {}};
  const before = installQuitHandling({app, platform: 'darwin', state: () => ({storage, window: {show() {}, isDestroyed: () => false}}), pipeline: {running: () => ({kind: 'search'}), queued: () => [], taskName: () => 'Search', freezeQueue() {}, stopRunning: () => Promise.resolve(), hasChildren: () => false, whenIdle: () => Promise.resolve()},
    terminals: {running: () => [], list: () => [], label: () => 'C', shutdown() {}}, shouldAskOnQuit: () => false, showDialog: () => 1, icon: () => ({}), getWindows: () => [{}], toWindow() {}});
  before({preventDefault() {}});
  assert.equal(hand.declined, 1);
});

// A239 (23 Dec 2026), the two questions #5293 left with the old text: the system box cannot change while it is open, so it reads the work as it opens; "Hand over and quit" is kept current, and gives way once there is nothing to hand over.
function changingWork({choice = 0} = {}) {
  const work = {busy: null, sessions: [{id: 's1', company: 'Acme', background: {mode: 'auto', state: 'filling'}}, {id: 's2', company: 'Beta', background: {mode: 'auto', state: 'filling'}}]};
  const calls = [], boxes = [], asked = [], popups = [], window = {show: () => calls.push('show'), isDestroyed: () => false, isVisible: () => true};
  const before = installQuitHandling({app: {on() {}, quit: () => calls.push('quit')}, platform: 'darwin', state: () => ({storage: {settings: () => ({}), saveSettings() {}}, window}),
    pipeline: {running: () => work.busy, queued: () => [], taskName: () => 'Search', freezeQueue() {}, stopRunning: () => Promise.resolve(), hasChildren: () => false, whenIdle: () => new Promise(() => {})},
    terminals: {running: () => [], list: () => work.sessions, label: session => session.company, shutdown() {}}, shouldAskOnQuit: () => false, stopApplications: async () => { calls.push('stopped'); },
    showDialog: (_parent, options) => { boxes.push(options); return choice; }, icon: () => ({}), getWindows: () => [window], toWindow: (...args) => calls.push(args), onCancel: () => calls.push('cancelled'),
    popup: {open: () => false, close() {}, tell: () => false, ask: (view, answer) => { popups.push({...view, answer}); return true; }},
    askBox: options => new Promise(resolve => { asked.push({...options, press: response => resolve({response})}); options.signal?.addEventListener('abort', () => resolve({response: options.cancelId})); }),
    cloudQuit: {offerFor: (_storage, sessions) => (work.cloud && sessions.length ? 'on' : null), chooseCloud: async () => 'quit'}});
  return {work, calls, boxes, asked, popups, quit: () => before({preventDefault() {}})};
}
test('A239: the system box says what is at work when it opens, not when the quit was asked', () => {
  const w = changingWork(); w.quit();
  w.work.sessions = w.work.sessions.slice(1);
  w.popups[0].answer('native');   // the window did not draw the pop-up in time
  assert.equal(w.boxes[0].message, 'The hidden browser is still filling an application');
  assert.ok(!w.boxes[0].detail.includes('Acme') && w.boxes[0].detail.includes('Beta'), w.boxes[0].detail);
});
test('A239: everything ended before the system box opened: the app quits, with nothing left to ask about', () => {
  const w = changingWork(); w.quit();
  w.work.sessions = [];
  w.popups[0].answer('native');
  assert.deepEqual([w.boxes.length, w.calls.filter(call => call === 'quit').length], [0, 1]);
});
test('A239: "Hand over and quit" follows the work; with nothing left to hand over the usual question takes its place, and nothing is answered for the person', async () => {
  const w = changingWork(); w.work.cloud = true; w.quit(); await settle();
  assert.match(w.asked[0].message, /2/);
  w.work.sessions = w.work.sessions.slice(1);
  const now = w.asked[0].fresh();
  assert.equal(now.message, 'The hidden browser is still filling an application');
  assert.ok(!now.detail.includes('Acme') && now.detail.includes('Beta'), now.detail);
  assert.deepEqual(now.buttons, w.asked[0].buttons, 'the same three buttons');
  w.work.sessions = [];
  assert.equal(w.asked[0].fresh(), null); await settle();
  assert.deepEqual([w.popups.length, w.popups[0].rows], [1, []], 'the usual pop-up: "Nothing is running any more"');
  assert.ok(!w.calls.includes('cancelled') && !w.calls.includes('quit') && !w.calls.includes('stopped'));
  w.popups[0].answer('keep');
  assert.ok(w.calls.includes('cancelled') && !w.calls.some(call => call[0] === 'session'), 'staying opens no application that has ended');
});
test('A239: a search that starts while "Hand over and quit" is open is named too', async () => {
  const w = changingWork(); w.work.cloud = true; w.quit(); await settle();
  w.work.busy = {kind: 'search'};
  w.asked[0].fresh(); await settle();
  assert.equal(w.popups[0].rows.length, 2);
});

// The owner's app quit mid-batch on 16 Dec 2026 without asking (coordinator 27, 17 Dec): a person's Apply batch is work a quit asks about, and every quit says who asked.
test('a preparing Apply batch asks before quitting, like an export', () => {
  const f = fixture({busy: null, important: ['Preparing your Apply batch'], choice: 2});
  f.quit();
  assert.ok(f.calls.includes('prevent'));
  assert.ok(!f.calls.includes('quit'));
});

test('every quit says who asked: ours name themselves, any other came from outside the app', async () => {
  const {askedBy} = await import('../../../lib/quit-asker.js');
  const f = fixture({busy: null});
  askedBy('menu'); f.quit(); f.quit();
  assert.deepEqual(f.asked, ['menu', 'outside the app: the Dock, a signal, another program or the system']);
});

