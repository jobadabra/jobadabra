// Which hidden fills stand still: no sign of progress for ten minutes, so the person gets them instead of a card that says "Filling" for good (lib/background-apply-controller.js sweepStalled).
// A sign is something that MOVED: the form's state changed (lib/review.js reporter: a field filled, a new page), the extension asked for a verdict, the run changed state. A page that only
// reports that it is there (every 2 s) and a tab report (every 30 s) are no signs: a dead page sends both.
// Invariants: the time counts from the last sign, never from the start; nothing is said to stand still while the app works on a question of the extension, nor for GRACE_MS after it; time the computer slept does not count.

/** Measured on the live test of 13 Dec 2026: a healthy fill was silent for 46 s at most. One AI call may run up to 10 minutes (lib/ai/cli-base.js TIMEOUT_MS): it holds the limit back while it runs. */
export const STILL_MS = 10 * 60000;
const GRACE_MS = 2 * 60000;   // after an AI answer: the page goes on with it
const SLEPT_MS = 2 * 60000;   // the app looks every 30 s: a longer gap between two looks is a computer that slept

/** `now` is the app's clock, `answering()` whether the app works on a question of the extension now (lib/ext-http-timing.js). Takes session ids; keeps nothing on disk. */
export function createFillProgress({now = Date.now, answering = () => false} = {}) {
  const last = new Map();   // session -> when it last moved
  let looked = 0, answered = 0;
  return {
    /** This session moved just now. */
    sign(session) { last.set(String(session), now()); },
    /** One look: `sessions` are the ids being opened or filled now. -> those that stand still. A session seen for the first time starts its time here. */
    still(sessions) {
      const at = now(), ids = sessions.map(String);
      if (looked && at - looked > SLEPT_MS) for (const id of last.keys()) last.set(id, at);
      looked = at;
      if (answering()) answered = at;
      for (const id of [...last.keys()]) if (!ids.includes(id)) last.delete(id);
      for (const id of ids) if (!last.has(id)) last.set(id, at);
      return at - answered < GRACE_MS ? [] : ids.filter(id => at - last.get(id) >= STILL_MS);
    },
  };
}
