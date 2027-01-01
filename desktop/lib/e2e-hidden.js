// E2E only (JOBADABRA_E2E_HIDDEN=1, set by e2e/lib/app.mjs): the app runs with hidden windows and never takes focus, so a test run
// does not pull the app, a PDF or a browser tab in front of the terminal or browser the person is typing in. Playwright still clicks,
// types and screenshots a hidden window. On by default only on a Mac outside CI (CI is unchanged); E2E_HIDDEN=0 to watch a run.
// A screenshot run (JOBADABRA_SMOKE=<png>, npm run shot, ui-shots, drawer-shots, screenshots) is hidden the same way (17 Oct 2026: several
// at once left "Electron" icons in the Dock and took focus); capturePage works on a window that was never shown.
export const hiddenRun = (env = process.env) => (!!env.JOBADABRA_E2E && env.JOBADABRA_E2E_HIDDEN === '1') || !!env.JOBADABRA_SMOKE;
// A screenshot run loads its page marked `?capture=1` (owner, 17 Oct 2026: the first-launch tour covered the sidebar in PR shots): the renderer leaves out
// one-time overlays (renderer/menu-tour.js captureRun). Never for a user or an e2e run, which must see what a user sees.
export const captureQuery = (env = process.env) => (env.JOBADABRA_SMOKE ? {capture: '1'} : undefined);

/**
 * On a hidden test run on a Mac, takes the app out of the Dock. Returns true when it did. start.js calls it before it loads the app.
 * Why (owner, 1 Jan 2027: test runs' Electron icons appear in the Dock and vanish all the time): hideWindows runs after main.js has loaded all
 * its imports, seconds on a busy Mac, and the icon stays that long. Measured: 3 s of loading showed it 3 s; asked first, 0.03 s (macOS shows it
 * before any of our code; only a changed Electron would remove that, so it stays).
 */
export function hideDock({app, env = process.env, platform = process.platform}) {
  if (!hiddenRun(env) || platform !== 'darwin') return false;
  app.setActivationPolicy('accessory');   // no Dock icon or menu bar, never the active app
  return true;
}

/**
 * On a hidden test run, stops the app taking the screen: windows never show, focus or rise,
 * and on a Mac the app has no Dock icon and is never the active app.
 * Takes the Electron `app` and `BrowserWindow` (plus `env`/`platform` for tests); returns true when it hid
 * them, false when this is not a hidden run (nothing is touched). It throws nothing of its own.
 * Invariant: only windows are handled here; the browser, Finder, clipboard and login-item stand-ins live in lib/e2e-host.js.
 */
export function hideWindows({app, BrowserWindow, env = process.env, platform = process.platform}) {
  if (!hiddenRun(env)) return false;
  for (const name of ['show', 'focus', 'moveTop']) BrowserWindow.prototype[name] = function () {};
  app.focus = () => {};
  hideDock({app, env, platform});
  // Files and links the app would hand to Preview, Finder or the browser are kept by lib/e2e-host.js (every test run, hidden or not; #2363).
  return true;
}
