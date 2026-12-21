// The panel gets out of the way: the open card folds to its pill when it would sit on what the person was sent to or must use: the field "Show on form" points at, a field they tab into,
// or a human check while the page waits for them (A113, 21 Dec 2026, owner's live test: the card covered the employer's fields and the check, and "Show on form" left the field under it).
// review.js calls it once with its card; panel-form.js flash() asks it after scrolling. Guarded by desktop/integration/extension/panel-yields.test.mjs.
/* global window, document, MutationObserver */
(() => {
  window.__jobadabraPanelYields = ({card, fold, wake = () => {}}) => {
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
    document.addEventListener('focusin', event => { if (event.target !== card.getRootNode().host) give(event.target); }, true);
    // The page waits for the person ("Your action needed"): a human check is drawn in a frame, so no frame stays under the card.
    const verify = card.querySelector('.verify');
    if (verify) new MutationObserver(() => { if (verify.hidden) return; wake(); [...document.querySelectorAll('iframe')].some(give); }).observe(verify, {attributes: true, attributeFilter: ['hidden']});
    return give;
  };
})();
