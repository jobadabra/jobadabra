// Whether a job list just read may replace what the window shows, and when to read again after a stale or failed read (A342). Pure: no window, no I/O.
// Why (A342, the owner's restart on 0.9.112, via coordinator 27): Notion did not answer for 152 s; the engine's fallback list, whose rows carry no sent date or stage, replaced the good saved copy,
// the Sent tab said "Nothing sent this week" with 13 sent, and nothing read again after the internet was back. Guard: test/unit/renderer/jobs-freshness.test.js.

/** The pauses before reading again after a stale or failed read: growing, then every 5 minutes until a fresh list lands (and at once when the computer is online again, pages/jobs.js). */
export const RETRY_MS = [30000, 60000, 120000, 300000];

/** Whether `answer` (the engine's list) must not replace `shown` (the rows on screen): a stale answer (Notion did not answer: the local fallback) never replaces a list already shown. */
export const keepShown = (shown, answer) => !!answer?.stale && (shown || []).length > 0;

/** The pause before the next read, after `tries` stale or failed reads in a row. */
export const retryAfter = tries => RETRY_MS[Math.min(Math.max(0, tries), RETRY_MS.length - 1)];

/** What the Sent tab says when it lists nothing: 'empty' only once a fresh list was read, else 'loading' (the saved or fallback list may lack the sent dates). */
export const sentEmpty = ({fresh}) => (fresh ? 'empty' : 'loading');
