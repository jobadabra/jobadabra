// Guard: safety — the app's own quit pop-up (lib/quit-popup-handlers.js, lib/lifecycle.js) must never hold a quit, a shutdown or an update, and "Quit when done" must never quit over failed work (owner, 13 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keepCloudAuto} from '../../../lib/cloud-auto.js';
import {askedBy} from '../../../lib/quit-asker.js';
import {installQuitHandling} from '../../../lib/lifecycle.js';
import {createQuitPopup, rowsOf} from '../../../lib/quit-popup-handlers.js';

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const AWAY = 'If you are away for a few days, a form may have to be filled again.';
const FORM = {id: 's1', company: 'Acme', background: {mode: 'fill', state: 'filling'}};

// The real lifecycle and the real channel on fake Electron parts. `native`: the button the system box answers with; `win`: what the window is like.
function world({native = 2, win = {}, busy = {kind: 'search'}, sessions = [], important = [], drawnMs = 25, runs = [], servers = null, queue = [], slowMs, opens = true, freshMs} = {}) {
  const calls = [], sent = [], on = {}, power = {}, contents = {isDestroyed: () => false, isCrashed: () => !!win.crashed};
  const window = {show: () => { win.hidden = false; }, restore: () => { win.minimized = false; }, isDestroyed: () => !!win.destroyed, isVisible: () => !win.hidden, isMinimized: () => !!win.minimized, webContents: contents};
  let handler, idle, working = busy;
  const whenIdle = new Promise(resolve => { idle = () => { working = null; resolve(); }; });
  const app = {on: (name, fn) => { on[name] = fn; }, quit: () => calls.push('quit'), whenReady: () => Promise.resolve()};
  const storage = {settings: () => ({}), saveSettings: () => {}};
  const getWindow = () => (win.none ? null : window);
  const popup = createQuitPopup({ipcMain: {handle: (_, fn) => { handler = fn; }}, getWindow, toWindow: (...args) => sent.push(args), storage: () => storage, drawnMs, freshMs,
    always: {offerNow: async () => ({kind: 'off', hours: 24, days: 3}), asked: () => calls.push('asked'), answered: () => calls.push('answered'), check: async () => ({known: false, on: false})}});
  const before = installQuitHandling({app, platform: 'darwin', state: () => ({storage, window: getWindow()}), popup, createWindow: () => { if (opens) win.none = win.destroyed = false; },
    powerMonitor: {on: (name, fn) => { power[name] = fn; }}, slowMs,
    pipeline: {running: () => working, queued: () => queue, taskName: kind => kind, freezeQueue: () => calls.push('freeze'), stopRunning: () => { calls.push('stop'); return Promise.resolve(); }, hasChildren: () => false, whenIdle: () => whenIdle, runs: () => runs},
    terminals: {running: () => [], list: () => sessions, label: () => 'Company', shutdown() {}}, critical: {labels: () => important, whenDone: () => Promise.resolve(), failedSince: () => []}, shouldAskOnQuit: () => false,
    showDialog: () => { calls.push('system box'); return native; }, icon: () => ({}), getWindows: () => [window], toWindow: (...args) => sent.push(args), notify: (...args) => calls.push(`notify ${args[0]}`), onCancel: () => calls.push('stays'),
    stopApplications: async () => { calls.push('stop applications'); },
    cloudQuit: {goingOn: (_storage, list) => (servers ? list.filter(session => session.background?.mode === 'auto') : []), serversTake: async () => servers()}});
  if (servers) keepCloudAuto(storage, {declineQuit: () => calls.push('nothing to our servers')});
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

// Owner, 14 Dec 2026, on the system box: "let's transform this to in app/custom own popup".
test('a window that is closed, hidden or minimized comes forward and asks in the app\'s own pop-up, never the system box', async () => {
  for (const win of [{none: true}, {hidden: true}, {minimized: true}, {destroyed: true}]) {
    const before = JSON.stringify(win), w = await drawn({win});
    assert.deepEqual([win.none, win.hidden, win.minimized, win.destroyed].some(Boolean), false, `${before}: on the screen`);
    assert.ok(w.view().rows.length, before);
    await w.said('keep');
    assert.deepEqual(w.calls, ['stays'], before);
  }
});

test('no window can draw it (its page crashed, or none can be opened): the system box at once', () => {
  for (const given of [{win: {crashed: true}}, {win: {none: true}, opens: false}]) {
    const w = world(given); w.quit();
    assert.deepEqual(w.calls, ['system box', 'stays'], JSON.stringify(given));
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

test('a second quit while the pop-up is open asks afresh in the pop-up; one that hangs gives the system box', async () => {
  const w = await drawn(), first = w.view().id;
  w.quit(); await tick();
  assert.notEqual(w.view().id, first);
  assert.deepEqual(w.calls, []);
  await w.said('drawn'); await w.said('quit');
  assert.deepEqual(w.calls, ['freeze', 'stop', 'quit']);
  const hung = await drawn({native: 1}); hung.quit(); await tick(40);
  assert.deepEqual(hung.calls, ['system box', 'freeze', 'stop', 'quit']);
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

// Owner, 23 Dec 2026 (A265): our servers are named only when they said yes at this quit, and only then does the quit hand over.
const AUTO = {id: 's2', company: 'Beta', background: {mode: 'auto', state: 'filling'}};
test('our servers said yes: the row says so and Quit hands over; Stop all and quit hands over nothing', async () => {
  const w = await drawn({busy: null, sessions: [AUTO], servers: () => true});
  assert.deepEqual(w.view().rows.map(row => [row.server, row.goesOn, row.note]), [[true, undefined, 'Beta. Full automation finishes and sends.']]);
  await w.said('quit');
  assert.deepEqual(w.calls, ['freeze', 'stop', 'quit']);
  const stop = await drawn({busy: null, sessions: [AUTO], servers: () => true}); await stop.said('stop'); await tick();
  assert.deepEqual(stop.calls, ['stop applications', 'nothing to our servers', 'freeze', 'stop', 'quit']);
});
test('our servers said no, or did not answer: nothing is promised, and Quit hands nothing over', async () => {
  for (const servers of [() => false, () => { throw new Error('offline'); }]) {
    const w = await drawn({busy: null, sessions: [AUTO], servers}); await tick();
    assert.deepEqual(w.view().rows.map(row => [!!row.server, row.goesOn]), [[false, true]]);
    await w.said('quit');
    assert.deepEqual(w.calls, ['nothing to our servers', 'freeze', 'stop', 'quit']);
  }
});
test('one goes on there, one waits here: each is named in its own row', async () => {
  const w = await drawn({busy: null, sessions: [FORM, AUTO], servers: () => true});
  assert.deepEqual(w.view().rows.map(row => [!!row.server, row.note]), [[true, 'Beta. Full automation finishes and sends.'], [false, `Acme. Nothing is sent without you. ${AWAY}`]]);
  await w.said('keep');
});
test('Quit when done keeps to what was said: with no yes from our servers, nothing goes to them at the end', async () => {
  const w = await drawn({sessions: [AUTO], servers: () => false}); await w.said('done'); w.idle(); await tick();
  assert.deepEqual(w.calls, ['nothing to our servers', 'quit']);
});

// Owner, 23 Dec 2026: "Yes, ask only then".
test('an update or a restart asks nothing when only applications are being filled, also at its own second quit, and hands nothing over; a person\'s quit asks', async () => {
  for (const by of ['update', 'restart']) {
    const w = world({busy: null, sessions: [FORM, AUTO], servers: () => true});
    askedBy(by); assert.equal(w.quit(), false, by);
    askedBy('the quit under way'); assert.equal(w.quit(), false, `${by}: the quit that goes on`);
    await tick();
    assert.deepEqual([w.calls, w.sent], [['nothing to our servers', 'nothing to our servers'], []]);
    askedBy('menu'); assert.equal(w.quit(), true, `${by}: a later quit of the person`);
    await tick(); await w.said('drawn'); await w.said('keep');
  }
});
test('an update or a restart still asks about a search, a waiting task, an export, a CV or a form in Chrome', async () => {
  for (const given of [{}, {busy: null, queue: [{kind: 'search'}]}, {busy: null, important: ['Exporting your data']}, {busy: null, important: ['Tailoring your CV']}]) for (const by of ['update', 'restart']) {
    const w = world({sessions: [FORM], ...given});
    askedBy(by); assert.equal(w.quit(), true, `${by} ${JSON.stringify(given)}`);
    await tick(); await w.said('drawn'); await w.said('keep');
  }
});

test('only lib/lifecycle.js askQuit asks about a quit: main.js hands the system box to nothing else', async () => {
  const fs = await import('node:fs'), read = name => fs.readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
  assert.equal(read('lib/lifecycle.js').match(/showDialog\(/g).length, 1);
  assert.equal(read('main.js').match(/showMessageBoxSync/g).length, 1);
});

test('work that Always on cannot help with: the pop-up says nothing about Always on; a search beside it brings the offer back', async () => {
  const alone = world({busy: null, important: ['Exporting your data']}); alone.quit(); await tick();
  assert.equal(alone.view().offer.kind, '');
  const both = world({important: ['Exporting your data']}); both.quit(); await tick();
  assert.equal(both.view().offer.kind, 'off');
  for (const w of [alone, both]) await w.said('keep');
});

test('the rows: only work the app can wait for says so; a hidden form continues at the next start, one in Chrome does not', () => {
  const rows = rowsOf({busy: {kind: 'search'}, queue: [{kind: 'mail'}], sessions: [FORM, {company: 'Globex'}], important: ['Exporting your data'], taskName: kind => ({search: 'Find jobs', mail: 'Gmail check'})[kind], label: session => session.company});
  assert.deepEqual(rows.map(row => [row.title, row.waits]), [['Exporting your data', true], ['Find jobs', true], ['1 task waiting', true], ['1 application being filled', false], ['1 application being filled', false]]);
  assert.match(rows[0].note, /half done/);
  assert.deepEqual(rows.map(row => !!row.goesOn), [false, false, false, true, false]);
  assert.equal(rows[3].note, `Acme. Nothing is sent without you. ${AWAY}`);
  assert.equal(rowsOf({sessions: [FORM, {company: 'Initech', background: {mode: 'auto', state: 'queued'}}], label: session => session.company})[0].note, `Acme, Initech. Full automation may send them then. ${AWAY}`);
});

test('a tailoring the person pressed can be waited for, and its line says the CV is lost, not "half done"', () => {
  const [row] = rowsOf({important: ['Tailoring your CV'], taskName: kind => kind, label: session => session.company});
  assert.deepEqual([row.title, row.waits], ['Tailoring your CV', true]);
  assert.match(row.note, /not saved yet.*tailor it again/);
});

test('A239: a fill that ends while the pop-up is open leaves its rows', async () => {
  const sessions = [{...FORM}], w = world({busy: null, sessions, freshMs: 5});
  w.quit(); await tick(); await w.said('drawn');
  assert.equal(w.view().rows.length, 1);
  const rows = () => w.sent.filter(([name, given]) => name === 'quitPopup' && given?.state?.name === 'rows').map(([, given]) => given.state.rows);
  await tick(30);
  assert.deepEqual(rows(), [], 'nothing changed: nothing is sent');
  sessions.length = 0;
  await tick(30);
  assert.deepEqual(rows(), [[]]);
  await w.said('keep');
});

test('A239: work that ends before the pop-up is drawn is not in what it opens with', async () => {
  const sessions = [{...FORM}], w = world({busy: null, sessions, freshMs: 5});
  w.quit(); sessions.length = 0;
  await tick(30);
  assert.deepEqual(w.view().rows, []);
  await w.said('drawn'); await w.said('keep');
});
