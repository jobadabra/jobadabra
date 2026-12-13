// The running task's live log in the window: the app (lib/pipeline.js current.log, its last 300 lines) is the copy that lasts; the window's own
// list only adds the lines that arrived since. 7 Oct 2026: reopening Recent activity during a search left one line ("⏳ Still running"), because
// the window's list had been cleared and was preferred to the app's as soon as it held anything.
export function seeded(appLog, windowLines) {
  const kept = Array.isArray(appLog) ? appLog : [];
  return kept.length > windowLines.length ? [...kept] : windowLines;
}

// A live run read from the store (it has its row's pageId) or on GitHub is not run by this app, so this window's lines are about something else.
// Why (13 Dec 2026, owner's picture): such a run showed "Moved to Notion: runs from this Mac.", a start-up line of the window, as its own log.
const elsewhere = run => !!run?.pageId || run?.where === 'github';
/** The log lines of a live run: its own, or the window's newest ones when this app runs it. */
export const logOf = (run, windowLines) => (!elsewhere(run) && windowLines?.length ? windowLines : run?.log || []);

// A running engine writes to its row at least every 5 minutes (src/notion/cron_runs.py HEARTBEAT_S): 10 without a write is two missed.
const QUIET_MS = 10 * 60 * 1000;
/** When a live run of another copy of the app was last heard from -> an ISO time once it has been quiet for 10 minutes, else null (lib/run-rows.js ends it after 30). */
export const quietNews = (run, now = Date.now()) => (run?.live && elsewhere(run) && run.heardAt && now - Date.parse(run.heardAt) >= QUIET_MS ? run.heardAt : null);
