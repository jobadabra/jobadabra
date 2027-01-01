// lib/live-view-handlers.js: the app screen's thin connection to the live view core (desktop/ready-fill/live.mjs attachLive). Fakes only: no browser,
// no window, no file but the test's own. A session's events reach the window tagged with its id; the window's input reaches only that session;
// a file is answered only from the person's CV or the app's own Open dialog.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerLiveViewHandlers} from '../../../lib/live-view-handlers.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {attach, attachLive, wsChannel} from '../../../ready-fill/live.mjs';

function setup({page = async id => (id === 's1' ? 'ws://127.0.0.1:9/devtools/page/A' : null), DEMO = false, picked = null, openGate = null, attachGate = null, failAttach = false, filling = () => false, onPagePress = async () => {}} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-live-')), handles = new Map(), sent = [], attached = [], closed = [], opened = [];
  const storage = {path: name => path.join(root, name)};
  registerLiveViewHandlers({DEMO, storage, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (channel, payload) => sent.push([channel, payload]),
    page, filling, onPagePress, getWindow: () => null, dialog: {showOpenDialog: async () => (picked ? {canceled: false, filePaths: [picked]} : {canceled: true, filePaths: []})},
    openCdp: async url => { opened.push(url); await openGate?.(); let detached = false; const ons = {}; return {url, ons, send: async () => ({}), on: (event, fn) => { ons[event] = fn; }, detach: async () => { if (!detached) closed.push(url); detached = true; }}; },   // idempotent like a real CDP session
    // desktop/ready-fill/live.mjs:160: a closed channel detaches its CDP session
    attach: async (channel, cdp, options) => { if (failAttach) throw new Error('attach failed'); const row = {channel, cdp, options, inputs: []}; channel.onMessage(message => row.inputs.push(message)); channel.onClose(() => { closed.push('channel'); cdp.detach(); }); attached.push(row); await attachGate?.(); }});
  return {root, handles, sent, attached, closed, opened, call: (name, ...args) => handles.get(name)(null, ...args)};
}

// Owner, 5 Nov 2026: the preview "should not show by default, only on request"; the card asks only whether the page exists, which opens no picture.
test('livePage says whether the hidden page is open without attaching anything; the demo app has none', async () => {
  const s = setup();
  assert.deepEqual(await s.call('livePage', 's1'), {open: true});
  const gone = await s.call('livePage', 'other');
  assert.equal(gone.open, false);
  assert.match(gone.error, /stopped, cancelled or the app restarted/);
  assert.deepEqual([s.opened, s.attached], [[], []], 'no CDP session, no picture');
  assert.equal((await setup({DEMO: true}).call('livePage', 's1')).open, false);
  const busy = setup({page: async () => { throw new Error('the browser did not answer'); }});
  assert.deepEqual(await busy.call('livePage', 's1'), {open: null}, 'a browser that does not answer cannot tell: never "closed" for a page that may exist');
  const tried = await busy.call('liveOpen', 's1');
  assert.deepEqual([tried.ok, !!tried.closed], [false, false]);
  assert.match(tried.error, /did not answer.*Watch live/);
});

test('opening a session attaches its held tab; its events reach the window tagged with the session; input reaches only it', async () => {
  const s = setup();
  assert.deepEqual(await s.call('liveOpen', 's1'), {ok: true});
  assert.equal(s.attached[0].cdp.url, 'ws://127.0.0.1:9/devtools/page/A');
  s.attached[0].channel.send({kind: 'frame', data: 'jpeg'});
  assert.deepEqual(s.sent, [['liveEvent', {session: 's1', message: {kind: 'frame', data: 'jpeg'}}]]);
  await s.call('liveInput', 's1', {t: 'key', key: 'a'});
  await s.call('liveInput', 's2', {t: 'key', key: 'b'});
  assert.deepEqual(s.attached[0].inputs, [{t: 'key', key: 'a'}]);
  await s.call('liveClose', 's1');
  assert.ok(s.closed.includes('channel'));
  await s.call('liveInput', 's1', {t: 'key', key: 'c'});
  assert.equal(s.attached[0].inputs.length, 1, 'a closed view takes no input');
});

