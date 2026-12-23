// The panel gets out of the way: the open card folds to its pill when it would sit on what the person was sent to or must use: the field "Show on form" points at, a field they tab into,
// or a human check while the page waits for them (A113, 21 Dec 2026, owner's live test: the card covered the employer's fields and the check, and "Show on form" left the field under it).
// review.js calls it once with its card; panel-form.js flash() asks it after scrolling. Guarded by desktop/integration/extension/panel-yields.test.mjs.
/* global window, document, MutationObserver */
(() => {
  /** Whether the app's drawer shows this page now (desktop/lib/panel-away.js says so each second; silence ends it): our panel is out of its picture then. `draw()` runs at each change. */
  const AWAY_MS = 4000;
  window.__jobadabraPanelAway = draw => {
    let away = false, timer = null;
    const set = now => { clearTimeout(timer); if (now) timer = setTimeout(() => set(false), AWAY_MS); if (now !== away) { away = now; draw(); } };
    document.addEventListener('jobadabra-live-shown', () => set(true));
    document.addEventListener('jobadabra-live-over', () => set(false));
    return () => away;
  };
  window.__jobadabraPanelYields = ({card, fold, wake = () => {}, busy = () => false}) => {
    const covers = el => {
      if (!card.isConnected || card.hidden) return false;
      const a = card.getBoundingClientRect(), b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    };
    // Never while the person is writing in the card itself: a box of ours that has the cursor, or holds words not yet sent, keeps the card open.
    const writing = () => [...card.querySelectorAll('textarea, input')].some(box => !['checkbox', 'radio', 'button', 'submit'].includes(box.type) && !box.closest('[hidden]')
      && (box === card.getRootNode().activeElement || box.value !== box.defaultValue));
    const give = el => { const gave = Boolean(el) && covers(el) && !writing(); if (gave) fold(); return gave; };
    window.__jobadabraPanelYield = give;
    // Only a field the person tabbed into, and never while a fill runs: the fill moves the cursor itself, and a fold then left the card shut over its own warnings (CI on #5132).
    let tabbed = false;
    document.addEventListener('keydown', event => { tabbed = event.key === 'Tab'; }, true);
    document.addEventListener('mousedown', () => { tabbed = false; }, true);
    document.addEventListener('focusin', event => { if (tabbed && !busy() && event.target !== card.getRootNode().host) give(event.target); }, true);
    // The page waits for the person ("Your action needed"): a human check is drawn in a frame, so no frame stays under the card.
    // Why (Codex on #5132): a folded card draws nothing, so a new "needs you" is read from the page's own mark, where the form judge writes it. It folds for that mark ONCE,
    // and never after the person pressed something on our panel: a card they open stays open.
    const page = document.documentElement, verify = card.querySelector('.verify');
    let woken = '', done = '';
    const mark = () => page?.getAttribute('data-jobadabra-needs') || '';
    const prompt = () => {
      const now = mark();
      if (!now) { woken = done = ''; return; }
      if (now !== woken) { woken = now; wake(); }
      if (now !== done && !card.hidden && !verify?.hidden) { done = now; [...document.querySelectorAll('iframe')].some(give); }
    };
    document.addEventListener('mousedown', event => { if (event.target === card.getRootNode().host) done = mark(); }, true);
    if (!page || typeof MutationObserver !== 'function') return give;
    new MutationObserver(prompt).observe(page, {attributeFilter: ['data-jobadabra-needs']});
    if (verify) new MutationObserver(prompt).observe(verify, {attributes: true, attributeFilter: ['hidden']});
    return give;
  };
})();
