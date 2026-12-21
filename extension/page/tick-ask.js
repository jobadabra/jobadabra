// Ticks one agreement on a held page for the person, who read its whole text in the app's drawer and ticked it there (background-apply.js answerHeld is the only caller).
// Why (owner, 19 Dec 2026, asked via AskUserQuestion: "Tick in the drawer", for every agreement, "I certify" too).
// Invariants: only a real checkbox, found by the key the page's report gave it (page/open-asks.js), still the same question with exactly the text the person read; it presses nothing else, never a button
// or a link; no fill, AI or Full automation calls it. Extension's own world, after page/open-asks.js. Guards: desktop/test/guards/safety/held-answer-no-press.test.js, desktop/integration/extension/held-agreement-tick.test.mjs.
(() => {
  if (window.__jobadabraTickAsk) return;
  const identity = text => window.__jobadabraPanelForm.clean(text).slice(0, 120).toLowerCase();   // the app keeps 120 characters of a label (desktop/lib/review.js)
  const boxOf = ({key, label, text}) => {
    if (!key || !label || !text) return null;
    const found = window.__jobadabraPanelForm.fields().filter(field => (field.control || field.el)?.dataset?.jobadabraKey === key);
    const box = found.length === 1 && !found[0].group ? found[0].control || found[0].el : null;
    if (!box?.matches('input[type=checkbox]') || box.disabled || identity(found[0].label) !== identity(label)) return null;
    const [now] = window.__jobadabraOpenAsks([{...found[0], filled: false, draft: false}], () => true);   // read again at this moment: the page may say something else than the person read
    return now?.key === key && now.text === text ? box : null;
  };
  /** Whether this document holds the agreement `ask` {key, label, text}. Reads only. */
  window.__jobadabraHasAsk = ask => !!boxOf(ask);
  /** Sets that box to `ask.tick` and reads it back after the page's own scripts ran. -> true when the page kept it. */
  window.__jobadabraTickAsk = async ask => {
    const box = boxOf(ask), want = ask.tick === true;
    if (!box) return false;
    if (box.checked !== want) globalThis.__jobadabraPress(box);
    await new Promise(resolve => setTimeout(resolve, 300));   // a page that draws its box again, or takes the tick off, does so in its own handlers
    return box.isConnected && box.checked === want;
  };
})();
