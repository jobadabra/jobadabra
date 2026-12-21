// A hidden browser that is alive but never answers is restarted, and a job it holds is retried once on the fresh browser, then handed back to the person.
// Why (owner, 17 Dec 2026, via coordinator 27: "fix the root cause so we never reach the same state"): on the owner's app 4 Full-automation jobs sat in preflight/queued
// for 10+ min while app.log said "the hidden browser could not be woken {error: Owned browser did not answer.}" 4 times. A failed wake was only logged and left to the
// 30 s tab report, which a hung browser never sends, so nothing restarted it and the jobs said "Filling in the background" for good.
// Guard: test/unit/main/browser-unanswered.test.js (a wake that times out while the process lives); test/unit/main/lost-browser.test.js (a browser that goes away under a fill).

import {sleptMs} from './awake.js';
import {servingNow} from './ext-http-timing.js';
import {STILL_MS} from './fill-progress.js';
import {linkOffOf, listenState} from './server-listen.js';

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
  return {wake: what => ask(what), check: () => ask(''), revive: again};   // revive: the same one restart, for a browser known to be gone (createFillWatch)
}

/**
 * The jobs held in queued/preflight on this browser. terminals.list() -> sessions; check() is createBrowserHealth's; handOver(id) -> truthy when that job went to the person.
 * sweep() (every 30 s, with sweepStalled) -> the ids handed back. A job held HELD_MS with no state change asks the browser: answering, a job still queued goes back (`standing(id)`); hung, the browser restarts and
 * each held job gets one more HELD_MS on it; still held after that, or the browser down, it is handed back.
 * Why-changed (21 Dec 2026, seen live): "answering, it waits its turn" had no end, and two jobs the store refused stood at "queued" for good. `waits(item)`: it has a reason to wait (every slot taken, a form
 * read is out), and a closed link or a computer that slept is one too: its three minutes start again.
 */
export function createHeldWatch({now = Date.now, terminals, check, handOver, past = () => false, waits = () => false, standing = async () => null, reachable = () => !linkOffOf(listenState()), slept = sleptMs}) {
  const since = new Map(), seen = new Map(), retried = new Set();
  let movedAt = -Infinity, asleep = slept();
  const start = id => since.set(id, now());
  /** Each held job's three minutes: they start when it is first seen in a state, and again while it has a reason to wait. A job no longer held is forgotten. */
  function clock(held) {
    const ids = new Set(held.map(item => item.id)), woke = slept() !== asleep;
    asleep = slept();
    for (const id of [...since.keys()]) if (!ids.has(id)) { since.delete(id); seen.delete(id); retried.delete(id); }
    for (const item of held) {
      if (!since.has(item.id) || seen.get(item.id) !== item.background.state || woke || !reachable() || waits(item)) start(item.id);
      seen.set(item.id, item.background.state);
    }
  }
  async function back(ids, give) {
    const handed = [];
    for (const id of ids) if (await give(id)) handed.push(id);
    return handed;
  }
  return {
    /** A job moved (its state, a field filled): its held clock starts again, and the browser counts as at work. */
    sign(id) { movedAt = now(); if (since.has(String(id))) start(String(id)); },
    /** A job filling, counting down to its Submit or sending it, or any job that moved within BUSY_MS: the browser must not be stopped now (coordinator 27 on #4842: a job mid-submit is
     * never cut). Each of those states ends by itself: a fill that stands still is handed back after six minutes (createFillWatch), a press with no receipt after three (sweepStalled); then the restart can run. */
    busy: () => now() - movedAt < BUSY_MS || terminals.list().some(item => item.background && !item.background.manualOverride && AT_WORK.includes(item.background.state) && !(item.background.state === 'filling' && past(item.id))),   // a fill past its limit protects nothing: its browser may be the hung one
    async sweep() {
      const held = terminals.list().filter(item => item.background && !item.outcome && !item.background.manualOverride && HELD.includes(item.background.state));
      clock(held);
      const stuck = held.map(item => item.id).filter(id => now() - since.get(id) >= HELD_MS);
      if (!stuck.length) return [];
      const fresh = stuck.filter(id => !retried.has(id)), handed = await back(stuck.filter(id => retried.has(id)), handOver);
      if (!fresh.length) return handed;
      const health = await check();
      if (health === 'restarted') for (const id of fresh) { retried.add(id); start(id); }
      if (health === 'down') handed.push(...await back(fresh, handOver));
      if (health === 'ok') handed.push(...await back(fresh.filter(id => seen.get(id) === 'queued'), standing));   // one being opened is createFillWatch's
      return handed;
    },
  };
}

