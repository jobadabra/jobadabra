// Reads the job list again after a stale or failed read until a fresh one lands: growing pauses, and at once when the computer is online again (A342, renderer/jobs-freshness.js).
// Why (A342, the owner's restart on 0.9.112, via coordinator 27): after a stale read nothing read the list again, so the window kept a list without sent dates for good, the internet back minutes later.
// Each step writes one log line (counts and minutes only), so a list kept old because reads fail is seen in the app log. Guard: test/unit/renderer/jobs-reread.test.js.
import {retryAfter} from '../jobs-freshness.js';

/** How old the list on screen may be before the one report of a start (5 minutes). */
export const OLD_MS = 5 * 60000;

/**
 * `read()` -> the engine's list or null; `land(list)` paints a fresh list; `log(what, facts)` writes one app-log line. `later`/`stop`/`online`/`now` for tests.
 * -> {stale()} : after a stale or failed read, the next try is planned (once: a second call while one waits changes nothing); {done()} : a fresh list landed elsewhere, nothing more to do.
 */
export function createReread({read, land, log = () => {}, report = () => {}, store = () => 'notion', isOnline = () => globalThis.navigator?.onLine !== false,
  later = setTimeout, stop = clearTimeout, online = fn => globalThis.window?.addEventListener?.('online', fn), now = Date.now}) {
  let tries = 0, timer = null, since = 0, behind = false, reported = false;   // behind: the list shown is older than a fresh read; reported: the one report of this start went
  // The one report of a start (A342; site jobadabra-web #862): the list old over OLD_MS while the computer is online, so a laptop with no network is never our problem.
  const tell = () => {
    const seconds = Math.round((now() - since) / 1000);
    if (reported || !isOnline() || seconds * 1000 <= OLD_MS) return;
    reported = true;
    report({signal: 'state', check: 'list-old', code: 'no-answer', seconds, n: tries, store: store()});
  };
  const plan = () => { if (timer) return; timer = later(again, retryAfter(tries)); timer?.unref?.(); };
  async function again() {
    timer = null;
    tries += 1;
    const list = await Promise.resolve().then(read).catch(() => null);
    if (list && !list.stale) {
      log('jobs list: a fresh list landed after stale or failed reads', {tries, minutes: Math.round((now() - since) / 60000)});
      tries = 0; since = 0; behind = false;
      land(list);
      return;
    }
    log('jobs list: still showing an older list, the read was stale or failed', {tries, minutes: Math.round((now() - since) / 60000)});
    tell();
    plan();
  }
  online(() => { if (behind) { stop(timer); timer = null; void again(); } });
  return {
    stale() { if (!behind) { behind = true; since = now(); } plan(); },
    done() { stop(timer); timer = null; tries = 0; since = 0; behind = false; },
  };
}
