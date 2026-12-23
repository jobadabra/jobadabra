// The job's kit for a fill. Only a 404 means "no kit": any other answer means it could not be read, so it is asked again and then the fill stops.
// Invariants: a fill never goes on as if the job had no kit because a read failed; nothing is typed before the kit is known.
// Why (23 Dec 2026, coordinator 27 after JOBADABRA-APP-73): every error but 401 and "no app" counted as "no kit", so a silent Notion filled without it and nobody was told.
export const KIT_UNREAD = 'Your prepared answers for this job could not be read, so nothing was filled. Press Fill again.';
export const KIT_WAITS = [3000, 3000];

/**
 * `first`: the ask already under way; `again()`: a new ask. -> the app's answer, or {} when the job has no kit (404).
 * Throws the app's own 401, `noApp` when there is no app, and KIT_UNREAD (`kitUnread`) when every try failed. `waiting()`: said once, before the first wait.
 */
export async function readKit(first, again, {noApp, waits = KIT_WAITS, wait = ms => new Promise(done => setTimeout(done, ms)), waiting = () => {}, decide = () => {}}) {
  let ask = first, retried = false, left = [...waits];
  for (;;) {
    try { return await ask; } catch (error) {
      if (error.status === 401) throw error;
      if (error.status === 404) return {};
      // No status: the app was away. The first time it is asked again at once (the ask with the tab waits for an app that restarts).
      if (!error.status) {
        if (retried) throw new Error(noApp);
        retried = true; ask = again(); continue;
      }
      if (!left.length) {
        decide('fill', 'the kit could not be read: the fill stops, nothing typed', {status: error.status, why: String(error.message || '').slice(0, 120), tries: waits.length + 1});
        throw Object.assign(new Error(KIT_UNREAD), {kitUnread: true, displayKey: 'error.kitUnread'});
      }
      if (left.length === waits.length) waiting();
      decide('fill', 'the kit could not be read: asked again shortly', {status: error.status, why: String(error.message || '').slice(0, 120)});
      await wait(left.shift());
      ask = again();
    }
  }
}
