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

/** One finished command's AI outcome ({engine, answered, stopped} or nothing): a stop is kept, a run whose AI answered clears it, a run that asked no AI changes nothing. */
export function notePaused(storage, ai, now = () => new Date().toISOString()) {
  if (!ai) return;
  const stop = aiStop({ai}), kept = storage.settings().aiPaused;
  if (stop) { if (kept?.engine !== stop.engine || kept?.reason !== stop.reason) storage.saveSettings({aiPaused: {...stop, at: now()}}); }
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
