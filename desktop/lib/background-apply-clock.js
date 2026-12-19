// One clock for background Apply's wait; only an isolated e2e app may move it forward.
// Invariants: production always reads wall time; a refused move cannot change the offset.
/** Create the wait clock with injectable wall time/environment for offline tests. */
export function createBackgroundWaitClock({wallNow = Date.now, env = process.env} = {}) {
  let offset = 0;
  const now = () => wallNow() + (env.JOBADABRA_E2E === '1' ? offset : 0);
  return {now, moveTo(at) {
    if (env.JOBADABRA_E2E !== '1') throw new Error('The background wait clock is e2e only');
    const wall = wallNow();
    if (!Number.isSafeInteger(at) || at < 0) throw new Error('Move the background wait clock forward to a finite timestamp');
    offset = Math.max(offset, at - wall);
    return now();
  }};
}
const clock = createBackgroundWaitClock(), listeners = new Set();
/** Register a scheduler wake only inside e2e; moving the clock can restart the browser without consuming its queued commands. */
export function onBackgroundWaitMove(wake) {
  if (process.env.JOBADABRA_E2E === '1') listeners.add(wake);
}
/** Read the app's shared wait clock; normal launches always read Date.now(). */
export const backgroundWaitNow = () => clock.now();
/** Move only this isolated e2e app's wait clock to `at`; never exposed through IPC or HTTP. */
export async function moveBackgroundWaitClock(at) {
  const moved = clock.moveTo(at);
  for (const wake of listeners) await wake();
  return moved;
}
// Why (#4956's first CI run, 50436226684): a test reaching this module by path loaded a second copy in the packaged app (app.asar), so its move never reached the app's
// clock and Full automation waited its real 5 minutes. In an isolated e2e app only, the main process's global names the instance the app loaded first, the one it reads;
// a later copy never replaces it.
if (process.env.JOBADABRA_E2E === '1') globalThis.__jobadabraBackgroundWaitClock ??= {now: backgroundWaitNow, move: moveBackgroundWaitClock};
