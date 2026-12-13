// Whether the computer itself is going away (shutdown, restart, log-out): then a quit asks nothing, because a question nobody sees would hold the shutdown (owner's quit pop-up, 13 Dec 2026).
// Guard: test/guards/safety/quit-popup.test.js.
export const FORGET_MS = 60 * 1000;   // another app can stop the shutdown: a quit a minute later is the person's own again

/** -> leaving(): true from the system's word until FORGET_MS later. macOS and Linux say it through powerMonitor (usable once the app is ready), Windows through each window. */
export function watchLeaving({app, powerMonitor, now = Date.now}) {
  let at = -Infinity;
  const mark = () => { at = now(); };
  if (powerMonitor) app.whenReady().then(() => powerMonitor.on('shutdown', mark));
  app.on('browser-window-created', (_, window) => { for (const name of ['query-session-end', 'session-end']) window.on(name, mark); });
  return () => now() - at < FORGET_MS;
}
