// The page browser itself: a second process of the app that holds ONE job's page off-screen, with our extension. Started by index.js through start.js; it loads nothing else of the app.
// Why not the downloaded Chrome (23 Dec 2026, check tests 2, 7 and 9): hidden or with a control port Chrome is refused by robot checks, also when the person clicks; this engine draws off-screen without either.
// What this process can reach: its own folder, the page and its frames, and the app's local address with the token index.js gave it (kept by the extension, which a page cannot read).
//   Never the app's folder, settings, Keychain or sign-ins: main.js is not loaded, its environment is cleaned (index.js cleanEnv), its profile is new, and the page runs sandboxed without Node.
//   Why site isolation is off: the engine passes a touch only to the page's own renderer, so a frame of another site (every robot check is one) never got it. The price: a page and the frames in it share one
//   renderer, so a broken-into frame could read that one page. Hence one page per process, and nothing else in it.
// Invariants: the user agent and every automation signal are the engine's own, never changed; no debugging port; the only presses are the extension's, and none while another site's frame is there (input.js).
//   LOCAL_ONLY: 1/4 opens addresses of this computer only. Opening a real site is the owner's decision (spec 4/4).
import {app, BrowserWindow, session} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {folderOf} from './flag.js';
import {holdsOtherSite, inputOf} from './input.js';
import {localOnly} from './local-only.js';

const SIZE = {width: 1440, height: 900};   // a laptop's, as lib/background-browser.js HIDDEN_WINDOW: at a phone's width a real site put its city picker over the form and the fill stopped (23 Dec 2026)
const folder = folderOf();
const tell = message => { if (process.connected) process.send(message); };
const note = (text, facts) => tell({note: text, facts});
if (!process.send || !path.isAbsolute(folder)) { app.exit(2); throw new Error('The page browser is started by the app only, with its own folder.'); }   // thrown too: app.exit lets the lines below run, and they delete a folder
process.on('disconnect', () => app.exit(0));   // the app let go or is gone: this browser never outlives it

fs.rmSync(path.join(folder, 'profile'), {recursive: true, force: true});   // new at each start: a browser that was cut off leaves its page's data and a registered worker behind
fs.mkdirSync(path.join(folder, 'profile'), {recursive: true, mode: 0o700});
app.setPath('userData', path.join(folder, 'profile'));
app.dock?.hide();
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.commandLine.appendSwitch('disable-features', 'IsolateOrigins,site-per-process');
app.on('window-all-closed', () => {});

let page = null, worker = null, settings = null, workerReady = null;
const ready = new Promise(resolve => { workerReady = resolve; }), refused = [];
const refuse = (what, why) => { refused.push({what, why}); if (refused.length > 20) refused.shift(); note('the page browser refused something', {what, why}); };

/** How far the opening came, for the app's log: a start that hangs says where. */
const step = name => note('the page browser opens', {step: name, ms: Math.round(process.uptime() * 1000)});
const framesOf = contents => contents.mainFrame.framesInSubtree;
async function input({method, params}) {
  const contents = page.webContents, made = inputOf(method, params);
  if (!made) { refuse('input', 'not a press or a key'); throw new Error('Only presses, keys and text are offered.'); }
  if (holdsOtherSite(framesOf(contents))) { refuse('input', 'another site\'s frame is on the page'); throw new Error('No press by code while another site\'s frame is on the page.'); }
  if (made.selectAll) contents.selectAll();
  else if (made.insert !== undefined) await contents.insertText(made.insert);
  else for (const event of made.events) contents.sendInputEvent(event);
  return {};
}
const ANSWERS = {
  settings: () => settings,
  ready: () => { workerReady(); return true; },
  frames: () => framesOf(page.webContents).map((frame, at) => ({frameId: at ? frame.frameTreeNodeId : 0, parentFrameId: at ? (frame.parent === page.webContents.mainFrame ? 0 : frame.parent?.frameTreeNodeId ?? 0) : -1, url: frame.url, errorOccurred: false})),
  picture: async () => `data:image/jpeg;base64,${(await page.webContents.capturePage()).toJPEG(60).toString('base64')}`,
  input,
  failed: facts => { note('a listener of the extension failed', facts); },
};

