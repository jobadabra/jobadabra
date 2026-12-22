// The panel's re-check after the person's own edit: one read-only judgment of the page, once they have let go of it (A165, A176, owner 22 Dec 2026, via coordinator 27).
// Why (22 Dec 2026, live on 0.9.89): a field picked by hand in the app's live view changed the panel's counts but never the AI's judgment, so the drawer kept "2 left" and the form never moved on to its Send.
// Why (A176, live on 0.9.93): the re-check ran the whole fill, 2.5 s after the last typed letter: its cover came over the page while the person was typing, and it pressed a menu they had answered.
// A classic content script (no imports): it puts the function on window, and review.js uses it. Guard: desktop/test/journeys-edit-recheck.js.
/* global window, document, setTimeout, clearTimeout */
(() => {
  // What starts a wait (they set something: a pick from a page's own menu emits no input or change) and what only moves a wait already running (they are still in the page).
  const SETS = new Set(['input', 'change']), OPTION = '[role=option], [role=menuitem], [role=menuitemradio]';
  const EVENTS = ['input', 'change', 'click', 'keydown', 'pointerdown', 'wheel', 'scroll', 'focusout'];
  // Still in the middle of something: a menu or suggestion list open holds it (until they have done nothing for `menuIdle`: a site's own navigation can stay expanded for good, and the page was then never judged); the cursor in a box one types into holds it only until they have done nothing for `idle` (their words stay safe: nothing is filled, and nothing is pressed or sent with the cursor there, hand-in-field.js).
  const inBox = () => !!document.activeElement?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [contenteditable=true]');
  const menuOpen = () => !!document.querySelector('[role=combobox][aria-expanded=true], [aria-haspopup][aria-expanded=true]');
  const driven = () => !!document.documentElement?.hasAttribute('data-jobadabra-driving');   // the extension's own debugger input is trusted too (input-gap.js)
  /**
   * @param {{run: () => void, waiting: () => boolean, busy: () => boolean, wait?: number, idle?: number, timers?: object, inBox?: () => boolean, menuOpen?: () => boolean, ours?: () => boolean, now?: () => number}} parts run: judge the page;
   * waiting: the page waits for the person; busy: a fill runs or the person stopped it; ours: the input is the extension's own
   * @returns {((event: Event) => void) & {events: string[]}} the listener for `events`: the person's own (trusted) edit starts the wait, anything else of theirs moves it
   */
  window.__jobadabraRecheckAfterEdit = ({run, waiting, busy, wait = 4000, idle = 15000, menuIdle = 60000, inBox: boxed = inBox, menuOpen: open = menuOpen, ours = driven, now = () => Date.now(), timers = {set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id)}}) => {   // not bare setTimeout/clearTimeout as methods: a window method called on this object throws Illegal invocation (Claude review on #5173)
    let timer = 0, pending = false, owed = false, last = 0;   // owed: judged with the cursor still in a box: judged again once it leaves, so the form can go on
    const later = (ms = wait) => {
      timers.clear(timer);
      timer = timers.set(() => {
        if (!waiting() || busy()) { pending = false; return; }
        const still = boxed() ? idle - (now() - last) : 0;
        if (open() && now() - last < menuIdle) { later(); return; }
        if (still > 0) { later(still); return; }
        pending = false;
        owed = boxed();
        run();
      }, ms);
    };
    const listen = event => {
      if (event?.isTrusted !== true || ours() || !waiting() || busy()) return;
      const left = event.type === 'focusout';
      const sets = SETS.has(event.type) || (event.type === 'click' && !!event.target?.closest?.(OPTION)) || (left && owed);
      if (!sets && !pending) return;
      if (!left) last = now();
      pending = true;
      later();
    };
    return Object.assign(listen, {events: EVENTS});
  };
})();
