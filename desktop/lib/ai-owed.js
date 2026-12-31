// What a search cut off by a stopped AI is still owed: the scores for the jobs it found, made once the AI is back, by the scoring queue only (it starts no search and re-scores nothing).
// Why (31 Dec 2026, AI-stop walkthrough): 90 s after signing in again nothing had run and the found jobs stayed unscored until the next search.
// Kept in settings.aiOwed {max, send, tries, expired} so a quit in between loses nothing. Guard: test/unit/main/ai-owed.test.js.
import {aiStop} from '../renderer/ai-stop.js';
import {PAUSE_HOLD_MS} from './ai-paused.js';

export const MAX_TRIES = 3;   // never a loop: an AI whose small calls work while scoring stops is tried this often per owed search
export const CHECK_MS = 15000;

/** A search or scoring run ended: one the AI cut off is owed `max` scores; one that finished, or that the person stopped, owes nothing.
 * A run that failed otherwise (killed by a quit) leaves what is owed. `search`: a new search, so a new debt with its own tries; a scoring run goes on with the kept one. */
export function settleOwed(storage, run, {max, send = false, search = false}) {
  if (!run) return;
  const kept = storage.settings().aiOwed;
  if (aiStop(run) && !run.stopped && max > 0) storage.saveSettings({aiOwed: {max, send, tries: (!search && kept?.tries) || 0, expired: !search && !!kept?.expired}});
  else if (kept && (run.ok || run.stopped)) storage.saveSettings({aiOwed: null});
}

/**
 * Whether the owed scores should start now -> the record to start with, or null. The AI is back when its "AI paused" mark is gone (Try again, another AI, a new key,
 * an answer). A mark older than its hold (a plan limit that has reset, which nothing announces) gets one try of its own.
 */
export function owedNow(settings, {now = Date.now(), ready = true, busy = false} = {}) {
  const owed = settings?.aiOwed;
  if (!owed || !ready || busy || owed.tries >= MAX_TRIES) return null;
  const tries = owed.tries + 1;
  if (!settings.aiPaused) return {...owed, tries};
  return !owed.expired && now - Date.parse(settings.aiPaused.at) >= PAUSE_HOLD_MS ? {...owed, tries, expired: true} : null;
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