test('a live key updates cold recovery through its own session and publishes only the saved time', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-live-recovery-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const handles = new Map(), sent = [], url = 'https://jobs.example.test/apply/1';
  const item = {id: 's1', url, background: {state: 'ready_for_review'}};
  let value = '7', time = 100, checkpoint;
  const snapshot = () => ({url, snapshot: {fields: [{id: 'amount', label: 'Amount', type: 'number', value, ...(value === '' ? {emptied: true} : {})}]}});   // emptied by the person's Backspace, as the page says it (live.mjs)
  const kept = createKeptForms(dir, {now: () => time});
  kept.save(item.id, url, snapshot());
  const page = async id => id === item.id ? 'ws://127.0.0.1:9/devtools/page/A' : null;
  const keeper = createFormKeeper({kept, page, readEdit: async () => snapshot(), send: async () => {}, editMs: 0, readMs: 50});
  registerLiveViewHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (channel, event) => sent.push(event), page, attach: attachLive,
    openCdp: async () => ({on() {}, detach: async () => {}, send: async (method, params) => {
      if (method === 'Input.dispatchKeyEvent') {
        if (params.key === 'Backspace') value = '';
        else if (params.key === 'ArrowUp') value = String(Number(value) + 1);
        else value = params.text;
      }
      return {};
    }}),
    keepEdit: id => { checkpoint = keeper.keepEdit(id, () => item); return checkpoint; }, savedAt: kept.savedAt});
  const call = (name, ...args) => handles.get(name)(null, ...args);
  assert.deepEqual(await call('livePage', 's1'), {open: true, savedAt: 100});
  assert.deepEqual(await call('liveOpen', 's1'), {ok: true});
  for (const [key, expected] of [['8', '8'], ['ArrowUp', '9'], ['Backspace', undefined]]) {
    time += 10;
    await call('liveInput', 's1', {t: 'key', key, text: key === '8' ? key : undefined});
    await checkpoint;
    const cold = createKeptForms(dir, {now: () => time});
    assert.equal(cold.answersFor(`${url}#jobpilotto-fill=s1`, [{field: 'amount', label: 'Amount'}], url)?.answers[0]?.value, expected);
    assert.deepEqual(sent.at(-1), {session: 's1', message: {kind: 'saved', savedAt: time}});
  }
  await call('liveClose', 's1');
});

