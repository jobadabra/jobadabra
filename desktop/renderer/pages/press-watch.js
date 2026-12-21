// A press that shows nothing: after a person presses one of the buttons that start work in Applying, the window must change within a second (a label, a spinner, a row, a toast, a panel). If nothing in the page changed, the press was silent and the app tells us.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"; the A61 and A66 days: presses that did nothing the person could see): docs/superpowers/specs/2026-12-21-catch-problems-first.md, "Slow or silent press".
// Invariants:
//   - only the button's fixed id leaves (apply, continue, answer, use, send, stop, update), never its text, a job or a question; main adds the store type;
//   - it only watches: no press is changed, delayed or repeated, and a failure here is swallowed;
//   - any change of the document in that second counts, so a busy window can hide a silent press (a miss), never invent one;
//   - "slow" is never decided here: the app sends the seconds of each action's end (lib/flow-health.js) and the site judges them.
// A page calls `pressed('<id>')` in the handler of its button, where the press itself shows something at once. Cancel is not watched: main asks a native question first, and its own flow (lib/ending-flow.js) is the signal. Guard: test/unit/renderer/press-watch.test.js.

export const BUTTONS = ['apply', 'continue', 'answer', 'use', 'send', 'stop', 'update'];
export const QUIET_MS = 1000;

/** The watcher with its parts handed in, so a test needs no window. `observe(onChange)` starts watching the page and returns its stop; `later` is setTimeout; `tell(fields)` sends the report. -> pressed(button). */
export function createPressWatch({observe, later = setTimeout, tell}) {
  return button => {
    if (!BUTTONS.includes(button)) return;
    try {
      let changed = false;
      const stop = observe(() => { changed = true; });
      later(() => {
        try { stop(); if (!changed) tell({signal: 'silent', button}); } catch (error) { console.warn(`press-watch: ${error.message}`); }
      }, QUIET_MS);
    } catch (error) { console.warn(`press-watch: ${error.message}`); }   // watching never breaks a press
  };
}

const inWindow = () => createPressWatch({
  observe(onChange) {
    const watcher = new MutationObserver(onChange);
    watcher.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
    return () => watcher.disconnect();
  },
  tell: fields => { window.pilot.telemetryRecord('problem', fields).catch(() => {}); },
});
let watch = null;
/** Starts a one-second watch for a press of the button with this fixed id. */
export const pressed = button => { watch ||= inWindow(); watch(button); };
