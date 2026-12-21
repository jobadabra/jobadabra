// Electron main script for helper-ready.test.js: the app's own start order (lib/helper-ready.js, lib/lifecycle.js) in a throwaway Electron whose main process is blocked as the Keychain question blocks it.
// Its own userData folder, a fake Keychain (--use-mock-keychain), one hidden window with a page made here; no network.
import {BrowserWindow, app, session} from 'electron';
import path from 'node:path';
import {helperReady} from '../../lib/helper-ready.js';
import {startWhenReady} from '../../lib/lifecycle.js';

const folder = process.env.HELPER_PROBE_DIR, blockMs = Number(process.env.HELPER_PROBE_BLOCK_MS);
if (!folder || !blockMs) throw new Error('HELPER_PROBE_DIR and HELPER_PROBE_BLOCK_MS are required');
app.setPath('userData', path.join(folder, 'user-data'));
app.dock?.hide();
const ready = process.env.HELPER_PROBE_CONTACT === '1' ? helperReady({app, session}) : app.whenReady();
let answeredAt = 0;
ready.then(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, blockMs); answeredAt = Date.now(); });
startWhenReady({app, ready, firstCopy: true, getWindows: () => [], createWindow: () => {}, start: async () => {
  // Which helper serves the app now: the one that answers, or a newer one. Never the answer alone: a question asked while the helper is replaced can be lost, as the page is.
  const helper = () => app.getAppMetrics().find(each => each.serviceName === 'network.mojom.NetworkService'), newer = () => (helper()?.creationTime || 0) > answeredAt;
  let answered = false;
  session.defaultSession.clearHostResolverCache().then(() => { answered = true; });
  while (!answered && !newer()) await new Promise(resolve => setImmediate(resolve));
  const startedAgain = newer(), window = new BrowserWindow({show: false});
  if (!startedAgain) await window.loadURL('data:text/html,<title>helper probe</title>');   // after a restart the load itself may never end: that is the bug
  console.log(`PROBE ${JSON.stringify({found: !!helper(), startedAgain, loaded: window.webContents.getTitle()})}`);
  app.exit(0);
}});