test('a session with no held tab, or the demo app, opens nothing', async () => {
  const gone = await setup().call('liveOpen', 'other');
  assert.deepEqual([gone.ok, gone.closed], [false, true], 'a page that is gone is said as closed: the card offers no way to ask again');
  assert.match(gone.error, /no longer open in Jobadabra's browser.*Continue/);
  assert.ok(!/try again/i.test(gone.error));
  const demo = setup({DEMO: true});
  assert.equal((await demo.call('liveOpen', 's1')).ok, false);
  assert.equal(demo.attached.length, 0);
});

test('opening again replaces the old view: one stream per session', async () => {
  const s = setup();
  await s.call('liveOpen', 's1');
  await s.call('liveOpen', 's1');
  assert.equal(s.attached.length, 2);
  assert.ok(s.closed.includes('channel'), 'the first view was closed');
});

test('a file comes only from the person\'s CV or the app\'s own Open dialog, never a path the window sends', async () => {
  const picked = path.join(os.tmpdir(), 'Fictional-Other-CV.pdf');
  const s = setup({picked});
  await s.call('liveOpen', 's1');
  const resolve = s.attached[0].options.resolveFile;
  assert.equal(await resolve('cv'), null, 'no CV saved yet');
  fs.writeFileSync(path.join(s.root, 'cv.pdf'), '%PDF-1.4 fictional\n');
  assert.equal(await resolve('cv'), path.join(s.root, 'cv.pdf'));
  assert.equal(await resolve('pick'), picked);
  assert.equal(await resolve('/etc/hosts'), null);
  const cancelled = setup();
  await cancelled.call('liveOpen', 's1');
  assert.equal(await cancelled.attached[0].options.resolveFile('pick'), null);
});

// The app's Submit (owner's live view design, 28 Oct 2026): the person's press on the page's own sending button, off while a required field is empty.
// `hold(press)`: the controller's held press (store.personPress); by default it presses.
function submitRig({control = 'Envoyer', facts = {fields: 3, filled: 3, left: [], active: ''}, pressed = {ok: true}, hold = press => press()} = {}) {
  const handles = new Map(), presses = [], detached = [], logs = [], held = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, dialog: {}, log: (...args) => logs.push(args),
    page: async id => (id === 's1' ? 'ws://127.0.0.1:9/devtools/page/A' : null), submitControl: async (id, press) => (press ? (held.push(id), hold(press)) : id === 's1' ? control : ''),
    openCdp: async url => ({url, detach: async () => detached.push(url)}),
    core: {pageFacts: async () => facts, pressText: async (_cdp, text) => { presses.push(text); return pressed; }}});
  return {presses, detached, logs, held, submit: id => handles.get('liveSubmit')(null, id)};
}
test('Submit presses the button the form judge named, only when the page has no required field left, and lets the page go', async () => {
  const s = submitRig();
  assert.deepEqual(await s.submit('s1'), {ok: true});
  assert.deepEqual(s.presses, ['Envoyer']);
  assert.equal(s.detached.length, 1);
  assert.ok(JSON.stringify(s.logs).includes('pressed'), 'the press is logged (never a value)');
  const left = submitRig({facts: {fields: 3, filled: 1, left: [{label: 'Last name'}, {label: 'CV'}], active: ''}});
  const refused = await left.submit('s1');
  assert.deepEqual([refused.ok, refused.left], [false, 2]);
  assert.match(refused.error, /2 required fields/);
  assert.deepEqual(left.presses, []);
});
test('Submit presses nothing without the judge\'s ready, without a held tab, on a page it cannot read, or for the demo app', async () => {
  const noJudge = submitRig({control: ''});
  assert.equal((await noJudge.submit('s1')).ok, false);
  assert.equal((await submitRig().submit('s2')).ok, false);
  const unread = submitRig({facts: null});
  assert.equal((await unread.submit('s1')).ok, false);
  for (const rig of [noJudge, unread]) assert.deepEqual(rig.presses, []);
  const handles = new Map();
  registerLiveViewHandlers({DEMO: true, storage: {path: n => n}, ipcMain: {handle: (n, fn) => handles.set(n, fn)}, toWindow: () => {}, dialog: {}, page: async () => 'ws://x', submitControl: async () => 'Envoyer'});
  assert.equal((await handles.get('liveSubmit')(null, 's1')).ok, false);
});
test('the Send goes through the held press (A13): a form already pressed or handed over presses nothing and says so', async () => {
  const s = submitRig();
  await s.submit('s1');
  assert.deepEqual([s.held, s.presses], [['s1'], ['Envoyer']], 'the click happens inside the held press');
  const again = submitRig({hold: async () => ({ok: false, why: 'not_ready'})});
  const refused = await again.submit('s1');
  assert.equal(refused.ok, false); assert.match(refused.error, /already sent/);
  assert.deepEqual(again.presses, [], 'never pressed twice');
});
test('the app passes the Send through to the controller (Codex on #4938: the wiring dropped it, so no Send pressed anything)', async () => {
  const source = fs.readFileSync(new URL('../../../lib/setup-handlers.js', import.meta.url), 'utf8');
  assert.match(source, /submitControl: \(id, press\) => backgroundApplyFor\(storage\)\.submitControl\(id, press\)/);
  assert.match(source, /^\s*submitControl: [^\n]*, stop: id => stopSession\(storage, id\),/m, 'the live view\'s Stop stays wired on the same line, outside any comment');
});
test('a covered or vanished button is said in words the person can act on', async () => {
  assert.match((await submitRig({pressed: {ok: false, why: 'covered'}}).submit('s1')).error, /covers/);
  assert.match((await submitRig({pressed: {ok: false, why: 'not_found'}}).submit('s1')).error, /page's own/);
});

test('Stop while the hidden fill runs stops that one application, never the others, and never in the demo app', async () => {
  const handles = new Map(), stopped = [];
  registerLiveViewHandlers({storage: {path: n => n}, ipcMain: {handle: (n, fn) => handles.set(n, fn)}, toWindow: () => {}, dialog: {}, page: async () => null, stop: id => { stopped.push(id); return true; }});
  assert.deepEqual(await handles.get('liveStop')(null, 's1'), {ok: true});
  assert.deepEqual(stopped, ['s1']);
  const demo = new Map();
  registerLiveViewHandlers({DEMO: true, storage: {path: n => n}, ipcMain: {handle: (n, fn) => demo.set(n, fn)}, toWindow: () => {}, dialog: {}, page: async () => null, stop: id => { stopped.push(id); return true; }});
  assert.equal((await demo.get('liveStop')(null, 's2')).ok, false);
  assert.deepEqual(stopped, ['s1']);
});

// Gitar on #2339 (live-view-handlers.js:51): a close that lands while an open is still awaiting left no view to close, so the screencast's CDP session leaked;
// a failed attach left the view registered and CDP attached with no message; two overlapping opens overwrote the first view without closing it.
const later = () => { let release; const gate = new Promise(resolve => { release = resolve; }); return {gate: () => gate, release}; };

test('a close that lands while the open is still connecting leaves nothing attached and the CDP session detached', async () => {
  const wait = later(), s = setup({openGate: wait.gate});
  const opening = s.call('liveOpen', 's1');
  await new Promise(resolve => setImmediate(resolve));
  await s.call('liveClose', 's1');
  wait.release();
  const result = await opening;
  assert.equal(result.ok, false);
  assert.equal(s.attached.length, 0, 'a view the person already closed is never attached');
  assert.deepEqual(s.closed, ['ws://127.0.0.1:9/devtools/page/A'], 'its CDP session is detached');
});

test('an attach that throws removes the view, detaches the CDP session and says so', async () => {
  const s = setup({failAttach: true});
  const result = await s.call('liveOpen', 's1');
  assert.equal(result.ok, false);
  assert.match(result.error, /live page/i);
  assert.deepEqual(s.closed, ['ws://127.0.0.1:9/devtools/page/A']);
  await s.call('liveInput', 's1', {t: 'key', key: 'a'});
  assert.equal(s.attached.length, 0, 'no view is left to take input');
});

test('two opens of one session that overlap leave one stream: the older one is detached, never attached', async () => {
  const wait = later(), s = setup({openGate: wait.gate});
  const first = s.call('liveOpen', 's1');
  await new Promise(resolve => setImmediate(resolve));
  const second = s.call('liveOpen', 's1');
  await new Promise(resolve => setImmediate(resolve));
  wait.release();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.ok, false, 'the older open lost');
  assert.equal(two.ok, true);
  assert.equal(s.attached.length, 1, 'one stream');
  assert.equal(s.closed.length, 1, 'the older CDP session is detached');
});

