// Which background forms take one of the hidden browser's slots (MAX_BACKGROUND_SESSIONS): the cap is about pages the browser holds, not rows.
// Why (owner's tester, 18 Dec 2026, via coordinator 27): 10 handed-over forms whose page was already closed (a CAPTCHA, the app updated) kept every slot, so no new job could start.
// A form the app still works on (queued, preflight, filling) always takes one; a form that waits for the person takes one only while its page is open. Its row, kept form and Fill it again stay.
// Guard: test/unit/main/background-slots.test.js.
import {HANDOFF} from './background-apply-words.js';

export const WITH_PERSON = new Set([...HANDOFF, 'ready_for_review']);   // the app does nothing more to these: the form waits for the person
export const MAX_BACKGROUND_SESSIONS = 10;

/**
 * The refusal words when `jobs` would not fit, or ''. `open`: the background rows with no outcome; `stateOf(item)`: its state;
 * `pagesOf(ids)`: the ids holding a page (a Set); when it is missing or throws, every row counts, as before. `isOpen(job)`: the job already has a row (it takes no new slot).
 */
export async function roomRefusal({open, stateOf, pagesOf, jobs, isOpen, withPerson = WITH_PERSON, max = MAX_BACKGROUND_SESSIONS}) {
  const requested = jobs.filter(job => !isOpen(job)).length;
  if (!requested) return '';
  const waiting = open.filter(item => withPerson.has(stateOf(item))).map(item => item.id);
  const pages = waiting.length && pagesOf ? await pagesOf(waiting).catch(() => null) : new Set();
  const held = open.filter(item => !withPerson.has(stateOf(item)) || !pages || pages.has(item.id)).length;
  const available = Math.max(0, max - held);
  if (requested <= available) return '';
  if (available) return `Available background slots: ${available}. Selected jobs that need a slot: ${requested}. Choose fewer jobs or use Standard automation in Chrome.`;
  return `At most ${max} background forms can stay open. Finish or cancel one first.`;
}
