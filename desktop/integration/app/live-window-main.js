// Electron main script for live-window.test.js: the app's real own-window (lib/live-window.js), live view and review handlers, over a held page of its own: an offscreen window of this same Electron with a local form.
// The "drawer" is an empty stand-in window with the app's own preload. Never the owner's app, profile or Keychain (a throwaway userData folder); no window is shown.
import {BrowserWindow, app, ipcMain} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLiveWindow} from '../../lib/live-window.js';
import {registerLiveViewHandlers} from '../../lib/live-view-handlers.js';
import {createReviewAnswers} from '../../lib/review-answers.js';

const {JP_LIVE_DIR: folder, JP_LIVE_OUT: out, JP_LIVE_URL: url} = process.env;
if (!folder || !out || !url) throw new Error('JP_LIVE_DIR, JP_LIVE_OUT and JP_LIVE_URL are required');
app.setPath('userData', path.join(folder, 'user-data'));
app.commandLine.appendSwitch('remote-debugging-port', '0');   // the held page is reached over its CDP address, as the hidden browser's is
app.dock?.hide();
app.on('window-all-closed', () => {});
const here = fileURLToPath(new URL('../..', import.meta.url)), HANG_MS = 15000;   // a hang guard: each wait names what it waits for
async function until(read, what) {
  for (const end = Date.now() + HANG_MS; ;) {
    const got = await read();
    if (got) return got;
    if (Date.now() > end) throw new Error(`hung waiting for ${what}`);
    await new Promise(done => setTimeout(done, 25));
  }
}

app.whenReady().then(async () => {
  const answer = {}, made = [];
  class Captured extends BrowserWindow { constructor(options) { super(options); made.push(this); } }
  try {
    const held = new BrowserWindow({show: false, width: 1000, height: 700, webPreferences: {offscreen: true}});
    await held.loadURL(url);
    await until(() => held.webContents.getTitle() === 'step 2', 'the form\'s second step');
    const portFile = path.join(folder, 'user-data', 'DevToolsActivePort'), port = await until(() => fs.existsSync(portFile) && Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]), 'the debugging port');
    const address = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(one => one.url === url).webSocketDebuggerUrl;
    const drawer = new BrowserWindow({show: false, webPreferences: {preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true}});
    const toWindow = (channel, payload) => { if (!drawer.isDestroyed()) drawer.webContents.send(channel, payload); };
    const live = createLiveWindow({BrowserWindow: Captured, here, hidden: true, getMain: () => drawer, onClosed: session => toWindow('liveWindow', {session, open: false})});
    const page = async () => address, storage = {path: name => path.join(folder, name)};
    ipcMain.handle('locale', () => ({choice: 'en', locale: 'en'}));
    ipcMain.handle('uiLog', () => true);
    registerLiveViewHandlers({storage, ipcMain, toWindow, page, liveWindow: live, review: createReviewAnswers({page, ready: () => true, start: () => ({step() {}, end() {}})})});
    await drawer.loadFile(path.join(folder, 'drawer.html'));
    const say = code => drawer.webContents.executeJavaScript(code, true);
    await say('window.pictures = 0; window.back = []; pilot.onLiveEvent(e => { if (["first", "frame"].includes(e.message.kind)) window.pictures += 1; }); pilot.onLiveWindow(e => window.back.push(e)); pilot.liveOpen("s1")');
    await until(() => say('window.pictures'), 'a picture in the drawer');
    await say('pilot.liveWindowOpen("s1", "Northwind · Engineer")');
    const own = (await until(() => made[0], 'the own window')).webContents, inOwn = code => own.executeJavaScript(code, true);
    await until(() => !own.isLoading() && inOwn('document.querySelector(".live-img")?.naturalWidth > 0'), 'a picture in the own window');
    answer.title = made[0].getTitle();
    // A press on the form's first box, then a word, as the person would, through the window's own listeners.
    await inOwn(`(() => { const img = document.querySelector('.live-img'), box = img.getBoundingClientRect(), at = {bubbles: true, clientX: box.left + box.width * 0.1, clientY: box.top + 20 * box.width / img.naturalWidth};
      for (const type of ['mousedown', 'mouseup']) img.dispatchEvent(new MouseEvent(type, at)); })()`);
    const focused = async () => (await say('pilot.reviewRead("s1")')).rows?.[0]?.value;
    await until(async () => { await inOwn(`document.querySelector('.live-screen').dispatchEvent(new KeyboardEvent('keydown', {key: 'x', bubbles: true, cancelable: true}))`); return /x/.test(await focused() || ''); }, 'the typed letter in the form');
    const before = await say('window.pictures');
    await inOwn('document.querySelector(".live-screen").dispatchEvent(new KeyboardEvent("keydown", {key: "y", bubbles: true, cancelable: true}))');
    await until(async () => /y/.test(await focused() || ''), 'the second letter');
    answer.picturesInDrawerMeanwhile = await say('window.pictures') - before;
    await inOwn('const back = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Back to the panel"); setTimeout(() => back.click(), 0); !!back');   // pressed after this call has its answer: the press closes the window
    answer.back = await until(async () => { const got = await say('window.back'); return got.length && got; }, 'the drawer to hear the window closed');
    await say('window.pictures = 0; pilot.liveOpen("s1")');
    await until(() => say('window.pictures'), 'a picture in the drawer again');
    answer.closed = made[0].isDestroyed();
    answer.rows = (await say('pilot.reviewRead("s1")')).rows.map(row => [row.label, row.value.replace(/[xy]+$/, '+typed')]);
    answer.page = await held.webContents.executeJavaScript('[document.title, document.getElementById("city").value]');
  } catch (error) { answer.error = String(error?.stack || error); }
  fs.writeFileSync(out, JSON.stringify(answer));
  process.kill(process.pid, 'SIGKILL');   // Why (21 Dec 2026): this app is also the browser it reads, and app.exit() never ends while it holds a debugging connection to itself; the answer is already on disk
});
