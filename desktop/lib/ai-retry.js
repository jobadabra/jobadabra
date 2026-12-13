// When the app asks a busy AI again by itself: the day's insight, 15, 30 then 60 minutes later, at most 3 times a UTC day (owner, 14 Dec 2026: a rate limit on an automatic step retries by itself and says when).
// Only a truly busy AI (429, overloaded): a limit that resets tomorrow, a refused key or a spent plan is never asked again in minutes. Pure. Guard: test/unit/main/ai-retry.test.js.
import {AI_BUSY, isSpendingLimit} from '../renderer/run-warnings.js';

export const WAITS_MIN = [15, 30, 60];
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);

/** The next automatic try of a run that just ended ({ok, stopped}, its log) -> {at (ISO), day, tries} to keep in settings.insightRetry, or null: it worked, it was stopped, it is no busy AI, or the day's tries are used. */
export function nextTry({ok, stopped} = {}, log = [], before = null, now = Date.now()) {
  if (ok || stopped || log.some(line => isSpendingLimit(line)) || !log.some(line => AI_BUSY.test(line))) return null;
  const tries = before?.day === dayOf(now) ? before.tries : 0;
  const at = now + WAITS_MIN[tries] * 60000;
  return tries < WAITS_MIN.length && dayOf(at) === dayOf(now) ? {at: new Date(at).toISOString(), day: dayOf(now), tries: tries + 1} : null;
}
/** Whether a kept try is due now: its time came, on the day it was made for. */
export const retryDue = (retry, now = Date.now()) => !!retry?.at && retry.day === dayOf(now) && Date.parse(retry.at) <= now;
/** A kept try that is being made, or over: no longer due, with the day's count kept. null stays null. */
export const taken = retry => (retry ? {...retry, at: null} : null);
