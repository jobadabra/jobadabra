// Flow health of Cancel application ("cancel") and Dismiss job ("dismiss"): one start at the person's yes and one end each, so a cancel that is refused, hangs or leaves its form open is seen without a report from the person.
// Why (21 Dec 2026, owner via coordinator 27, after "Cancelling an application, doesn't show any loading/progress state"): both ended only in the window and the app's own log.
// What counts: failed = the store did not take the change (store-refused), or the form is known to be open still (form-not-closed). An application being sent or already sent is left alone: "cancelled", never a failure.
// Invariants: the answer is passed on as it is and a throw goes on; only a fixed code and seconds leave, never a job, a company or an error's text.
// Guard: test/unit/main/ending-flow.test.js.
import {startAttempt} from './flow-health.js';

/**
 * Runs one cancel or dismissal and reports how it ended. `route`: background, chrome, or job (a job with no application open). `work(say)` does it and gives the app's {ok, closed?}: it calls say.store() before the
 * store is written and say.leftAlone() when there was nothing to end. `stillOpen()`: whether the form's page is known to be open.
 * Why `closed: false` alone is no failure (21 Dec 2026, one install's log: 36 of 50 cancels said it): it is also the answer when no page was left to close.
 */
export async function trackEnding(flow, route, work, stillOpen = () => false) {
  const attempt = startAttempt(flow, route);
  let storing = false;
  const failed = () => attempt.end('failed', storing ? 'store-refused' : 'form-not-closed');
  attempt.step('close');
  try {
    const answer = await work({store() { storing = true; attempt.step('store'); }, leftAlone() { attempt.end('cancelled'); }});
    if (answer?.ok === false) failed();
    else if (answer?.closed === false && stillOpen()) { attempt.step('close'); attempt.end('failed', 'form-not-closed'); }
    else attempt.end('ok');
    return answer;
  } catch (error) { failed(); throw error; }
}
