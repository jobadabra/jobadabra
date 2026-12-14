/* global document */
// Job: wait on state
// Closes the app's own warning notices before a press, as a person would with their ×, and copes with the window going away meanwhile.
const CLOSERS = '#toasts .toast-notice:is(.tone-warn, .tone-bad) .toast-close';
// Playwright's words when the window was closed (a step quits the app) or loaded again while the press on × was under way. A crashed window is not here: that is a red.
const WINDOW_GONE = /Target page, context or browser has been closed|Execution context was destroyed/;

/**
 * Registers the closer on the app's window: a warning the app raised by itself lies over the page's top buttons for 15 s, so before a press every one is closed
 * (all at once and without waiting: there may be two, or one behind an open pop-up).
 * Why (15 Dec 2026, run 49389617274, settings): Playwright starts this handler and never awaits it, so its error belongs to no step and fails the whole suite. The Profile step
 *   quit the app while a notice was being closed, and the run went red with no failed step. With the window gone there is no notice left to close; any other error still fails the run.
 */
export function closeNoticesBeforeAPress(page, log = console.log) {
  return page.addLocatorHandler(page.locator(CLOSERS).first(), async () => {
    try {
      await page.evaluate(closers => { for (const close of document.querySelectorAll(closers)) close.click(); }, CLOSERS);
    } catch (error) {
      if (!WINDOW_GONE.test(error.message)) throw error;
      log(`  (the window went away while a notice was being closed: ${error.message.split('\n')[0]})`);
    }
  }, {noWaitAfter: true});
}
