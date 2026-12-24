// lib/quit-on-page.js through the real quit check (lib/lifecycle.js): a sent application stopped at its site's check, its page open, is named before a quit, an update or a restart closes that page.
// Why (owner, 24 Dec 2026: "Yes, warn me"): after an update such a page is gone and cannot be opened again (A288).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {installQuitHandling} from '../../../lib/lifecycle.js';
import {askedBy} from '../../../lib/quit-asker.js';
import {openOnes} from '../../../lib/quit-on-page.js';

const SENT = {id: 's1', company: 'Acme', background: {mode: 'fill', state: 'manual_submit_required', reason: 'captcha_runtime', manualOverride: true, attempt: 'a1', submittedAt: 1}};
const FILLING = {id: 's2', company: 'Globex', background: {mode: 'fill', state: 'filling'}};
const settle = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)));

function rig({listed = [SENT], open = ['s1'], busy = null, native = null} = {}) {
  const s = {calls: [], rows: null, answer: null, looks: 0, boxes: []};
  const app = {on: () => {}, quit: () => { s.calls.push('quit'); beforeQuit({preventDefault: () => s.calls.push('held again')}); }}, settings = {};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch)}, window = {show: () => {}, isDestroyed: () => false};
  const beforeQuit = installQuitHandling({app, platform: 'darwin', state: () => ({storage, window}),
    pipeline: {running: () => busy, queued: () => [], taskName: () => 'Find jobs', freezeQueue: () => {}, stopRunning: () => Promise.resolve(), hasChildren: () => false, whenIdle: () => new Promise(() => {})},
    terminals: {running: () => [], list: () => listed, label: () => '', shutdown: () => {}}, shouldAskOnQuit: () => false, askWhyLeaving: () => {},
    showDialog: (_parent, box) => { s.boxes.push(box); return native; }, icon: () => ({}), getWindows: () => [window], toWindow: (...said) => s.calls.push(said), notify: () => {}, onCancel: () => s.calls.push('kept'),
    cloudQuit: {goingOn: () => [], serversTake: async () => false}, openPages: async () => { s.looks += 1; if (open instanceof Error) throw open; return new Set(open); },
    popup: {ask: ({rows, fresh}, answer) => { if (native !== null) return false; Object.assign(s, {rows, fresh, answer}); return true; }, tell: () => true, close: () => {}, open: () => false}});
  s.quit = async who => { askedBy(who); beforeQuit({preventDefault: () => s.calls.push('held')}); await settle(); };
  return s;
}

test('a quit, an update and a restart name it; Quit anyway goes through, Keep working opens the application', async () => {
  for (const who of ['menu', 'update', 'restart']) {
    const s = rig();
    await s.quit(who);
    assert.deepEqual(s.rows, [{title: '1 application waits for you on its page', note: 'Acme. The page closes, and we can’t reopen it.', waits: false, onPage: 1}], who);
    s.answer('quit');
    assert.deepEqual(s.calls, ['held', 'quit'], `${who}: the person can always quit, and is not asked twice`);
    const keep = rig();
    await keep.quit(who); keep.answer('keep');
    assert.deepEqual(keep.calls, ['held', 'kept', ['session', 'open', {id: 's1'}]]);
  }
});

test('several of them: Open the applications leads to the Needs you list', async () => {
  const both = {listed: [SENT, {...SENT, id: 's3', company: 'Initech'}], open: ['s1', 's3']}, s = rig(both);
  await s.quit('menu'); s.answer('keep');
  assert.deepEqual([s.rows[0].title, s.rows[0].onPage, s.calls.at(-1)], ['2 applications wait for you on their pages', 2, ['openTarget', {view: 'sessions', tab: 'needs'}]]);
  const box = rig({...both, native: 0});
  await box.quit('menu');
  assert.deepEqual([box.boxes[0].message, box.boxes[0].buttons[0], box.calls.at(-1)[0]], ['Finish these applications first?', 'Open the applications', 'openTarget']);
});

test('an update still asks nothing about the applications it goes on with; a quit names both', async () => {
  const update = rig({listed: [SENT, FILLING]});
  await update.quit('update');
  assert.deepEqual(update.rows.map(row => row.title), ['1 application waits for you on its page']);
  const quit = rig({listed: [SENT, FILLING]});
  await quit.quit('menu');
  assert.deepEqual(quit.rows.map(row => row.title), ['1 application waits for you on its page', '1 application being filled']);
  const only = rig({listed: [FILLING]});
  await only.quit('update');
  assert.deepEqual([only.rows, only.calls, only.looks], [null, [], 0]);
});

test('nothing is asked when the page is gone, or for one that was not sent, was finished, or waits for something else', async () => {
  const gone = rig({open: []});
  await gone.quit('update');
  assert.deepEqual([gone.rows, gone.calls], [null, ['held', 'quit']], 'the same quit goes on');
  const {attempt: _attempt, submittedAt: _at, ...notSent} = SENT.background;
  for (const item of [{...SENT, background: notSent}, {...SENT, outcome: 'submitted'}, {...SENT, background: {...SENT.background, reason: 'incomplete_or_uncertain'}}]) {
    const s = rig({listed: [item]});
    await s.quit('menu');
    assert.deepEqual([s.rows, s.calls], [null, []], 'the quit is not even held');
  }
});

test('a browser that fails or hangs has not said that the page is gone: it is named', async () => {
  const failed = rig({open: new Error('busy')});
  await failed.quit('menu');
  assert.equal(failed.rows.length, 1);
  assert.deepEqual([...await openOnes([SENT], () => new Promise(() => {}), {ms: 5})], ['s1']);
});

test('while the question is open the row goes when the application is finished', async () => {
  const listed = [{...SENT}], s = rig({listed});
  await s.quit('menu');
  listed[0].outcome = 'submitted';
  assert.deepEqual(s.fresh(), []);
});

test('the system box says it too, alone and beside other work', async () => {
  const alone = rig({native: 1});
  await alone.quit('menu');
  assert.deepEqual([alone.boxes[0].detail, alone.boxes[0].buttons], ['1 application waits for you on its page\nAcme. The page closes, and we can’t reopen it.', ['Open the application', 'Quit anyway']]);
  assert.equal(alone.boxes[0].message, 'Finish this application first?');
  assert.equal(alone.calls.at(-1), 'quit');
  const beside = rig({native: 2, busy: {kind: 'search'}});
  await beside.quit('menu');
  assert.match(beside.boxes[0].detail, /The page closes, and we can’t reopen it\.$/);
  assert.equal(beside.calls.at(-1), 'kept');
});
