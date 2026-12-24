// A press that shows nothing: after a person presses one of the buttons that start work in Applying, the window must change within a second (a label, a spinner, a row, a toast, a panel). If nothing in the page changed, the press was silent and the app tells us.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"; the A61 and A66 days: presses that did nothing the person could see): docs/superpowers/specs/2026-12-21-catch-problems-first.md, "Slow or silent press".
// It also counts: the same button pressed 3 times in 30 s is told once as a struggle (the person pressing again because nothing seems to happen), with the button's id and the number.
// Invariants:
//   - only the button's fixed id leaves (apply, continue, answer, use, send, stop, update), never its text, a job or a question; main adds the store type;
//   - it only watches: no press is changed, delayed or repeated, and a failure here is swallowed;
//   - any change of the document in that second counts, so a busy window can hide a silent press (a miss), never invent one;
//   - "slow" is never decided here: the app sends the seconds of each action's end (lib/flow-health.js) and the site judges them.
// A page calls `pressed('<id>', application, question)` in the handler of its button (the last two only key the repeat count, in memory), where the press itself shows something at once. Cancel is not watched: main asks a native question first, and its own flow (lib/ending-flow.js) is the signal. Guard: test/unit/renderer/press-watch.test.js.

export const BUTTONS = ['apply', 'continue', 'answer', 'use', 'send', 'stop', 'update'];
export const QUIET_MS = 1000;
export const REPEAT = {presses: 3, ms: 30_000};   // the same button pressed this often within this time is a person who struggles

/** The watcher with its parts handed in, so a test needs no window. `observe(onChange)` starts watching the page and returns its stop; `later` is setTimeout; `tell(fields)` sends the report. -> pressed(button). */
export function createPressWatch({observe, later = setTimeout, tell, now = Date.now}) {
  const presses = new Map();   // button, application and question -> the times of its last presses
  return (button, about = '', what = '') => {
    if (!BUTTONS.includes(button)) return;
    try {
      const key = `${button} ${about} ${what}`;   // the same button on three different jobs (A298) or three questions of one job (A327) is no struggle; `about` and `what` stay here
      const recent = [...(presses.get(key) || []).filter(at => now() - at < REPEAT.ms), now()];
      presses.set(key, recent.length >= REPEAT.presses ? [] : recent);
      if (recent.length >= REPEAT.presses) tell({signal: 'struggle', button, code: 'repeat', n: recent.length});   // counts only: which button and how often, never why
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
/** Starts a one-second watch for a press of the button with this fixed id; `about` (the application) and `what` (the question) only key the repeat count. */
export const pressed = (button, about, what) => { watch ||= inWindow(); watch(button, about, what); };
