// The one bound on a guard's way out (review on #4787): how long a page's pending verdicts may hold its close, and the wait itself. Shared by the cloud nights' submit net
// (desktop/ready-fill/no-submit.mjs, Playwright) and the LinkedIn messages read (desktop/lib/linkedin-messages-read.js, raw CDP), so the two caps can never drift apart.

/** Long enough for any verdict a live browser sends; a verdict still unsettled after it (a hung browser, a stalled socket) never holds the close. */
export const SETTLE_MS = 3000;

/** Wait until every promise in `pending` (a Set that may grow meanwhile) has settled, at most SETTLE_MS. `pause(ms)` waits (a test passes its own). -> nothing; never throws. */
export async function settlePending(pending, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (const until = Date.now() + SETTLE_MS; pending?.size && Date.now() < until; ) await Promise.race([Promise.allSettled([...pending]), pause(100)]);
}
