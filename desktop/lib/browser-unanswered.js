// A hidden browser that is alive but never answers is restarted, and a job it holds is retried once on the fresh browser, then handed back to the person.
// Why (owner, 17 Dec 2026, via coordinator 27: "fix the root cause so we never reach the same state"): on the owner's app 4 Full-automation jobs sat in preflight/queued
// for 10+ min while app.log said "the hidden browser could not be woken {error: Owned browser did not answer.}" 4 times. A failed wake was only logged and left to the
// 30 s tab report, which a hung browser never sends, so nothing restarted it and the jobs said "Filling in the background" for good.
// Guard: test/unit/main/browser-unanswered.test.js (a wake that times out while the process lives).

import {servingNow} from './ext-http-timing.js';

/** The hidden browser's own poll of the app (extension/background-apply.js pollBackgroundApply). */
const POLL_ROUTE = '/extension/background-apply';
/** Two unanswered asks in a row make a hung browser (one may be a slow start). */
export const MISSES = 2;
/** How long a job may wait in queued/preflight with no state change before the browser is checked: a healthy job leaves queued within seconds. */
export const HELD_MS = 3 * 60000;
const HELD = ['queued', 'preflight'];
/** A job in one of these is using the browser: it is never stopped under it. */
const AT_WORK = ['filling', 'waiting_to_submit', 'submitting'];
/** Two failed asks closer than this are one miss (two wakes that time out together say the same thing once). */
export const MISS_GAP_MS = 20000;
/** A fill that moved this recently shows a browser at work: it is never restarted then. */
export const BUSY_MS = 2 * 60000;

/**
 * The browser's health from its wakes. wake() -> true when the poll is acknowledged, false when it is refused, or rejects when it times out; restart() -> true when a verified browser runs again
 * (the hung one stopped, lib/background-browser.js start), false when it could not be (not ours, or it did not start).
 * wake(what): the controller's own wake, logged as before, counted. check() -> 'ok' | 'missed' | 'restarted' | 'down'.
 * busy() -> true while the browser must not be stopped: a Submit in flight, or a fill that moved within BUSY_MS (Claude review on #4842: a kill there loses the fill and the receipt).
 * held() -> true while the app is still serving the browser's own poll: the browser answered and the app is slow, so a timed-out wake is no miss.
 * Why (19 Dec 2026, owner's retest via 27): "the hidden browser could not be woken" at 16:21:01 while its poll had reached the app at 16:20:31 and was held there 78 s.
 */
export function createBrowserHealth({wake, restart, busy = () => false, held = () => servingNow(POLL_ROUTE), now = Date.now, log = () => {}, misses: limit = MISSES}) {
  let misses = 0, restarting = null, lastMiss = -Infinity;
  const again = () => (restarting ||= Promise.resolve().then(restart).catch(error => { log('apply', 'the hidden browser could not be restarted', {error: String(error?.message || error).slice(0, 120)}); return false; })
    .then(ok => { misses = 0; log('apply', ok ? 'the hidden browser did not answer: restarted it' : 'the hidden browser did not answer and could not be restarted', {}); return ok; })
    .finally(() => { restarting = null; }));
  async function missed(what, error) {
    if (held()) {
      if (what) log('apply', `${what}: the hidden browser answered; the app is still serving its poll`, {});
      return 'ok';
    }
    if (what && error) log('apply', `${what}: the hidden browser could not be woken`, {error: String(error?.message || error).slice(0, 120)});
    if (what && !error) log('apply', `${what}: the hidden browser did not take the wake`, {});
    if (now() - lastMiss >= MISS_GAP_MS) { misses += 1; lastMiss = now(); }
    if (misses < limit || busy()) return 'missed';
    return (await again()) ? 'restarted' : 'down';
  }
  async function ask(what) {
    let acknowledged;
    try { acknowledged = await wake(); } catch (error) { return missed(what, error); }
    if (acknowledged === false) return missed(what);
    misses = 0;
    return 'ok';
  }
  return {wake: what => ask(what), check: () => ask('')};
}

/**
 * The jobs held in queued/preflight on this browser. terminals.list() -> sessions; check() is createBrowserHealth's; handOver(id) -> truthy when that job went to the person.
 * sweep() (every 30 s, with sweepStalled) -> the ids handed back. A job held HELD_MS with no state change asks the browser: answering, it waits its turn; hung, the browser restarts and
 * each held job gets one more HELD_MS on it; still held after that, or the browser down, it is handed back.
 */
export function createHeldWatch({now = Date.now, terminals, check, handOver}) {
  const since = new Map(), seen = new Map(), retried = new Set();
  let movedAt = -Infinity;
  const start = id => since.set(id, now());
  return {
    /** A job moved (its state, a field filled): its held clock starts again, and the browser counts as at work. */
    sign(id) { movedAt = now(); if (since.has(String(id))) start(String(id)); },
    /** A job filling, counting down to its Submit or sending it, or any job that moved within BUSY_MS: the browser must not be stopped now (coordinator 27 on #4842: a job mid-submit is
     * never cut). Each of those states ends by itself: a fill that stands still is handed back after ten minutes, a press with no receipt after three (sweepStalled); then the restart can run. */
    busy: () => now() - movedAt < BUSY_MS || terminals.list().some(item => item.background && !item.background.manualOverride && AT_WORK.includes(item.background.state)),
    async sweep() {
      const held = terminals.list().filter(item => item.background && !item.outcome && !item.background.manualOverride && HELD.includes(item.background.state));
      const ids = new Set(held.map(item => item.id));
      for (const id of [...since.keys()]) if (!ids.has(id)) { since.delete(id); seen.delete(id); retried.delete(id); }
      for (const item of held) if (!since.has(item.id) || seen.get(item.id) !== item.background.state) { start(item.id); seen.set(item.id, item.background.state); }
      const stuck = [...ids].filter(id => now() - since.get(id) >= HELD_MS);
      if (!stuck.length) return [];
      const handed = [], fresh = stuck.filter(id => !retried.has(id));
      for (const id of stuck.filter(id => retried.has(id))) if (await handOver(id)) handed.push(id);
      if (!fresh.length) return handed;
      const health = await check();
      if (health === 'restarted') for (const id of fresh) { retried.add(id); start(id); }
      if (health === 'down') for (const id of fresh) if (await handOver(id)) handed.push(id);
      return handed;
    },
  };
}
