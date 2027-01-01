// What a search cut off by a stopped AI is still owed: the scores for the jobs it found, made once the AI is back, by the scoring queue only (it starts no search and re-scores nothing).
// Why (31 Dec 2026, AI-stop walkthrough): 90 s after signing in again nothing had run and the found jobs stayed unscored until the next search.
// Kept in settings.aiOwed {max, send, timed, signs, at, signAt} so a quit in between loses nothing. Guard: test/unit/main/ai-owed.test.js.
import {aiStop} from '../renderer/ai-stop.js';
import {PAUSE_HOLD_MS} from './ai-paused.js';

export const MAX_TRIES = 3;   // of each kind, per owed search: never a loop
export const TIMED_WAITS = [1, 3, 6].map(hours => hours * PAUSE_HOLD_MS);   // nothing announces a reset plan limit: after the last try or stop, longer each time
export const SIGN_GAP_MS = 10 * 60 * 1000;   // the AI looked back, scoring stopped again, and it looks back at once (small calls answer, scoring fails): wait
export const CHECK_MS = 15000;

/** A search or scoring run ended -> what is owed now. One the AI cut off is owed `max` scores. A debt is over only when the person stopped the run, its AI answered, or
 * there was `nothingLeft` to score: a run with a few failed calls and none answered also ends ok. `search`: a new search, so a new debt with its own tries. */
export function settleOwed(storage, run, {max, send = false, search = false, nothingLeft = false, now = Date.now()}) {
  if (!run) return;
  const kept = storage.settings().aiOwed;
  if (aiStop(run) && !run.stopped && max > 0) {
    const tried = search ? null : kept;
    storage.saveSettings({aiOwed: {max, send, timed: tried?.timed || 0, signs: tried?.signs || 0, at: now, signAt: tried?.signAt || 0}});
  } else if (kept && (run.stopped || (run.ok && (nothingLeft || (run.ai?.answered > 0 && !run.ai.stopped))))) storage.saveSettings({aiOwed: null});
}

/**
 * Whether the owed scores should start now -> the record to start with, or null. The AI looks back when its "AI paused" mark is gone (Try again, a sign-in seen,
 * a new key, another AI, an answer). While the mark stands: the timed tries, counted apart, so the person's own sign still gets its try after them.
 */
export function owedNow(settings, {now = Date.now(), ready = true, busy = false} = {}) {
  const owed = settings?.aiOwed;
  if (!owed || !ready || busy) return null;
  if (!settings.aiPaused) return owed.signs < MAX_TRIES && now - owed.signAt >= SIGN_GAP_MS ? {...owed, signs: owed.signs + 1, signAt: now, at: now} : null;
  return owed.timed < MAX_TRIES && now - owed.at >= TIMED_WAITS[owed.timed] ? {...owed, timed: owed.timed + 1, at: now} : null;
}

/** Looks every CHECK_MS, from the app's start: start(owed) runs the scoring queue, whose own end settles what is still owed. Returns the stop function. */
export function watchOwed(getStorage, {start, ready, busy, every = CHECK_MS}) {
  let running = false;
  const look = () => {
    const storage = getStorage();
    if (running || !storage) return;
    const owed = owedNow(storage.settings(), {ready: ready(storage), busy: busy()});
    if (!owed) return;
    running = true;
    storage.saveSettings({aiOwed: owed});   // counted before it starts: a quit in the middle keeps it, and can never repeat it without end
    Promise.resolve(start(storage, owed)).catch(() => {}).finally(() => { running = false; });
  };
  const timer = setInterval(look, every);
  timer.unref?.();
  return () => clearInterval(timer);
}
