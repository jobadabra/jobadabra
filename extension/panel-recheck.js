// The panel's re-check after the person's own edit: the same look Check again does, once, a moment after they stop (A165, owner 22 Dec 2026, via coordinator 27).
// Why (22 Dec 2026, live on 0.9.89): a field picked by hand in the app's live view changed the panel's counts but never the AI's judgment, so the drawer kept "2 left" and the form never moved on to its Send.
// A classic content script (no imports): it puts the function on window, and review.js uses it. Guard: desktop/test/journeys-edit-recheck.js.
/* global window, setTimeout, clearTimeout */
(() => {
  /**
   * @param {{run: () => void, waiting: () => boolean, busy: () => boolean, wait?: number, timers?: object}} parts run: Check again; waiting: the page waits for the person; busy: a fill runs or the person stopped it
   * @returns {(event: Event) => void} for an input or change listener: only the person's own event (trusted) on a waiting page, never during a fill, starts the wait; each edit moves it
   */
  window.__jobadabraRecheckAfterEdit = ({run, waiting, busy, wait = 2500, timers = {set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id)}}) => {   // not bare setTimeout/clearTimeout as methods: a window method called on this object throws Illegal invocation (Claude review on #5173)
    let timer = 0;
    return event => {
      if (event?.isTrusted !== true || !waiting() || busy()) return;
      timers.clear(timer);
      timer = timers.set(() => { if (waiting() && !busy()) run(); }, wait);
    };
  };
})();