test('a close that lands while the page lookup is still pending stops the open before it connects anything', async () => {
  const wait = later(), opened = [];
  const s = setup({page: async () => { await wait.gate(); return 'ws://127.0.0.1:9/devtools/page/A'; }, openGate: async () => { opened.push('cdp'); }});
  const opening = s.call('liveOpen', 's1');
  await new Promise(resolve => setImmediate(resolve));
  await s.call('liveClose', 's1');
  wait.release();
  const result = await opening;
  assert.equal(result.ok, false);
  assert.deepEqual(opened, [], 'no CDP session is even opened for a view the person already closed');
  assert.equal(s.attached.length, 0);
});

// The class (Gitar twice on #2339, 28 Oct 2026): at EVERY await of liveOpen (the page's address, the CDP session, the attach), a close or a second open of the same
// session may land. Whatever happens: no stream stays after a close, every CDP session that was opened is detached unless it is the one live view, and the latest open wins.
test('class: a close or a second open at any await point of liveOpen leaves no leaked CDP session and at most the latest view', async () => {
  for (const point of ['page', 'cdp', 'attach']) {
    for (const interrupt of ['close', 'reopen']) {
      const hold = later(); let held = false;
      const gateAt = name => async () => { if (name === point && !held) { held = true; await hold.gate(); } };
      const s = setup({page: async () => { await gateAt('page')(); return 'ws://127.0.0.1:9/devtools/page/A'; }, openGate: gateAt('cdp'), attachGate: gateAt('attach')});
      const first = s.call('liveOpen', 's1');
      for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve));
      assert.ok(held, `${point}/${interrupt}: the first open reached its ${point} await`);
      const second = interrupt === 'close' ? s.call('liveClose', 's1') : s.call('liveOpen', 's1');
      hold.release();
      const [one, two] = await Promise.all([first, second]);
      const live = interrupt === 'reopen' ? 1 : 0;
      assert.equal(one.ok, false, `${point}/${interrupt}: the interrupted open does not report success`);
      if (interrupt === 'reopen') assert.equal(two.ok, true, `${point}/${interrupt}: the latest open wins`);
      assert.equal(s.opened.length - s.closed.filter(entry => entry !== 'channel').length, live, `${point}/${interrupt}: every opened CDP session but the live view is detached`);
      await s.call('liveClose', 's1');
      assert.equal(s.opened.length, s.closed.filter(entry => entry !== 'channel').length, `${point}/${interrupt}: after the last close none is left`);
    }
  }
});

