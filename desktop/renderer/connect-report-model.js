// What a connection's Report button says, and whether it shows: from the kept try (lib/connect-tries.js). Pure, no window.
// Guard: test/unit/renderer/connect-report-model.test.js.
const STALL_MS = 60_000;   // an extension added a moment ago is not stuck yet
const WHY = {cancelled: 'whyClosed', timeout: 'whyTimeout', offline: 'whyOffline', unreachable: 'whyOffline', refused: 'whyRefused', account: 'whyRefused', password: 'whyRefused', 'no-browser': 'whyBrowser', browser: 'whyBrowser', 'no-answer': 'whyNoAnswer', closed: 'whyClosed', 'load-failed': 'whyOffline', 'signed-out': 'whySignedOut', 'needs-signin': 'whySignedOut'};

/** The pagesReport key that says why a try did not connect. */
export const whyKey = reason => WHY[reason] || 'whyOther';

// Switched on, but it no longer works (LinkedIn asks to sign in again): there was no press, so the report says that.
const LOST = {step: 'sign-in', reason: 'signed-out', seconds: 0, attempt: ''};

/** The try to offer a report for, or null: none, the connection is on, or an extension that may still be connecting. */
export const reportable = (tried, on, {lost = false, now = Date.now()} = {}) => {
  if (lost) return tried || {...LOST, at: now};
  return !tried || on || (tried.stalled && now - tried.at < STALL_MS) ? null : tried;
};