/** A fill on a browser that answers but shows no sign for this long is the person's: twice the limit, so a slow fill has a second term. */
export const GIVE_UP_MS = 2 * STILL_MS;
const FILLS = ['preflight', 'filling'];
/** The states a fill may be handed over from: a job lost again is already queued by the restart that check() ran (Codex on #5018), so queued counts too. Nothing in them was pressed. */
export const FILL_HANDOVER = ['queued', 'preflight', 'filling', 'waiting_to_submit'];
/** States whose form is open in the hidden browser with nothing sent yet: a browser that is gone takes them with it. */
const OPEN = ['filling', 'waiting_to_submit'];
/**
 * The jobs being filled, when the browser under them goes away or stops answering.
 * Why (20 Dec 2026, A26; the owner's log of 17 Dec): the hidden browser went away while 2 jobs were filling; only queued and preflight jobs were watched (createHeldWatch), so both stood ten silent minutes.
 * running() -> false only with proof that no browser of ours runs (lib/background-browser.js); check() and revive() are createBrowserHealth's, and a restart queues every open form again (the controller's
 * restoreOpen: the one way back, which never takes a job whose Submit was pressed). progress: lib/fill-progress.js. handOver(id) -> truthy when the job went to the person.
 * sweep() (every 30 s, with sweepStalled) -> the ids handed over. A browser that is gone is started again at once; one that is still at STILL_MS is asked first. A job comes back once: lost again, or not
 * brought back by the restart, it is the person's. A job being sent is never touched here (its own three minutes: sweepStalled).
 * reachable() -> false while this app's own port is closed: no browser could serve a job then, so every job waits, with its one way back still unused.
 */
export function createFillWatch({terminals, progress, running = async () => null, check, revive, handOver, kept = () => true, reachable = () => !linkOffOf(listenState()), log = () => {}}) {
  const cameBack = new Set();   // jobs already lost once
  const live = () => terminals.list().filter(item => item.background && !item.outcome && !item.background.manualOverride);
  const inState = states => live().filter(item => states.includes(item.background.state)).map(item => item.id);
  async function giveBack(ids) {
    const handed = [];
    for (const id of ids) if (await handOver(id)) handed.push(id);
    return handed;
  }
  // `ids` lost their page. restart() -> false when no browser could be started. kept(id) -> whether the restart can bring that job back (it has a kept form), read before it runs.
  // Why (Claude review on #5018): the state read just after the restart could not tell a job never brought back from one the new browser had already opened again.
  // A kept job the store then refuses stays in its state with no sign, so the silence limit hands it over (GIVE_UP_MS).
  async function lost(ids, restart) {
    const twice = await giveBack(ids.filter(id => cameBack.has(id))), once = ids.filter(id => !cameBack.has(id));
    for (const id of once) cameBack.add(id);
    const back = new Set(once.filter(id => kept(id))), up = await restart();
    return [...twice, ...await giveBack(up ? once.filter(id => !back.has(id)) : once)];
  }
  return {
    async sweep() {
      if (!reachable()) return [];
      const known = new Set(live().map(item => item.id));
      for (const id of cameBack) if (!known.has(id)) cameBack.delete(id);
      const still = progress.still(inState(FILLS)), open = inState(OPEN);
      if (open.length && (await running()) === false) {
        log('apply', 'the hidden browser is gone under open forms: starting it again', {sessions: open.length});
        return lost(open, revive);
      }
      if (!still.length) return [];
      const health = await check();
      if (health === 'restarted') return lost(still, async () => true);
      return giveBack(health === 'down' ? still : still.filter(id => progress.quiet(id) >= GIVE_UP_MS));
    },
  };
}

/**
 * A job the hidden browser handed back (`payload`: the extension's {action: 'manual', reason, detail}) is logged with the launch's own words when it sent them; without them, nothing.
 * Why (21 Dec 2026, coordinator 27 after #5027's red): a tab that could not open said only browser_session_unavailable, so the run could not tell why.
 */
export function loggedHandBack(log, session, {reason, detail} = {}) {
  if (detail) log('apply', 'the hidden browser handed a job back', {session, reason: String(reason || '').slice(0, 80), detail: String(detail).slice(0, 120)});
}