function watchWorker(own) {
  own.serviceWorkers.on('running-status-changed', ({versionId, runningStatus}) => {
    if (runningStatus !== 'starting') return;
    const started = own.serviceWorkers.getWorkerFromVersionID(versionId);
    if (!started?.scope.startsWith('chrome-extension://')) return;   // a site's own worker never gets the channel
    worker = started;
    started.ipc.handle('page-ask', (_event, what, value) => { if (!Object.hasOwn(ANSWERS, what)) throw new Error('Unknown question.'); return ANSWERS[what](value); });
  });
}
function watchPage(contents, scope, own) {
  const signal = async (name, detail) => {
    try { (worker?.isDestroyed?.() === false ? worker : await own.serviceWorkers.startWorkerForScope(scope)).send('page-signal', name, {tabId: contents.id, ...detail}); }
    catch (error) { note('a signal did not reach the extension', {name, error: error.message}); }
  };
  const go = (name, url, more) => signal(`webNavigation.${name}`, {url, frameId: 0, parentFrameId: -1, timeStamp: Date.now(), transitionType: 'link', transitionQualifiers: [], ...more});
  const changed = (info, url) => signal('tabs.onUpdated', {info, url});
  contents.on('did-start-navigation', ({url, isMainFrame, isSameDocument}) => { if (isMainFrame && !isSameDocument) go('onBeforeNavigate', url); });
  contents.on('did-navigate', (_event, url) => { go('onCommitted', url); changed({status: 'loading', url}, url); });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => { if (isMainFrame) changed({url}, url); });
  contents.on('dom-ready', () => go('onDOMContentLoaded', contents.getURL()));
  contents.on('did-finish-load', () => { go('onCompleted', contents.getURL()); changed({status: 'complete'}, contents.getURL()); });
  contents.on('did-fail-load', (_event, code, error, url, isMainFrame) => { if (isMainFrame) go('onErrorOccurred', url, {error}); });
  contents.setWindowOpenHandler(() => { refuse('window', 'a second page'); return {action: 'deny'}; });
}

async function open({url, extension, settings: given}) {
  if (page) throw new Error('This page browser already holds a page.');
  if (!localOnly(url)) { refuse('address', 'not on this computer'); throw new Error('The page browser opens practice pages on this computer only.'); }
  settings = given;
  const own = session.fromPath(path.join(folder, 'profile', 'page'));
  step('asked to open');
  own.setPermissionRequestHandler((_contents, name, answer) => { refuse('permission', name); answer(false); });
  own.setPermissionCheckHandler(() => false);
  own.on('will-download', event => { refuse('download', 'a file'); event.preventDefault(); });
  own.webRequest.onBeforeRequest((details, answer) => { const cancel = !localOnly(details.url); if (cancel) refuse('address', 'not on this computer'); answer({cancel}); });
  own.registerPreloadScript({type: 'service-worker', filePath: fileURLToPath(new URL('./worker-preload.cjs', import.meta.url))});
  watchWorker(own);
  // Loading ends before the worker is registered, and a start asked for too early fails: the engine says when it is (the profile is new, so it always registers).
  const registered = new Promise(resolve => own.serviceWorkers.on('registration-completed', (_event, {scope: at}) => { if (at.startsWith('chrome-extension://')) resolve(); }));
  step('channel set');
  const added = await own.extensions.loadExtension(extension), scope = `chrome-extension://${added.id}/`;
  step('extension loaded');
  await registered;
  step('worker registered');
  if (!worker) await own.serviceWorkers.startWorkerForScope(scope);
  await ready;
  step('worker ready');
  page = new BrowserWindow({show: false, ...SIZE, webPreferences: {offscreen: true, session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, backgroundThrottling: false}});
  watchPage(page.webContents, scope, own);
  step('page made');
  await page.loadURL(url);
  return state();
}
const state = () => ({url: page?.webContents.getURL() || '', userAgent: page?.webContents.getUserAgent() || '', pid: process.pid, page: page?.webContents.getOSProcessId() || 0, frames: page ? framesOf(page.webContents).map(frame => frame.osProcessId) : [],
  profile: app.getPath('userData'), environment: Object.keys(process.env), debuggingPort: app.commandLine.hasSwitch('remote-debugging-port') || app.commandLine.hasSwitch('remote-debugging-pipe'), refused: [...refused]});

const DO = {open, state};
process.on('message', async ({id, what, value} = {}) => {
  try { if (!Object.hasOwn(DO, what)) throw new Error('Unknown request.'); tell({id, value: await DO[what](value)}); } catch (error) { tell({id, error: error.message}); }
});
app.whenReady().then(() => { step('engine ready'); tell({id: 'started'}); });
