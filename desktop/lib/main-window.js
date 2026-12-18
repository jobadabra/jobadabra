// The app's windows (moved out of main.js, 8 Oct 2026): the main window (its size, theme background, the page it loads, what it does when closed or when its page
// fails), the Notion window with its own session, and the light, dark or system theme. The window itself stays owned by main.js: it is read through
// a getter and set through a setter. Guards: the window, theme and smoke tests in desktop/test.
import * as devMarker from './dev-marker.js';
import {reloadGone} from './renderer-gone.js';
import * as terminals from './terminals.js';
import fs from 'node:fs';
import path from 'node:path';
import {log as appLog} from './log.js';
import {watchWindow} from './window-log.js';
import {captureQuery} from './e2e-hidden.js';
import {guardUnsaved} from './unsaved-guard.js';
import {whenBooted} from './smoke-boot.js';
import {createWindowSeen} from './window-seen.js';
import {openOutside} from './open-outside.js';

// The narrowest window: about half of a 14-inch MacBook's screen (1352–1512 px), so Jobadabra and Chrome fit side by side (owner, 9 Oct 2026).
export const MIN_WIDTH = 640;
export function createMainWindow(ctx) {
  const {BrowserWindow, DEMO, HIDDEN, app, dialog, here, nativeTheme, shell, getWindow, setWindow, getZoom = () => null, getStorage = () => null} = ctx;
  const win = {get window() { return getWindow(); }, set window(value) { setWindow(value); }};   // main.js owns the window: read and set through it
  // Notion inside the app: its own window (Notion refuses to be shown in an iframe). The session is kept
  // (partition persist:notion), so the user signs in to Notion once; links to other sites open in the browser.
  let notionWindow = null;
  function openNotion(url) {
    if (!/^https:\/\/(www\.)?notion\.(so|site)\//.test(url)) return openOutside(shell, url);
    if (!notionWindow || notionWindow.isDestroyed()) {
      notionWindow = new BrowserWindow({width: 1280, height: 860, title: 'Notion · Jobadabra', show: !HIDDEN,   // about Notion
        webPreferences: {partition: 'persist:notion', contextIsolation: true, sandbox: true}});
      const outside = target => !/^https:\/\/([a-z0-9-]+\.)*notion\.(so|site|com)\//.test(target);
      notionWindow.webContents.setWindowOpenHandler(({url: target}) => {
        if (outside(target)) { openOutside(shell, target); return {action: 'deny'}; }
        notionWindow.loadURL(target);
        return {action: 'deny'};
      });
    }
    notionWindow.loadURL(url);
    notionWindow.show();
    notionWindow.focus();
  }

  // Theme (Settings → Appearance): 'system', 'light' or 'dark'. Electron's theme source makes the window's
  // prefers-color-scheme follow it, so tokens.css switches; the window's own background matches (no flash).
  // JOBADABRA_THEME=light|dark forces one (screenshots of the dark screens in demo mode).
  function applyTheme(value) {
    // A new install (no saved choice) starts dark (owner, 17 Oct 2026); a saved choice, 'system' included, is kept.
    const theme = value == null || value === '' ? 'dark' : ['light', 'dark'].includes(value) ? value : 'system';
    nativeTheme.themeSource = theme;
    if (win.window && !win.window.isDestroyed()) win.window.setBackgroundColor(windowBackground());
    return theme;
  }
  function windowBackground() { return nativeTheme.shouldUseDarkColors ? '#0b1016' : '#eef3f7'; }

  function createWindow() {
    const windowTitle = devMarker.title(!app.isPackaged && !DEMO, app.isPackaged ? '' : devMarker.branch(here));
    win.window = new BrowserWindow({
      width: Number(process.env.JOBADABRA_SHOT_WIDTH) || 1280, height: 820, minWidth: Math.min(MIN_WIDTH, Number(process.env.JOBADABRA_SHOT_WIDTH) || MIN_WIDTH), minHeight: 640, title: windowTitle, show: !process.env.JOBADABRA_SMOKE && !HIDDEN,
      backgroundColor: windowBackground(),
      webPreferences: {preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !HIDDEN},   // hidden e2e window: still animates, so Playwright's clicks don't wait
    });
    watchWindow(win.window.webContents, {log: appLog});
    const shown = win.window;
    guardUnsaved(shown.webContents, {window: shown, ask: async options => (await dialog?.showMessageBox(shown, {...options, popup: 'unsaved-close'}))?.response ?? 1, hidden: Boolean(HIDDEN || process.env.JOBADABRA_SMOKE), log: appLog, app});   // unsaved edits: ask before close/reload   // load time, load failures, crashes, freezes, page errors, a blank window
    win.window.on('page-title-updated', event => { event.preventDefault(); win.window.setTitle(windowTitle); });
    // Demo mode can open another page of the app instead, e.g. the component gallery (npm run gallery).
    const page = DEMO && /^[a-z-]+\.html$/.test(process.env.JOBADABRA_PAGE || '') ? process.env.JOBADABRA_PAGE : 'index.html';
    win.window.loadFile(path.join(here, 'renderer', page), {query: captureQuery()});   // a screenshot run: no first-launch tour (lib/e2e-hidden.js)
    // Closed on the Mac, the app keeps running: forget the destroyed window so nothing calls into it.
    win.window.webContents.on('did-finish-load', () => getZoom()?.apply());   // the saved size (lib/zoom-handlers.js), after every load and ⌘R
    const opened = win.window;
    opened.on('closed', () => { appLog('window', 'main: closed'); if (win.window === opened) win.window = null; });
    opened.webContents.on('render-process-gone', (_event, details) => reloadGone(opened, details, appLog));   // a page that died is loaded again (lib/renderer-gone.js)
    // Why (2 Nov 2026, owner): a pop-up says "while you were away" only for what ended while the person was out of the app: stamp leaving and coming back (lib/window-seen.js).
    let seen = null;   // one stamper per window: it keeps the once-a-minute gap
    const stamp = kind => { if (DEMO) return; const storage = getStorage(); if (!storage) return; seen ||= createWindowSeen(storage); seen[kind](); };
    for (const name of ['blur', 'hide', 'minimize', 'close']) opened.on(name, () => stamp('left'));
    for (const name of ['focus', 'show', 'restore']) opened.on(name, () => stamp('back'));
    // Smoke test of the in-app terminal (JOBADABRA_PTY_SMOKE=<file>): a real pseudo-terminal runs a shell command;
    // its output (or the error) goes to the file. The Windows build checks it in the installed app.
    if (process.env.JOBADABRA_PTY_SMOKE) {
      const out = process.env.JOBADABRA_PTY_SMOKE;
      const [file, args] = process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'echo pty-ok']] : ['/bin/sh', ['-c', 'echo pty-ok']];
      terminals.start({id: 'smoke', url: 'https://smoke', file, args, cwd: app.getPath('home'), env: process.env})
        .then(() => setTimeout(() => fs.writeFileSync(out, terminals.output('smoke') || 'no output'), 3000))
        .catch(error => fs.writeFileSync(out, `error: ${error.message}`));
    }
    // Smoke test (JOBADABRA_SMOKE=<png path>): render hidden, save a screenshot, quit.
    if (process.env.JOBADABRA_SMOKE) {
      win.window.webContents.once('did-finish-load', async () => {
        // Why (7 Nov 2026, #3409 app (Linux) red on code it did not touch): the script used to start 1.5 s after the load, a clock standing in for "the app has started"; it starts when renderer/app.js
        // says it has (smoke-boot.js). A picture still gets its short settle (the paint after the last init), a state read does not.
        try { await whenBooted(win.window.webContents); } catch (error) {
          fs.writeFileSync(`${process.env.JOBADABRA_SMOKE}.json`, JSON.stringify({error: error.message}));
          app.quit(); return;
        }
        if (!process.env.JOBADABRA_SMOKE_NO_PICTURE) await new Promise(resolve => setTimeout(resolve, 1500));
        // JOBADABRA_SMOKE_JS: clicks to run first, e.g. to screenshot a later wizard step.
        if (process.env.JOBADABRA_SMOKE_JS) {
          await win.window.webContents.executeJavaScript(process.env.JOBADABRA_SMOKE_JS);
          await new Promise(resolve => setTimeout(resolve, 400));
        }
        // JOBADABRA_SMOKE_RELOAD_JS: reload the window (⌘R), then run these steps (a bug that shows only after a reload).
        if (process.env.JOBADABRA_SMOKE_RELOAD_JS) {
          await new Promise(resolve => { win.window.webContents.once('did-finish-load', resolve); win.window.webContents.reload(); });
          try { await whenBooted(win.window.webContents); } catch (error) {   // the reloaded app, started again (a state, not 1.5 s); a hang is reported like the first start's (Gitar on #3419)
            fs.writeFileSync(`${process.env.JOBADABRA_SMOKE}.json`, JSON.stringify({error: `after the reload: ${error.message}`}));
            app.quit(); return;
          }
          await win.window.webContents.executeJavaScript(process.env.JOBADABRA_SMOKE_RELOAD_JS);
          await new Promise(resolve => setTimeout(resolve, 400));
        }
        // JOBADABRA_SMOKE_EVAL: an expression evaluated in the window (window.__jp has its state); the result goes as
        // JSON to <JOBADABRA_SMOKE>.json. Reading state is faster and exacter than looking at a picture.
        if (process.env.JOBADABRA_SMOKE_EVAL) {
          const value = await win.window.webContents.executeJavaScript(`(async () => JSON.stringify(await (${process.env.JOBADABRA_SMOKE_EVAL}), null, 2))()`)
            .catch(error => JSON.stringify({error: String(error.message || error)}));
          fs.writeFileSync(`${process.env.JOBADABRA_SMOKE}.json`, value ?? 'null');
        }
        if (process.env.JOBADABRA_SMOKE_NO_PICTURE) { app.quit(); return; }
        // JOBADABRA_SMOKE_SELECTOR: only that element (and a small margin), e.g. for the website's close-ups.
        const selector = process.env.JOBADABRA_SMOKE_SELECTOR;
        const rect = selector ? await win.window.webContents.executeJavaScript(`(() => {
          const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null;
          node.scrollIntoView({block: 'nearest'}); const r = node.getBoundingClientRect(), m = ${Number(process.env.JOBADABRA_SMOKE_MARGIN ?? 12)};
          if (!r.width || !r.height) return null;
          return {x: Math.max(0, Math.floor(r.left - m)), y: Math.max(0, Math.floor(r.top - m)),
            width: Math.min(innerWidth, Math.ceil(r.width + 2 * m)), height: Math.min(innerHeight - Math.max(0, r.top - m), Math.ceil(r.height + 2 * m))};
        })()`) : null;
        // JOBADABRA_SMOKE_FULL=1: the whole scrolled page, not just the viewport (the window grows to the tallest scroller's content, up to 20000 px).
        if (process.env.JOBADABRA_SMOKE_FULL && !selector) {
          const [, extra] = await win.window.webContents.executeJavaScript(`(() => { let extra = 0;
            for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 2 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)) extra = Math.max(extra, el.scrollHeight - el.clientHeight);
            extra = Math.max(extra, document.documentElement.scrollHeight - innerHeight); return [innerWidth, extra]; })()`);
          const zoom = win.window.webContents.getZoomFactor();
          const [w, h] = win.window.getContentSize();
          win.window.setContentSize(w, Math.min(20000, Math.ceil(h + extra * zoom)));
          await new Promise(r => setTimeout(r, 800));
        }
        if (selector && !rect) { console.error(`smoke: no element matches ${selector}`); app.quit(); return; }
        // capturePage takes DIPs, the page measured CSS pixels: they differ by the app's saved zoom (0.8 in a 1280 px window, so a crop landed to the left and short).
        if (rect) { const zoom = win.window.webContents.getZoomFactor(); for (const key of Object.keys(rect)) rect[key] = Math.round(rect[key] * zoom); }
        fs.writeFileSync(process.env.JOBADABRA_SMOKE, (await (rect ? win.window.webContents.capturePage(rect) : win.window.webContents.capturePage())).toPNG());
        app.quit();
      });
    }
    // Links open in the user's browser, never inside the app.
    win.window.webContents.setWindowOpenHandler(({url}) => { openOutside(shell, url); return {action: 'deny'}; });
  }
  return {notionWindow, openNotion, applyTheme, windowBackground, createWindow};
}
