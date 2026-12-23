// The busy-button memory a redrawn list's buttons share: Recent activity's cards and Applying → Ready to send (owner, 17 Dec 2026: "all the buttons I press… no loading state").
// Moved out of pages/activity-visits.js as a pure move; that file re-exports it. Pure: no import, so a unit test loads it without a window.
// A button on a card Recent activity redraws (on every log line and refresh): what it is doing lives here by key, not on the button, so a redraw
// keeps "Starting Claude…" or its "✓", and the outcome lands on the button now on screen (7 Oct 2026: Read with Claude, then the few-jobs box,
// showed no loading: the busy button was replaced by a fresh one). Every such button goes through keepPress + pressWhile (a test checks).
export const presses = new Map();          // key -> {busy, done, text, error}
const pressedButtons = new Map();   // key -> its button on screen now
function paintPress(key) {
  const state = presses.get(key), button = pressedButtons.get(key);
  if (!state || !button) return;
  // A row's icon button (row-actions.js) keeps its icon: the words become its tooltip and name.
  if (state.text && button.classList?.contains('row-icon')) { button.title = state.text; button.setAttribute('aria-label', state.text); } else if (state.text) button.textContent = state.text;
  button.disabled = !!(state.busy || state.done);
  // Why (17 Dec 2026): toggleAttribute wrote aria-busy="" and the spinner's rule (components.css button[aria-busy="true"]) never matched: no button showed it.
  if (state.busy) button.setAttribute('aria-busy', 'true'); else button.removeAttribute('aria-busy');
}
/** Remembers `button` as the one on screen for `key` and paints its state on it. -> the button. */
export function keepPress(key, button) { pressedButtons.set(key, button); paintPress(key); return button; }
/** Merges `state` ({busy, done, text, error}) into `key`'s press and paints it. */
export function setPress(key, state) { presses.set(key, {...presses.get(key), ...state}); paintPress(key); }
/** The button on screen for `key`, or undefined. */
export const pressedButton = key => pressedButtons.get(key);
/** The last error said for `key`'s press, or ''. */
export const pressError = key => presses.get(key)?.error || '';
/** `key`'s button is busy (disabled, the shared spinner: components.css button[aria-busy]) while `work` runs, also across redraws. -> what `work` returns; its throw passes on. */
export async function pressWhile(key, busyText, work) {
  setPress(key, {busy: true, error: '', ...(busyText ? {text: busyText} : {})});
  try { return await work(); } finally { setPress(key, {busy: false}); }
}
