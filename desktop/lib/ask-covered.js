// A question a saved answer covers is asked once more after a restart, instead of staying open (app-core/src/kept-open.js openAgain).
// Why (A161, 22 Dec 2026, met live on 0.9.89 and 0.9.93): the AI once left such a question empty, the restored form kept it open, and only a new saved line asked it again, so the answer the person
// had saved was never used. "Covered" is the AI's own verdict (lib/question-verdicts.js `covered_by`), never a match of words here. Once a run: a question left empty again costs no more calls.
import {keyOf} from '../renderer/question-filter.js';

const asked = new WeakMap();

/** -> (label, job's address) => true the first time in this run that a covered question of that job comes back open. */
export const createAskCovered = storage => (label, url = '') => {
  if (!storage.settings?.()?.questionVerdicts?.[keyOf(label)]?.covered_by) return false;
  const seen = asked.get(storage) || new Set(), key = `${String(url).split('#')[0]}\n${keyOf(label)}`;
  asked.set(storage, seen);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
};
