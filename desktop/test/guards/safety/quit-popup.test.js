// Guard: safety — the app's own quit pop-up (lib/quit-popup-handlers.js, lib/lifecycle.js) must never hold a quit, a shutdown or an update, and "Quit when done" must never quit over failed work (owner, 13 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {installQuitHandling} from '../../../lib/lifecycle.js';
import {createQuitPopup, rowsOf} from '../../../lib/quit-popup-handlers.js';

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const FORM = {id: 's1', company: 'Acme', background: {mode: 'fill', state: 'filling'}};

// The real lifecycle and the real channel on fake Electron parts. `native`: the button the system box answers with; `win`: what the window is like.
function world({native = 2, win = {}, busy = {kind: 'search'}, sessions = [], important = [], drawnMs = 25, runs = [], offer = null, slowMs} = {}) {
  const calls = [], sent = [], on = {}, power = {}, contents = {isDestroyed: () => false, isCrashed: () => !!win.crashed};
  const window = {show: () => {}, isDestroyed: () => !!win.destroyed, isVisible: () => !win.hidden, isMinimized: () => !!win.minimized, webContents: contents};
  let handler, idle, working = busy;
  const whenIdle = new Promise(resolve => { idle = () => { working = null; resolve(); }; });
  const app = {on: (name, fn) => { on[name] = fn; }, quit: () => calls.push('quit'), whenReady: () => Promise.resolve()};
  const storage = {settings: () => ({}), saveSettings: () => {}};
  const getWindow = () => (win.none ? null : window);
  const popup = createQuitPopup({ipcMain: {handle: (_, fn) => { handler = fn; }}, getWindow, toWindow: (...args) => sent.push(args), storage: () => storage, drawnMs,
    always: {offerNow: async () => ({kind: 'off', hours: 24, days: 3}), asked: () => calls.push('asked'), answered: () => calls.push('answered'), check: async () => ({known: false, on: false})}});
  const before = installQuitHandling({app, platform: 'darwin', state: () => ({storage, window: getWindow()}), popup, powerMonitor: {on: (name, fn) => { power[name] = fn; }}, slowMs,
    pipeline: {running: () => working, queued: () => [], taskName: kind => kind, freezeQueue: () => calls.push('freeze'), stopRunning: () => { calls.push('stop'); return Promise.resolve(); }, hasChildren: () => false, whenIdle: () => whenIdle, runs: () => runs},
    terminals: {running: () => [], list: () => sessions, label: () => 'Company', shutdown() {}}, critical: {labels: () => important, whenDone: () => Promise.resolve(), failedSince: () => []}, shouldAskOnQuit: () => false,
    showDialog: () => { calls.push('system box'); return native; }, icon: () => ({}), getWindows: () => [window], toWindow: (...args) => sent.push(args), notify: (...args) => calls.push(`notify ${args[0]}`), onCancel: () => calls.push('stays'),
    ...(offer ? {cloudQuit: {offerFor: () => offer, chooseCloud: async () => 'stay'}} : {})});
  const view = () => sent.filter(([name, given]) => name === 'quitPopup' && given?.rows).at(-1)?.[1];
  const said = (word, {sender = contents, id = view()?.id, ...more} = {}) => handler({sender}, {id, said: word, ...more});
  return {calls, sent, power, app, idle, said, view, opened: fn => on['browser-window-created'](null, {on: fn}), quit: () => { let held = false; before({preventDefault: () => { held = true; }}); return held; }};
}
const drawn = async given => { const w = world(given); assert.equal(w.quit(), true); await tick(); await w.said('drawn'); return w; };

test('work running: the pop-up opens, not the system box; Keep working stays, Quit anyway stops the work and quits', async () => {
  const stay = await drawn(); await stay.said('keep');
  assert.deepEqual(stay.calls, ['stays']);
  const go = await drawn(); await go.said('quit');
  assert.deepEqual(go.calls, ['freeze', 'stop', 'quit']);
  assert.equal(go.quit(), false, 'the quit that follows is not asked again');
});

test('nothing running: no pop-up and no box', () => {
  const w = world({busy: null});
  assert.equal(w.quit(), false);
  assert.deepEqual([w.calls, w.sent], [[], []]);
});

test('a window that is closed, hidden, minimized, crashed or gone: the system box at once', () => {
  for (const win of [{none: true}, {hidden: true}, {minimized: true}, {crashed: true}, {destroyed: true}]) {
    const w = world({win}); w.quit();
    assert.deepEqual(w.calls, ['system box', 'stays'], JSON.stringify(win));
  }
});

