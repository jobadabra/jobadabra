// The window's page died for real (crashed, killed, out of memory): it is loaded again, and the app never goes with it. A "clean-exit" is the page closing with its window
// (a quit, a close): nothing to do. Why (17 Dec 2026, coordinator 27 after the owner's app quit mid-batch): a dead page must never end the app or leave a blank window.
// A page that dies again as it loads would reload forever (review of #4827): at most MAX_RELOADS in RELOAD_SPAN_MS, then it is left as it is and said once.
export const MAX_RELOADS = 2, RELOAD_SPAN_MS = 60_000;
const reloads = new WeakMap();   // window -> {at: [times of its reloads], gaveUp}
/** -> true when the page was loaded again. window: the BrowserWindow; details: render-process-gone's {reason, exitCode}; log(area, text, data); now(): ms. */
export function reloadGone(window, details, log = () => {}, now = Date.now) {
  if (!details || details.reason === 'clean-exit' || !window || window.isDestroyed()) return false;
  const seen = reloads.get(window) || {at: [], gaveUp: false}, at = now();
  seen.at = seen.at.filter(time => at - time < RELOAD_SPAN_MS);
  reloads.set(window, seen);
  if (seen.at.length >= MAX_RELOADS) {
    if (!seen.gaveUp) log('window', 'main: the page keeps dying as it loads, not loading it again', {reason: details.reason, exitCode: details.exitCode, reloads: seen.at.length});
    seen.gaveUp = true;
    return false;
  }
  seen.at.push(at); seen.gaveUp = false;
  log('window', 'main: the page died, loading it again', {reason: details.reason, exitCode: details.exitCode});
  window.webContents.reload();
  return true;
}