// Why-changed: a closed connection told the window at once (28 Oct 2026) — A288, owner live on 0.9.107, 23 Dec 2026: the lid was closed, and the picture stayed gone though its page was open.
test('a connection that closes while its page is open comes back by itself, in the same window, and the window hears nothing of it', async () => {
  const s = setup();
  await s.call('liveOpen', 's1');
  await s.attached[0].cdp.ons['Session.closed']({code: 1006});
  assert.equal(s.attached.length, 2, 'asked for again, once');
  assert.deepEqual([s.attached[0].options.firstOpen, s.attached[1].options.firstOpen], [true, false], 'the page keeps its place');
  s.attached[1].channel.send({kind: 'first', data: 'jpeg'});
  assert.deepEqual(s.sent, [['liveEvent', {session: 's1', message: {kind: 'first', data: 'jpeg'}}]]);
  await s.call('liveInput', 's1', {t: 'key', key: 'a'});
  assert.deepEqual([s.attached[0].inputs.length, s.attached[1].inputs.length], [0, 1], 'the person\'s keys reach the new connection');
  await s.call('liveClose', 's1');
  await s.attached[1].cdp.ons['Session.closed']();
  assert.equal(s.attached.length, 2, 'our own close brings nothing back');
});

test('a page that is really gone tells the window, once; hidden meanwhile, nothing comes back', async () => {
  let there = true;
  const s = setup({page: async () => (there ? 'ws://127.0.0.1:9/devtools/page/A' : null)});
  await s.call('liveOpen', 's1');
  there = false;
  const {ons} = s.attached[0].cdp;
  await Promise.all([ons['Session.closed'](), ons['Session.closed']()]);
  assert.deepEqual(s.sent, [['liveEvent', {session: 's1', message: {kind: 'closed'}}]]);
  const t = setup();
  await t.call('liveOpen', 's1');
  const back = t.attached[0].cdp.ons['Session.closed']();
  await t.call('liveClose', 's1');
  await back;
  assert.deepEqual([t.sent, t.opened.length - t.closed.filter(entry => entry !== 'channel').length], [[], 0], 'no word, and no connection left open');
});

