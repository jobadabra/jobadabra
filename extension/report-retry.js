// Tries the tab report again soon when the app did not answer it, so a restarted app hears Chrome within seconds instead of at the next 30 s alarm (extension/tab-report.js).
// Why (17 Dec 2026, owner: a session drawer sat on "Checking Chrome…" for 23 s after a restart, "loads forever… ok, it loaded, but slow"; asked via AskUserQuestion: "Extension retries fast (Recommended)").
// Kept free of chrome.* so it can be tested: `schedule` and `now` are passed in.

/** How long after a report the app did not answer it is tried again. */
export const RETRY_MS = 3000;
/** How long the retries go on after the first failure: inside one alarm period (report-alarm.js). */
export const RETRY_SPAN_MS = 25_000;
/** Only an app that answered this recently is retried: it is restarting. An app closed for longer is asked by the 30 s alarm alone, as before (no worker kept awake every 3 s). */
export const RECENT_MS = 2 * 60_000;

/**
 * deps: {schedule(fn, ms), now()}. -> {failed(report, error): asks `report` again in RETRY_MS while the span lasts and the app answered within RECENT_MS (one retry waiting at a time); an `error` with a status (the app refused) is not retried,
 * ok(): the app answered, no more retries}. A worker that started again forgets the last answer: the alarm alone then, as before.
 */
export function createReportRetry({schedule = (fn, ms) => setTimeout(fn, ms), now = () => Date.now()} = {}) {
  let since = null, waiting = false, answered = null;
  return {
    failed(report, error = null) {
      if (error?.status) return;   // the app answered and refused (a 401): no sooner try
      if (answered === null || now() - answered > RECENT_MS) return;   // not a restart: closed for a while, or never heard by this worker
      since ??= now();
      if (waiting || now() - since + RETRY_MS > RETRY_SPAN_MS) { if (!waiting) since = null; return; }
      waiting = true;
      schedule(() => { waiting = false; report(); }, RETRY_MS);
    },
    ok() { since = null; answered = now(); },
  };
}
