// The live page in its own window of the app (renderer/live-window.html): the same view of the same hidden page as the drawer's, over the same calls (lib/live-view-handlers.js), so nothing is
// loaded, moved or filled again. Why (owner, 21 Dec 2026: "opening in a new/separate window. But preserving the state"): "Show in a window" opened a second browser and typed
// the answers back, which lost a one-page app's later step.
// Invariants: one window at a time; it loads only our own file and opens nothing; closing it, the main window going, or Back to the panel gives the page back (`onClosed`).
// Guard: test/unit/main/live-window.test.js.
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The browser profiles earlier versions kept for a form's own window, gone once a day old: their cookies are a sign-in, and no newer version opens them. */
export function sweepOldWindows(storage, now = Date.now) {
  const folder = storage.path('form-windows');
  for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    const at = path.join(folder, name);
    try { if (now() - fs.statSync(at).mtimeMs > DAY_MS) fs.rmSync(at, {recursive: true, force: true}); } catch { /* still open in that window: the next start tries again */ }
  }
}

/** `here`: the app's folder; `hidden()`: an e2e run never shows a window; `onClosed(session, owner)`: the page is the drawer's again; `owner` is the window's own webContents, which asked for the view it was showing. -> {open(session, title), close(session), session(), owns(webContents)}. */
export function createLiveWindow({BrowserWindow, here, hidden = false, getMain = () => null, background = () => undefined, onClosed = () => {}}) {
  let current = null;   // {session, win}
  const alive = () => !!current && !current.win.isDestroyed();
  /** Opens `session`'s page in the window, or brings it forward when it is already there. Another session's window closes first. */
  function open(session, title) {
    if (alive() && current.session === session) { if (!hidden) { if (current.win.isMinimized()) current.win.restore(); current.win.show(); current.win.focus(); } return; }
    if (alive()) current.win.close();
    const win = new BrowserWindow({width: 1100, height: 860, minWidth: 520, minHeight: 420, title, show: !hidden, backgroundColor: background(),
      webPreferences: {preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !hidden}});
    const mine = {session, win}, owner = win.webContents, main = getMain(), withMain = () => { if (!win.isDestroyed()) win.close(); };
    current = mine;
    main?.once('closed', withMain);
    win.on('page-title-updated', event => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.on('closed', () => { if (current === mine) current = null; if (main && !main.isDestroyed()) main.removeListener('closed', withMain); onClosed(session, owner); });
    win.loadFile(path.join(here, 'renderer', 'live-window.html'), {query: {session}});
  }
  const close = session => { if (alive() && (session === undefined || current.session === session)) current.win.close(); };
  return {open, close, session: () => (alive() ? current.session : ''), owns: sender => !!sender && alive() && current.win.webContents === sender};
}
