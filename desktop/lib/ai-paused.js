// Keeps "the AI is paused" from the run that stopped until an AI answers again: settings.aiPaused {engine, reason, at}, drawn as one line on Jobs and Focus (renderer/jobs-notices.js).
// Set and cleared by every engine command's own result (lib/pipeline-run.js), and cleared by a good answer to the app's own calls with that AI (lib/ai/refusals.js).
// Switching to another AI hides it without a write: the line is drawn only for the AI in use. Guard: test/unit/main/ai-paused.test.js.
import {aiStop} from '../renderer/ai-stop.js';
import {ENGINE} from '../renderer/ai-engines.js';
import {onKeyVerdict, onPlanVerdict} from './ai/refusals.js';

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

/** One finished command's AI outcome ({engine, answered, stopped} or nothing): a stop is kept, a run whose AI answered clears it, a run that asked no AI changes nothing. */
export function notePaused(storage, ai, now = () => new Date().toISOString()) {
  if (!ai) return;
  const stop = aiStop({ai}), kept = storage.settings().aiPaused, at = now();
  const same = kept?.engine === stop?.engine && kept?.reason === stop?.reason, fresh = !(Date.parse(at) - Date.parse(kept?.at) > RESTAMP_MS);
  if (stop) { if (!same || !fresh) storage.saveSettings({aiPaused: {...stop, at}}); }
  else if (kept && ai.answered > 0 && !ai.stopped) storage.saveSettings({aiPaused: null});
}

let stopLast = () => {};
/** Clears the line when the app's own call with that AI gets a good answer. One watcher per process; returns the stop function. */
export function watchPaused(getStorage) {
  stopLast();
  const clear = is => { const storage = getStorage(), kept = storage?.settings().aiPaused; if (kept && is(kept.engine)) storage.saveSettings({aiPaused: null}); };
  const stops = [onKeyVerdict(({engine, ok}) => { if (ok) clear(id => id === engine); }),
    onPlanVerdict(({family, ok}) => { if (ok) clear(id => !!ENGINE[id]?.program && ENGINE[id].family === family); })];
  stopLast = () => stops.forEach(stop => stop());
  return stopLast;
}
