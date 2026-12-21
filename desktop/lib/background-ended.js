// Ended runs leave the list of sessions, so a new run of the same job is a session of its own: a new batch (dropFinished) and the person's press in Chrome (releaseEnded).
// Guard: test/unit/main/background-apply-*.test.js play both through the controller.

/** terminals: the list of sessions; latest: the controller's kept states by session; browserOf() -> the hidden browser; store: the background-apply store. */
export function createEndedRuns({terminals, latest, browserOf, store, log}) {
  // Why (5 Nov 2026, owner's screenshot; review of [ap] 2/7): a new run under the old record kept its Stop mark, its start time from an earlier app run and its tab's
  // reports, so the poll handed it straight back. The finished old session leaves the list and the new run is a session of its own.
  async function dropFinished(old, state) {
    if (!old || state.session === old.id) return;
    await browserOf().closeSession(old.id).catch(() => false);   // a stopped run's tab may still be open: it closes with it
    terminals.remove(old.id);
    latest.delete(old.id);
  }
  /**
   * The person pressed Apply (in Chrome) on a job whose hidden-browser run ended without an answer: that run's session leaves the list and its tab closes, so the press starts a session of its own.
   * Why (7 Nov 2026, owner's HYPE session): the Chrome path reused the ended run's session, which drew the old run's "in Jobadabra's browser" card under the new Chrome tab. Same rule as enqueue (store.ended).
   * -> whether a session was released; false when none is held or the run still holds something for the person.
   */
  async function releaseEnded(url) {
    const old = terminals.byUrl(url);
    if (!old?.background || old.outcome || !(await store.ended(url))) return false;
    await browserOf().closeSession(old.id).catch(() => false);
    terminals.remove(old.id);
    latest.delete(old.id);
    log('apply', 'an ended background run left the list: the job starts afresh', {session: old.id});
    return true;
  }
  return {dropFinished, releaseEnded};
}
