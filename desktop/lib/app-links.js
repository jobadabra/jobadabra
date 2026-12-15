// Desktop links from emails select fixed pages, or one item by an opaque id; pending links wait for the renderer's target listener.
import {standInHost} from './e2e-host.js';

const VIEWS = new Set(['jobs', 'sessions', 'interviews', 'activity']);   // activity: Recent activity, the daily mail's "Full report" of the week (jobadabra-web shared/daily-mail.js)
const ITEM = /^\/([0-9a-f]{16}(?:[0-9a-f]{16})?)$/;
const placeOf = value => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'jobadabra:' || !VIEWS.has(url.hostname) || url.search || url.hash || url.username || url.password || url.port) return null;
    if (['', '/'].includes(url.pathname)) return url.hostname === 'activity' ? {activity: true} : {view: url.hostname};
    const item = url.hostname === 'jobs' && ITEM.exec(url.pathname)?.[1];   // one job or e-mail of the daily message (lib/daily-parts.js); the window only shows it
    return item ? {view: 'jobs', item} : null;
  } catch { return null; }
};

/** Install cold-launch and running-app link delivery. Invariant: links only select Jobs, Applying, Interviews or Recent activity, or show one job or e-mail by its opaque id; they never start work or submit forms. */
export function installAppLinks({app, ipcMain, getWindow, createWindow, toWindow, argv = process.argv}) {
  standInHost({app});   // Protocol setup precedes handlers(): close this host door before whenReady in test runs.
  let pending = argv.map(placeOf).find(Boolean), started = false;
  const ready = new WeakSet();
  const deliver = () => {
    if (!started || !pending) return;
    if (!getWindow() || getWindow().isDestroyed()) createWindow();
    const window = getWindow();
    if (window.isMinimized()) window.restore();
    window.show(); window.focus();
    if (!ready.has(window.webContents)) return;
    toWindow('openTarget', pending);
    pending = null;
  };
  const accept = url => { const place = placeOf(url); if (place) { pending = place; deliver(); } };
  app.on('open-url', (event, url) => { event.preventDefault(); accept(url); });
  app.on('second-instance', (_event, args) => { for (const arg of args) accept(arg); });
  ipcMain.on('appLinksReady', event => {
    if (event.sender !== getWindow()?.webContents) return;
    ready.add(event.sender); started = true; deliver();
  });
  app.whenReady().then(() => {
    // Development and test runs must never take the installed app's protocol registration.
    if (app.isPackaged) app.setAsDefaultProtocolClient('jobadabra');
  });
}
