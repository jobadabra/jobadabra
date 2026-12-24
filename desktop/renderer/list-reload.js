// When the Jobs list is read again while a run changes it (a search, scoring): live for a person on the Jobs page, seldom behind another page, not at all in a window nobody sees.
// Why (24 Dec 2026, A308, the owner's app.log): each "Scored n of m" line asked for the whole list, with the window hidden too, and the 10 s pause counted from the START of a read of ~10 s: one Python run after another
//   for the 12 minutes a scoring took. The live count itself is the owner's wish (7 Oct 2026: "I want to see the 2971 decrease live").
// Design: a change is noted (`owed`) and read when `seen()` allows: 'page' after PAGE_MS, 'window' after WINDOW_MS, both from the END of the last read; '' (hidden) waits for shown(). One read at a time; a change during a read is owed again,
//   so the last one is always read. fresh(): another read of the list was painted (its run's end: pages/activity.js), nothing is owed.
// A person's own press and a job changed in the window never come here: pages/jobs.js jobsChanged reads at once. Guard: desktop/test/unit/renderer/list-reload.test.js.
export const PAGE_MS = 10000, WINDOW_MS = 60000;

/** `read()`: reads and paints the list; `seen()`: 'page' | 'window' | ''. -> {changed(), shown(), fresh()} */
export function createListReload({read, seen, now = Date.now}) {
  let owed = false, reading = false, timer = null, ended = -Infinity;
  const plan = () => {
    clearTimeout(timer); timer = null;
    const where = seen();
    if (!owed || reading || !where) return;
    timer = setTimeout(run, Math.max(0, ended + (where === 'page' ? PAGE_MS : WINDOW_MS) - now()));
  };
  async function run() {
    timer = null;
    if (!seen()) return;   // hidden meanwhile: still owed
    owed = false; reading = true;
    await Promise.resolve().then(read).catch(() => {});
    reading = false; ended = now();
    plan();
  }
  return {
    /** The list changed. */
    changed() { if (owed && timer) return; owed = true; plan(); },
    /** The window or the Jobs page came to the front. */
    shown: plan,
    fresh() { owed = false; ended = now(); clearTimeout(timer); timer = null; },
  };
}
