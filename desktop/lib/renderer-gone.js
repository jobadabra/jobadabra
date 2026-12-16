// The window's page died for real (crashed, killed, out of memory): it is loaded again, and the app never goes with it. A "clean-exit" is the page closing with its window
// (a quit, a close): nothing to do. Why (17 Dec 2026, coordinator 27 after the owner's app quit mid-batch): a dead page must never end the app or leave a blank window.
/** -> true when the page was loaded again. window: the BrowserWindow; details: render-process-gone's {reason, exitCode}; log(area, text, data). */
export function reloadGone(window, details, log = () => {}) {
  if (!details || details.reason === 'clean-exit' || !window || window.isDestroyed()) return false;
  log('window', 'main: the page died, loading it again', {reason: details.reason, exitCode: details.exitCode});
  window.webContents.reload();
  return true;
}