// Why (seen live by the owner, 21 Dec 2026, 0.9.84): nothing said where a Send was for tens of seconds, and a second press answered "Not submitted" while the first was being sent.
function sendRig({pressed = {ok: true}, facts = {fields: 1, filled: 1, left: [], active: ''}, control = 'Send'} = {}) {
  const handles = new Map(), told = [], logs = [], gates = {}, reached = {}, clicks = [], slow = [];
  const stage = name => { let arrive; reached[name] = new Promise(done => { arrive = done; }); const gate = new Promise(done => { gates[name] = done; }); return () => { arrive(); return gate; }; };
  const reading = stage('reading'), clicking = stage('clicking');
  let at = 1000, clicked = false;
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, dialog: {}, log: (...args) => logs.push(args), clock: () => at,
    page: async () => 'ws://127.0.0.1:9/devtools/page/A', submitControl: async (_id, press) => (press ? press() : clicked ? '' : control), openCdp: async () => ({detach: async () => {}}),
    review: {tell: (...args) => slow.push(args), slow: session => slow.push([session, 'slow'])}, beingSent: () => clicked, sendStep: (id, send) => told.push(send && {id, ...send}),
    core: {pageFacts: async () => { await reading(); return facts; }, pressText: async () => { await clicking(); clicks.push('click'); clicked = pressed.ok; if (pressed.throws) { clicked = true; throw new Error('lost'); } return pressed; }}});
  return {told, logs, gates, reached, clicks, slow, handles, later: ms => { at += ms; }, send: (...shown) => handles.get('liveSubmit')(null, 's1', ...shown)};
}
test('a Send says each step until its click is done, and a second press at any step joins it: one click, never "Not submitted"', async () => {
  const s = sendRig(), first = s.send();
  await s.reached.reading;
  assert.deepEqual(s.told, [{id: 's1', step: 'checking', at: 1000, since: 1000}], 'said at the press, before anything is read');
  const second = s.send();
  s.later(9000); s.gates.reading();
  await s.reached.clicking;
  const third = s.send();
  s.later(4000); s.gates.clicking();
  assert.deepEqual(await Promise.all([first, second, third]), [{ok: true}, {ok: true}, {ok: true}]);
  assert.deepEqual(await s.send(), {ok: true, sending: true}, 'while the site has not answered');
  assert.equal(s.clicks.length, 1);
  assert.deepEqual(s.told.slice(1), [{id: 's1', step: 'pressing', at: 1000, since: 10000}, null], 'clicked: the stored run says the rest');
  assert.deepEqual(s.slow, []);
  assert.deepEqual(s.logs.find(([, what]) => what === 'the person\'s Send')[2], {session: 's1', sent: true, checkMs: 9000, pressMs: 4000, clickMs: 13000, storeClickMs: 0}, 'the log says where the time went');
});
test('a Send that did not happen says why, and can be pressed again; one that may have clicked is never pressed twice', async () => {
  for (const given of [{pressed: {ok: false, why: 'covered'}}, {facts: {fields: 1, filled: 0, left: [{label: 'CV'}], active: ''}}, {control: ''}]) {
    const s = sendRig(given);
    s.gates.reading(); s.gates.clicking();
    const result = await s.send();
    assert.ok(!result.ok && result.error);
    assert.equal(s.told.at(-1), null);
    assert.deepEqual(await s.send(), result, 'a new press is a new Send');
    assert.equal(s.logs.filter(([, what]) => what === 'the person\'s Send').length, 2);
  }
  const lost = sendRig({pressed: {ok: true, throws: true}});
  lost.gates.reading(); lost.gates.clicking();
  await assert.rejects(lost.send(), /lost/);
  assert.deepEqual(await lost.send(), {ok: true, sending: true});
  assert.equal(lost.clicks.length, 1);
  assert.equal(lost.told.at(-1), null, 'no step outlives its Send');
  assert.equal(lost.logs.find(([, what]) => what === 'the person\'s Send')[2].sent, true, 'the click may have gone out');
});
test('a slow Send that went out is slow, never a failed try (A298, 24 Dec 2026); one that did not go out still fails', async () => {
  const s = sendRig(), sent = s.send();
  await s.reached.reading; s.later(21000); s.gates.reading(); s.gates.clicking();
  await sent;
  assert.deepEqual(s.slow, [['s1', 'slow']]);
  const not = sendRig({pressed: {ok: false, why: 'silent'}}), tried = not.send();
  await not.reached.reading; not.later(21000); not.gates.reading(); not.gates.clicking();
  await tried;
  assert.deepEqual(not.slow, [['s1', 'send-slow']]);
});
test('the log times the click and the word Sent apart, each with what the store took of it (A298)', async () => {
  const {storeTook, withSend} = await import('../../../lib/send-step.js');
  const s = sendRig(), sent = s.send();
  await s.reached.reading; storeTook(8000); s.later(9000); s.gates.reading();
  await s.reached.clicking; storeTook(3000); s.later(4000); s.gates.clicking();
  await sent;
  const said = s.logs.find(([, what]) => what === 'the person\'s Send')[2];
  assert.deepEqual([said.clickMs, said.storeClickMs, said.pressMs], [13000, 11000, 4000]);
  storeTook(27000); s.later(30000);
  withSend('s1', {state: 'receipt_confirmed'}); withSend('s1', {state: 'receipt_confirmed'});
  const after = s.logs.filter(([, what]) => what === 'the person\'s Send: the drawer says Sent');
  assert.deepEqual(after.map(line => line[2]), [{session: 's1', sentMs: 43000, storeMs: 38000}], 'once');
});
test('the window gets the step beside the stored run, and it is never saved', async () => {
  const {setSend, withSend} = await import('../../../lib/send-step.js'), send = {step: 'pressing', at: 1, since: 2}, ready = {state: 'ready_for_review'};
  assert.equal(withSend('a', ready), ready);
  setSend('a', send);
  assert.deepEqual([withSend('a', ready), withSend('b', ready), withSend('a', null)], [{...ready, send}, ready, null]);
  setSend('a', null);
  assert.equal(withSend('a', ready), ready);
  const source = fs.readFileSync(new URL('../../../lib/terminals.js', import.meta.url), 'utf8');
  assert.match(source, /background: withSend\(s\.id, s\.background\), cancelling/);
  assert.match(source, /const saved = s => \(\{\n  background: s\.background \|\| null,/);
});

test('A131: a page that is gone or cannot be shown never names "Open in my browser", which the drawer does not offer', async () => {
  const silent = setup({page: async () => { throw new Error('no answer'); }}), said = [
    (await setup().call('livePage', 'other')).error, (await setup().call('liveOpen', 'other')).error,
    (await silent.call('liveOpen', 's1')).error, (await setup({failAttach: true}).call('liveOpen', 's1')).error];
  for (const words of said) { assert.ok(words); assert.doesNotMatch(words, /Open in my browser/); }
  assert.match(said[0], /Continue/, 'a closed form names the one button it has');
});

test('input to a form the app is filling is held, and the answer says so (A96: the window tells the person)', async () => {
  const s = setup({filling: id => id === 's1'});
  assert.deepEqual(await s.call('liveOpen', 's1'), {ok: true});
  assert.deepEqual(await s.call('liveInput', 's1', {t: 'key', key: 'a'}), {held: true});
  assert.deepEqual(s.attached[0].inputs, [], 'nothing reached the page');
  const idle = setup();
  await idle.call('liveOpen', 's1');
  assert.equal(await idle.call('liveInput', 's1', {t: 'key', key: 'a'}), true, 'a form not being filled takes it as before');
});

// Owner, 22 Dec 2026: the preview is open while Send checks and presses; a click on it then must not reach the page, and the answer says why.
test('input while a Send checks and presses is held, and passes again once the click is done', async () => {
  const s = sendRig(), first = s.send();
  await s.reached.reading;
  assert.deepEqual(await s.handles.get('liveInput')(null, 's1', {t: 'key', key: 'a'}), {held: true, sending: true});
  s.gates.reading();
  await s.reached.clicking;
  assert.deepEqual(await s.handles.get('liveInput')(null, 's1', {t: 'key', key: 'a'}), {held: true, sending: true});
  s.gates.clicking();
  await first;
  assert.equal(await s.handles.get('liveInput')(null, 's1', {t: 'key', key: 'a'}), true, 'a check the site shows now is the person\'s');
});

// Claude review of #5283: the viewer's own drops were counted under a shortened id, apart from the sent presses, and their count was never logged.
test('A226: the viewer’s dropped presses are counted with the session’s others, and logged when its view closes', async () => {
  const handles = new Map(), logs = [], id = 'a-session-id-longer-than-sixteen';
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: () => {}, dialog: {}, log: (...args) => logs.push(args), page: async () => null});
  handles.get('liveTrace')(null, id, {press: 'picture-moved'});
  handles.get('liveClose')({}, id);
  assert.deepEqual(logs.filter(([, what]) => what === 'live view presses').map(([, , fields]) => fields), [{session: id, sent: 0, dropped: 1}]);
});

