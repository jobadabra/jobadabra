// The panel's re-check after the person's own edit: one read-only judgment of the page, once they have let go of it (A165, A176, owner 22 Dec 2026, via coordinator 27).
// Why (22 Dec 2026, live on 0.9.89): a field picked by hand in the app's live view changed the panel's counts but never the AI's judgment, so the drawer kept "2 left" and the form never moved on to its Send.
// Why (A176, live on 0.9.93): the re-check ran the whole fill, 2.5 s after the last typed letter: its cover came over the page while the person was typing, and it pressed a menu they had answered.
// A classic content script (no imports): it puts the function on window, and review.js uses it. Guard: desktop/test/journeys-edit-recheck.js.
/* global window, document, setTimeout, clearTimeout */
(() => {
  // What starts a wait (they set something: a pick from a page's own menu emits no input or change) and what only moves a wait already running (they are still in the page).
  const SETS = new Set(['input', 'change']), OPTION = '[role=option], [role=menuitem], [role=menuitemradio]';
  const EVENTS = ['input', 'change', 'click', 'keydown', 'pointerdown', 'wheel', 'scroll'];
  // Still in the middle of something: the cursor in a box one types into, or a menu or suggestion list open.
  const holding = () => !!document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [contenteditable=true]')
    || !!document.querySelector('[role=combobox][aria-expanded=true], [aria-haspopup][aria-expanded=true]');
  const driven = () => !!document.documentElement?.hasAttribute('data-jobadabra-driving');   // the extension's own debugger input is trusted too (input-gap.js)
  /**
   * @param {{run: () => void, waiting: () => boolean, busy: () => boolean, wait?: number, timers?: object, inUse?: () => boolean, ours?: () => boolean}} parts run: judge the page; waiting: the page waits for the person;
   * busy: a fill runs or the person stopped it; inUse: the person is in a box or a menu; ours: the input is the extension's own
   * @returns {((event: Event) => void) & {events: string[]}} the listener for `events`: the person's own (trusted) edit starts the wait, anything else of theirs moves it
   */
  window.__jobadabraRecheckAfterEdit = ({run, waiting, busy, wait = 4000, inUse = holding, ours = driven, timers = {set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id)}}) => {   // not bare setTimeout/clearTimeout as methods: a window method called on this object throws Illegal invocation (Claude review on #5173)
    let timer = 0, pending = false;
    const later = () => {
      timers.clear(timer);
      timer = timers.set(() => {
        if (!waiting() || busy()) { pending = false; return; }
        if (inUse()) { later(); return; }
        pending = false;
        run();
      }, wait);
    };
    const listen = event => {
      if (event?.isTrusted !== true || ours() || !waiting() || busy()) return;
      const sets = SETS.has(event.type) || (event.type === 'click' && !!event.target?.closest?.(OPTION));
      if (!sets && !pending) return;
      pending = true;
      later();
    };
    return Object.assign(listen, {events: EVENTS});
  };
})();
