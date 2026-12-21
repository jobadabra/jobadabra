// A running update as the window hears it (lib/app-updates.js), over the real installer step and download with a stand-in server. Why (21 Dec 2026, owner, updating 0.9.77 to 0.9.78): the regular check spoke in the
// middle of the download, so the button read "Update to 0.9.78" again, disabled, for over 4 minutes; and a failure was one toast.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createAppUpdates} from '../../../lib/app-updates.js';
import {install} from '../../../lib/updater.js';

const OFFER = {version: '0.9.78', beta: true, url: 'https://example.test/0.9.78', download: 'https://example.test/app.exe', size: 100};
const until = async (what, ready) => { for (let i = 0; i < 2000; i++) { if (ready()) return; await new Promise(resolve => setImmediate(resolve)); } assert.fail(`never: ${what}`); };

function app(t) {
  const told = [], boxes = [], requests = [], settings = {}, quits = [];
  // Every request the app makes: its body is fed by hand; `open` until its signal ends it.
  const fetcher = async (_url, {signal}) => {
    const request = {open: true}, body = new ReadableStream({start(controller) { request.feed = controller; }});
    signal.addEventListener('abort', () => { request.open = false; });
    requests.push(request);
    request.othersOpen = requests.filter(other => other !== request && other.open).length;
    return new Response(body, {headers: {'content-length': '100'}});
  };
  const child = () => ({once: (event, done) => { if (event === 'spawn') setImmediate(done); }, unref() {}});
  const updates = createAppUpdates({Menu: {}, dialog: {showMessageBox: async (_parent, box) => { boxes.push(box.popup); return {response: 0}; }}, track: () => {}, getTelemetry: () => null, windowsStore: false,
    toWindow: (...event) => told.push(event), getWindow: () => ({isDestroyed: () => false}),
    app: {isPackaged: true, getVersion: () => '0.9.77', getPath: () => '/x', quit: () => quits.push(1)},
    updater: {check: async () => ({...OFFER}), install: (update, options) => install(update, {...options, logFile: '', fetcher, platform: 'win32', spawn: child})},
    getStorage: () => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)})});
  const states = () => told.filter(([name]) => name === 'updateProgress').map(([, state]) => state);
  return {updates, told, boxes, requests, quits, settings, states, asked: n => until(`request ${n}`, () => requests.length === n && requests[n - 1].feed), bytes: n => until(`${n} bytes`, () => states().at(-1).bytes === n)};
}

test('the regular check says nothing to the window while an install runs, and offers again after it failed', async t => {
  const {updates, told, requests, asked} = app(t);
  await updates.checkForUpdate();
  const running = updates.installUpdate();
  await asked(1);
  told.length = 0;
  assert.equal((await updates.checkForUpdate()).offer.version, '0.9.78');
  assert.deepEqual(told.filter(([name]) => name === 'update'), [], 'the offer came back over the running install');
  requests[0].feed.error(new TypeError('terminated'));
  assert.equal((await running).ok, false);
  await updates.checkForUpdate();
  assert.equal(told.filter(([name]) => name === 'update').length, 1);
});

test('the window hears each step with the bytes; after a quit the person called off, a press asks the quit again and never installs twice', async t => {
  const {updates, requests, states, asked, bytes, quits, told} = app(t);
  await updates.checkForUpdate();
  const running = updates.installUpdate();
  await asked(1);
  requests[0].feed.enqueue(new Uint8Array(40));
  await bytes(40);
  assert.deepEqual([states().at(-1).step, states().at(-1).total, states().at(-1).from, states().at(-1).version], ['download', 100, '0.9.77', '0.9.78']);
  requests[0].feed.enqueue(new Uint8Array(60)); requests[0].feed.close();
  assert.equal((await running).ok, true);
  assert.deepEqual([...new Set(states().map(state => state.step))], ['download', 'ready', 'restart']);
  told.length = 0;
  assert.deepEqual([await updates.installUpdate({again: true}), requests.length, quits.length], [{ok: true}, 1, 2], 'one download, the quit asked again');
  await updates.checkForUpdate();
  assert.deepEqual(told, []);
});

test('a lost connection stays as failed with its bytes, and Try again starts a new download', async t => {
  const {updates, requests, states, settings, asked, bytes, boxes} = app(t);
  await updates.checkForUpdate();
  const running = updates.installUpdate();
  await asked(1);
  requests[0].feed.enqueue(new Uint8Array(40)); await bytes(40);
  requests[0].feed.error(new TypeError('terminated'));
  await running;
  const {step, why, bytes: got, total, url} = updates.getUpdateProgress();
  assert.deepEqual([step, why, got, total, url, settings.updateTried], ['failed', 'lost', 40, 100, OFFER.url, null]);
  const again = updates.installUpdate({again: true});
  await asked(2);
  assert.deepEqual([states().at(-1).step, states().at(-1).bytes, states().at(-1).why], ['download', 0, undefined]);
  requests[1].feed.enqueue(new Uint8Array(100)); requests[1].feed.close();
  assert.equal((await again).ok, true);
  assert.deepEqual(boxes, ['update-windows'], 'the window says the failure; no second dialog');
});

test('Start again ends the first download before the second begins, twice pressed starts one, and it never reads as a failure', async t => {
  const {updates, requests, states, asked, bytes} = app(t);
  await updates.checkForUpdate();
  const first = updates.installUpdate();
  await asked(1);
  requests[0].feed.enqueue(new Uint8Array(40)); await bytes(40);
  const pressed = [updates.installUpdate({again: true}), updates.installUpdate({again: true}), updates.installUpdate()];
  await asked(2);
  assert.deepEqual([requests[0].open, requests[1].othersOpen], [false, 0], 'the first request was closed when the second was made');
  assert.deepEqual(await first, {ok: false, stopped: true});
  requests[1].feed.enqueue(new Uint8Array(100)); requests[1].feed.close();
  assert.deepEqual((await Promise.all(pressed)).map(each => each.ok), [true, true, true]);
  assert.equal(requests.length, 2);
  assert.ok(!states().some(state => state.step === 'failed'));
});

test('Check for Updates in the menu during an install opens the window\'s pop-up, never a second question', async t => {
  const {updates, requests, asked, told, boxes} = app(t);
  await updates.checkForUpdate();
  const running = updates.installUpdate();
  await asked(1);
  await updates.checkForUpdatesNow();
  assert.deepEqual([told.at(-1)[0], boxes], ['updateShow', []]);
  requests[0].feed.error(new Error('over')); await running;
});
