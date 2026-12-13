// Guard: safety — a question drawn as our own pop-up (lib/own-popup-handlers.js) is answered only by the person: never by another page, never by a button that is not there, and a window that cannot draw it gives the system box, or Cancel.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import {test} from 'node:test';
import {createOwnPopup} from '../../../lib/own-popup-handlers.js';
import {jsFiles} from '../../toast-scan.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 5));
function world({visible = true, window: has = true, loading = false} = {}) {
  const contents = Object.assign(new EventEmitter(), {isDestroyed: () => false, isCrashed: () => false, isLoading: () => loading});
  const window = {webContents: contents, isDestroyed: () => false, isVisible: () => visible, isMinimized: () => false};
  const app = new EventEmitter(), sent = [], boxes = [], handlers = {};
  const state = {window: has ? window : null};
  const system = {showMessageBox: async (...args) => { boxes.push(args); return {response: 7}; }, showOpenDialog: () => 'picker'};
  const own = createOwnPopup({ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, system, app, getWindow: () => state.window, toWindow: (...args) => sent.push(args), drawnMs: 30});
  const say = (said, {id = sent.at(-1)[1].id, sender = contents} = {}) => handlers.ownPopup({sender}, {id, said});
  return {...own, app, contents, window, state, system, sent, boxes, say};
}
const ASK = {type: 'warning', message: 'Delete it?', detail: 'It is gone.', buttons: ['Cancel', 'Delete'], defaultId: 0, cancelId: 0, danger: true};

test('the window draws the question; the pressed button is the answer, and the rest of the dialog object is Electron\'s', async () => {
  const w = world(), answer = w.dialog.showMessageBox(w.window, ASK);
  await settle();
  assert.deepEqual(w.sent[0][1], {id: 'ask-1', title: 'Delete it?', text: 'It is gone.', buttons: ['Cancel', 'Delete'], type: 'warning', defaultId: 0, cancelId: 0, danger: true, glyph: '', then: ''});
  assert.deepEqual(w.say('drawn'), {ok: true});
  assert.deepEqual(w.say(1), {ok: true});
  assert.equal((await answer).response, 1);
  assert.deepEqual([w.boxes.length, w.dialog.showOpenDialog()], [0, 'picker']);
});

test('another page, an unknown pop-up or a button that is not there answers nothing', async () => {
  const w = world(); let done = false;
  w.dialog.showMessageBox(w.window, ASK).then(() => { done = true; });
  await settle(); w.say('drawn');
  for (const [said, more] of [[1, {sender: {}}], [1, {id: 'ask-99'}], [2], [-1], ['1'], [null]]) assert.deepEqual(w.say(said, more), {ok: false});
  await settle();
  assert.equal(done, false);
});

test('no window that can show it, or one that does not draw it in time: the system box, as it is at that moment', async () => {
  for (const w of [world({visible: false}), world({window: false}), world()]) {
    w.system.showMessageBox = async (...args) => { w.boxes.push(args); return {response: 5}; };   // a test that replaces it later is asked, not the first one
    assert.equal((await w.dialog.showMessageBox(w.state.window, ASK)).response, 5);
    assert.equal(w.boxes[0].at(-1), ASK);
  }
});

test('a reload, a crash or a closed window is Cancel, never the action', async () => {
  for (const name of ['did-start-loading', 'render-process-gone', 'destroyed']) {
    const w = world(), answer = w.dialog.showMessageBox(w.window, {...ASK, buttons: ['Delete', 'Cancel'], defaultId: 0, cancelId: 1});
    await settle(); w.say('drawn'); w.contents.emit(name);
    assert.equal((await answer).response, 1, name);
  }
});

test('two at once keep their own answers (⌘Q over an open question)', async () => {
  const w = world(), first = w.dialog.showMessageBox(w.window, ASK), second = w.dialog.showMessageBox(w.window, ASK);
  await settle();
  const [a, b] = w.sent.map(([, view]) => view.id);
  for (const id of [a, b]) w.say('drawn', {id});
  w.say(0, {id: b}); w.say(1, {id: a});
  assert.deepEqual([(await first).response, (await second).response], [1, 0]);
});

test('during the start\'s load it waits for the page, not for the system box', async () => {
  const w = world({loading: true}), answer = w.dialog.showMessageBox(w.window, ASK);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual([w.sent.length, w.boxes.length], [0, 0]);
  w.contents.emit('did-finish-load'); await settle(); w.say('drawn'); w.say(1);
  assert.equal((await answer).response, 1);
});

test('a notice that needs the person waits for the window to open again, and never becomes a system box', async () => {
  const w = world({window: false}), asked = w.show(ASK);
  assert.equal(w.sent.length, 0);
  w.state.window = w.window; w.app.emit('browser-window-created', {}, w.window);
  await settle(); w.say('drawn'); w.say(1);
  assert.equal(await asked.answer, 1);
  const over = world({window: false}), late = over.show(ASK);
  late.close(); over.state.window = over.window; over.app.emit('browser-window-created', {}, over.window);
  await settle();
  assert.deepEqual([await late.answer, over.sent.length, over.boxes.length], [0, 0, 0]);
});

test('no system question is left where the window can ask: the pages call confirmPopup, and the sync box stays only before a window or at quit', () => {
  const read = file => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
  const code = text => text.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').replace(/\/\/ .*$/gm, '');
  const pages = jsFiles('renderer').map(file => file.replaceAll('\\', '/'));
  assert.ok(pages.length > 100, 'the scan found the pages');
  assert.deepEqual(pages.filter(file => /(^|[^.\w])(window\.)?(confirm|alert|prompt)\(\s*(t\(|byStore|['"`])/m.test(code(read(file)))), []);
  const sync = jsFiles('lib').map(file => file.replaceAll('\\', '/')).filter(file => /showMessageBoxSync|showErrorBox/.test(code(read(file))));
  assert.deepEqual(sync.sort(), ['lib/applications.js', 'lib/save-notice.js']);
});