// 27, 23 Dec 2026: "Our page panel is hidden only while our live view shows the form; it comes back in the own window, in Chrome and when the view is hidden or fails".
test('the page hears that the drawer shows it, until the view is hidden, fails or moves to the own window', async () => {
  const own = {isDestroyed: () => false, send() {}}, drawer = {}, handles = new Map(), told = [];
  let fail = false;
  registerLiveViewHandlers({ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow() {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A', liveWindow: {owns: sender => sender === own},
    openCdp: async () => ({on() {}, detach: async () => {}, send: async (method, params) => { const said = /jobadabra-live-(\w+)/.exec(params?.expression || ''); if (said) told.push(said[1]); return {}; }}),
    attach: async channel => { if (fail) throw new Error('attach failed'); channel.onClose(() => {}); }});
  const call = (name, sender) => handles.get(name)({sender}, 's1'), said = async act => { told.length = 0; await act(); return [...told]; };
  assert.deepEqual(await said(() => call('liveOpen', drawer)), ['shown']);
  assert.deepEqual(await said(() => call('liveClose', drawer)), ['over'], 'Hide');
  await call('liveOpen', drawer);
  assert.deepEqual(await said(() => call('liveOpen', own)), ['over'], 'the own window takes the picture: the panel is back there');
  await call('liveClose', own);
  fail = true;
  assert.deepEqual(await said(() => call('liveOpen', drawer)), ['shown', 'over'], 'a view that did not open');
});

// A259 (23 Dec 2026): the log must say what the bar shows, or the next wrong count is found only by a person.
test('the page\'s own count goes to the log with its reasons, never a field\'s name', async () => {
  const handles = new Map(), logs = [], seen = [];
  let channel;
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow: (_, event) => seen.push(event.message), dialog: {}, log: (...args) => logs.push(args), page: async () => 'ws://127.0.0.1:9/devtools/page/A',
    openCdp: async () => ({on() {}, send: async () => ({}), detach: async () => {}}), attach: async on => { channel = on; }});
  await handles.get('liveOpen')(null, 's1');
  channel.send({kind: 'needs', fields: 8, filled: 6, left: [{label: 'Country', why: 'empty'}, {label: 'Terms', why: 'unticked'}]});
  assert.equal(seen.length, 1, 'the window hears it as before');
  const line = logs.filter(([, text]) => /what the page still needs/.test(text));
  assert.deepEqual(line.map(([, , fields]) => fields), [{session: 's1', left: 2, empty: 1, unticked: 1}]);
  assert.doesNotMatch(JSON.stringify(logs), /Country|Terms/);
  handles.get('liveClose')(null, 's1');
});

