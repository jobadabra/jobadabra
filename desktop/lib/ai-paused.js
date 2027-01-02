// Keeps "the AI is paused" from the run that stopped until an AI answers again: settings.aiPaused {engine, reason, at}, drawn as one line on Jobs and Focus (renderer/jobs-notices.js).
// Set by every engine command's own result and by its stop line as it streams (lib/pipeline-run.js), by any app AI call's final stop (lib/ai/contract.js stopHeard, watched here),
// and by the page-kind route (lib/server-pages.js). Cleared by a good answer with that AI (lib/ai/refusals.js), and by saving or switching the AI, or Try again (lib/setup-handlers.js).
// Switching to another AI hides it without a write: the line is drawn only for the AI in use. Guard: test/unit/main/ai-paused.test.js.
import {aiStop} from '../renderer/ai-stop.js';
import {ENGINE} from '../renderer/ai-engines.js';
import {onKeyVerdict, onPlanVerdict, onStopHeard, planHeard} from './ai/refusals.js';
import {stopOf} from './ai/stop-of.js';

/** notePaused for a command that just ended: a mark that cannot be saved is logged, and never turns a finished run into a failed one. */
export function notePausedSafely(storage, ai, log) {
  try { notePaused(storage, ai); } catch (error) { log('ai', `the paused AI was not saved: ${error.message}`); }
}

// Why (17 Dec 2026, the owner's bug via coordinator 27: a fill and a batch started with the Gemini key over its quota, and nothing said so before they ran):
// a start reads the kept stop for the AI in use and refuses with its words. It holds for an hour after the last stop: a quota that reset or credit topped up
// is then tried by one call, which keeps the stop again if it still fails. A held stop does not stamp itself again, so pressing Fill never extends the hour.
export const PAUSE_HOLD_MS = 60 * 60 * 1000;
const RESTAMP_MS = 5 * 60 * 1000;
// A refused key never holds a start (lib/ai-needed.js: that verdict can be stale, e2e #4569, 9 Dec 2026; the apply journeys run on a test key a provider refuses): the line says it,
// and the next call tells again. A key with no credit or over its quota, or a plan signed out, holds.
const NOT_HELD = new Set(['refused']);
/** The kept stop of `engine` while it holds -> {engine, reason, at}, or null (another AI, none kept, a refused key, or older than the hold). */
export function pausedNow(settings, engine, now = Date.now()) {
  const kept = settings?.aiPaused;
  return kept && engine && kept.engine === engine && !NOT_HELD.has(kept.reason) && now - Date.parse(kept.at) < PAUSE_HOLD_MS ? kept : null;
}

// A run's own verdict on a plan reaches the plan's record too (lib/plan-health.js), so Settings offers Sign in. Why (3 Jan 2027, Sentry APP-7X): only the app's
// own calls told it, so after a search's stop the card could still say "ready". It lasts until that AI answers or Verify succeeds, not the hour of the hold.
function tellPlanOf(ai, stop) {
  const {program, family} = ENGINE[stop?.engine || ai.engine] || {};
  if (!program) return;
  if (stop?.reason === 'signedOut') planHeard(family, {kind: 'signed-out'});
  else if (!stop && ai.answered > 0 && !ai.stopped) planHeard(family, null);
}

/** One finished command's AI outcome ({engine, answered, stopped} or nothing): a stop is kept, a run whose AI answered clears it, a run that asked no AI changes nothing. */
export function notePaused(storage, ai, now = () => new Date().toISOString()) {
  if (!ai) return;
  const stop = aiStop({ai});
  tellPlanOf(ai, stop);
  const kept = storage.settings().aiPaused, at = now();
  const same = kept?.engine === stop?.engine && kept?.reason === stop?.reason, fresh = !(Date.parse(at) - Date.parse(kept?.at) > RESTAMP_MS);
  if (stop) { if (!same || !fresh) storage.saveSettings({aiPaused: {...stop, at}}); if (!same) tellNew(stop); }
  else if (kept && ai.answered > 0 && !ai.stopped) storage.saveSettings({aiPaused: null});
}

// A new stop (another AI or reason than the one kept, or none kept): told once, so the window says it once per stop, not per call (lib/app-allowance.js).
let tellNew = () => {};

let stopLast = () => {};
/** Keeps a final stop heard from any of the app's own AI calls (lib/ai/contract.js), and clears the line when a call with that AI gets a good answer.
 * onNew(stop): a new stop was kept ({engine, reason}). One watcher per process; returns the stop function. */
export function watchPaused(getStorage, {onNew = () => {}, log = () => {}} = {}) {
  stopLast();
  tellNew = stop => { try { onNew(stop); } catch (error) { log('ai', `the AI stop was not told: ${error.message}`); } };
  const clear = is => { const storage = getStorage(), kept = storage?.settings().aiPaused; if (kept && is(kept.engine)) storage.saveSettings({aiPaused: null}); };
  const heard = ({engine, error}) => { const stopped = stopOf(error), storage = getStorage(); if (stopped && storage) notePausedSafely(storage, {engine, answered: 0, stopped}, log); };
  const stops = [onKeyVerdict(({engine, ok}) => { if (ok) clear(id => id === engine); }), onStopHeard(heard),
    onPlanVerdict(({family, ok}) => { if (ok) clear(id => !!ENGINE[id]?.program && ENGINE[id].family === family); })];
  stopLast = () => { stops.forEach(stop => stop()); tellNew = () => {}; };
  return stopLast;
}
