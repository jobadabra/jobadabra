// The one bound on a guard's way out (review on #4787): how long a page's pending verdicts may hold its close, and the wait itself. Shared by the cloud nights' submit net
// (desktop/ready-fill/no-submit.mjs, Playwright) and the LinkedIn messages read (desktop/lib/linkedin-messages-read.js, raw CDP), so the two caps can never drift apart.

/** Long enough for any verdict a live browser sends; a verdict still unsettled after it (a hung browser, a stalled socket) never holds the close. */
export const SETTLE_MS = 3000;

/** Wait until every promise in `pending` (a Set that may grow meanwhile) has settled, at most SETTLE_MS. `pause(ms)` waits (a test passes its own). -> nothing; never throws. */
export async function settlePending(pending, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  for (const until = Date.now() + SETTLE_MS; pending?.size && Date.now() < until; ) await Promise.race([Promise.allSettled([...pending]), pause(100)]);
}

/** Network conditions that refuse every request of a target (CDP Network.emulateNetworkConditions): applied before a guarded page leaves. */
export const OFFLINE = {offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1};
/**
 * Cut a page's network through its own CDP session before it leaves, so a send on pagehide or unload (a beacon, a keepalive POST) fails at the network layer: no
 * interception verdict is left to race the tab's end. Why (CI on #4787, 15 Dec 2026): interception alone let 1 of 30 beacons through, twice (Playwright's route and a
 * page session both pause a request; when one lets it go, the other may not see it). `send(method, params)` is the session's. -> nothing; never throws.
 */
export async function cutNetwork(send) {
  await send('Network.enable').catch(() => {});
  await send('Network.emulateNetworkConditions', OFFLINE).catch(() => {});
}