test('what a viewer says before the page is ready to listen is kept, in order, and heard once (owner, 24 Dec 2026: his iPhone stayed on "Opening the page")', () => {
  let say; const heard = [], channel = wsChannel({readyState: 1, send() {}, on: (name, fn) => { if (name === 'message') say = message => fn(typeof message === 'string' ? message : JSON.stringify(message)); }});
  assert.ok(say, 'it listens from the start, not only once the page is attached');
  say({t: 'fields'}); say('not json'); say({t: 'ping', id: 1});
  channel.onMessage(message => heard.push(message.t));
  say({t: 'look'});
  assert.deepEqual(heard, ['fields', 'ping', 'look']);
});

test('the window is made taller than its page, so a live picture shows the page to its last line (24 Dec 2026: 139 pixels were never drawn)', async () => {
  for (const [height, set] of [[720, [900]], [900, []]]) {
    const heights = [], cdp = {on() {}, detach: async () => {}, send: async (method, params) => {
      if (method === 'Browser.setWindowBounds') heights.push(params.bounds.height);
      if (method === 'Browser.getWindowForTarget') return {windowId: 1, bounds: {width: 1280, height}};
      return method === 'Runtime.evaluate' && params.expression === 'innerHeight' ? {result: {value: 720}} : {};
    }};
    await attach({readyState: 1, send() {}, on() {}}, {context: () => ({newCDPSession: async () => cdp})}).catch(() => {});
    assert.deepEqual(heights, set);
  }
});

// Why (1 Jan 2027, double-send table O3): the person's click on the page's Submit was known only to the browser, seconds later; the app's Send and a refill went on meanwhile.
test('a click or Enter in the view is noted before the page gets it; typing and moving are not', async () => {
  const noted = [], s = setup({onPagePress: async (session, cdp, message) => { noted.push([session, message.t, message.key || message.type]); }});
  await s.call('liveOpen', 's1');
  const {beforePress} = s.attached[0].options;
  await beforePress({t: 'mouse', type: 'mousePressed', button: 'left', x: 1, y: 2});
  await beforePress({t: 'mouse', type: 'mouseMoved', x: 1, y: 2});
  await beforePress({t: 'key', key: 'Enter'});
  await beforePress({t: 'key', key: 'a'});
  assert.deepEqual(noted, [['s1', 'mouse', 'mousePressed'], ['s1', 'key', 'Enter']]);
});
