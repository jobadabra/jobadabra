// Which hidden fills stand still: no sign of progress for three minutes, so the browser is asked whether it lives and the person gets the job instead of a card that says "Filling" for good (lib/browser-unanswered.js createFillWatch).
// A sign is something that MOVED: the form's state changed (lib/review.js reporter: a field filled, a new page), the extension asked for a verdict, the run changed state. A page that only
// reports that it is there (every 2 s) and a tab report (every 30 s) are no signs: a dead page sends both.
// Invariants: the time counts from the last sign, never from the start; nothing is said to stand still while the app works on a question of the extension, nor for GRACE_MS after it; time the computer slept does not count.

/**
 * Measured on the live test of 13 Dec 2026: a healthy fill was silent for 46 s at most. One AI call may run up to 10 minutes (lib/ai/cli-base.js TIMEOUT_MS): it holds the limit back while it runs.
 * Why (20 Dec 2026, A26, via coordinator 27: "3 minutes"; it was 10): two fills stood ten minutes on a browser that was gone. Each fill's longest silence is logged, to correct this number from real runs.
 */
export const STILL_MS = 3 * 60000;
const GRACE_MS = 2 * 60000;   // after an AI answer: the page goes on with it
const SLEPT_MS = 2 * 60000;   // the app looks every 30 s: a longer gap between two looks is a computer that slept

/** `log(session, ms)` hears a fill's longest silence once it is no longer filling (our AI's own time not counted). `now` is the app's clock, `answering()` whether the app works on a question of the extension now (lib/ext-http-timing.js). Takes session ids; keeps nothing on disk. */
export function createFillProgress({now = Date.now, answering = () => false, log = () => {}} = {}) {
  const last = new Map();   // session -> when it last moved
  const longest = new Map();   // session -> its longest silence so far
  let looked = 0, answered = 0;
  const note = (id, at) => { if (at - answered >= GRACE_MS) longest.set(id, Math.max(longest.get(id) || 0, at - last.get(id))); };
  return {
    /** This session moved just now. */
    sign(session) { const id = String(session), at = now(); if (last.has(id)) note(id, at); last.set(id, at); },
    /** This session is past its limit by the same rule as still(): never while the app answers the extension, nor for GRACE_MS after (Codex on #5018: an AI call of 4 minutes is no hung browser). */
    past(session) {
      const id = String(session), at = now();
      return !answering() && at - answered >= GRACE_MS && last.has(id) && at - last.get(id) >= STILL_MS;
    },
    /** How long this session has shown no sign, in ms (0 for one not looked at yet). */
    quiet: session => (last.has(String(session)) ? now() - last.get(String(session)) : 0),
    /** One look: `sessions` are the ids being opened or filled now. -> those that stand still. A session seen for the first time starts its time here. */
    still(sessions) {
      const at = now(), ids = sessions.map(String);
      if (looked && at - looked > SLEPT_MS) for (const id of last.keys()) last.set(id, at);
      looked = at;
      if (answering()) answered = at;
      for (const id of [...last.keys()]) if (!ids.includes(id)) { if (longest.has(id)) log(id, longest.get(id)); last.delete(id); longest.delete(id); }
      for (const id of ids) if (last.has(id)) note(id, at); else last.set(id, at);
      return at - answered < GRACE_MS ? [] : ids.filter(id => at - last.get(id) >= STILL_MS);
    },
  };
}