test('a window that does not draw the pop-up in time (not responding, or while an update waits for the quit): the system box, and a late answer does nothing', async () => {
  const w = world({native: 1}); w.quit(); await tick();
  const id = w.view().id;
  assert.deepEqual(w.calls, [], 'it gets its time first');
  await tick(40);
  assert.deepEqual(w.calls, ['system box', 'freeze', 'stop', 'quit']);
  assert.deepEqual(w.sent.at(-1), ['quitPopup', null], 'a pop-up that draws late is closed');
  assert.deepEqual(await w.said('keep', {id}), {ok: false});
});

test('a second quit while the pop-up is open: the system box', async () => {
  const w = await drawn({native: 1}); w.quit();
  assert.deepEqual(w.calls, ['system box', 'freeze', 'stop', 'quit']);
});

test('shutdown and log-out ask nothing, on macOS and on Windows, and what ran is kept for the next start', async () => {
  const mac = world(); await tick(); mac.power.shutdown();
  assert.equal(mac.quit(), false);
  assert.deepEqual(mac.calls, ['freeze', 'stop']);
  const names = [], win = world(); win.opened((name, fn) => { names.push(name); if (name === 'query-session-end') fn(); });
  assert.equal(win.quit(), false);
  assert.deepEqual(names, ['query-session-end', 'session-end']);
});

test('the channel takes only its own words, from the app\'s own window, for the pop-up that is open', async () => {
  const w = await drawn();
  assert.deepEqual(await w.said('quit', {sender: {}}), {ok: false}, 'another page');
  assert.deepEqual(await w.said('quit', {id: 'quit-99'}), {ok: false}, 'another pop-up');
  assert.deepEqual(await w.said('exit'), {ok: false}, 'another word');
  assert.deepEqual(w.calls, []);
});

test('turning Always on on never quits', async () => {
  const w = await drawn();
  await w.said('turning'); await w.said('check'); await w.said('settled'); await tick();
  assert.deepEqual(w.calls, ['asked', 'answered']);
});

test('Quit when done: quits by itself when the work is done; Keep working takes it back', async () => {
  const done = await drawn(); await done.said('done'); await tick();
  assert.deepEqual(done.calls, []);
  done.idle(); await tick();
  assert.deepEqual(done.calls, ['quit']);
  const back = await drawn(); await back.said('done'); await back.said('keep'); back.idle(); await tick();
  assert.deepEqual(back.calls, ['stays'], 'it does not quit later');
});

test('Quit when done and the work fails: the app stays open and says what failed, in the pop-up or, without a window, as a notice', async () => {
  const runs = [{kind: 'search', ok: false, endedAt: new Date(Date.now() + 60000).toISOString()}];   // clock: relative, it ends after the press
  const w = await drawn({runs}); await w.said('done'); w.idle(); await tick();
  assert.deepEqual(w.calls, ['stays']);
  assert.equal(w.sent.at(-1)[1].state.name, 'broke');
  const win = {}, gone = await drawn({runs, win}); await gone.said('done'); win.hidden = true; gone.idle(); await tick();
  assert.equal(gone.calls.length, 2);
  assert.match(gone.calls[1], /^notify search did not finish/);
});

test('Quit when done and the work never ends: the pop-up says it takes long, and Quit now still works', async () => {
  const w = await drawn({slowMs: 10}); await w.said('done'); await tick(30);
  assert.deepEqual(w.sent.at(-1)[1].state, {name: 'slow'});
  await w.said('quit');
  assert.deepEqual(w.calls, ['freeze', 'stop', 'quit']);
});

test('a quit that hands applications to the cloud keeps the system box: there "this stops" would be untrue', () => {
  const w = world({busy: null, sessions: [FORM], offer: 'on', native: 0}); w.quit();
  assert.equal(w.calls[0], 'system box');
});

test('work that Always on cannot help with: the pop-up says nothing about Always on; a search beside it brings the offer back', async () => {
  const alone = world({busy: null, important: ['Exporting your data']}); alone.quit(); await tick();
  assert.equal(alone.view().offer.kind, '');
  const both = world({important: ['Exporting your data']}); both.quit(); await tick();
  assert.equal(both.view().offer.kind, 'off');
  for (const w of [alone, both]) await w.said('keep');
});

test('the rows: only work the app can wait for says so; forms being filled always stop', () => {
  const rows = rowsOf({busy: {kind: 'search'}, queue: [{kind: 'mail'}], sessions: [FORM, {company: 'Globex'}], important: ['Exporting your data'], taskName: kind => ({search: 'Find jobs', mail: 'Gmail check'})[kind], label: session => session.company});
  assert.deepEqual(rows.map(row => [row.title, row.waits]), [['Exporting your data', true], ['Find jobs', true], ['1 task waiting', true], ['1 application being filled', false], ['1 application being filled', false]]);
  assert.match(rows[0].note, /half done/);
  assert.match(rows[3].note, /^Acme\. You find them in Applying/);
});
