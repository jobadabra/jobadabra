// The highest automation a job may run at, kept on the job for good (plan 1/3 of the per-job limit; owner, 19 Dec 2026: "Yes, as written", "Yes, with these changes").
// 'full' (Full automation may send it) or 'background' (it is filled, and the person presses Submit). A captcha the person must solve, or a sign-in wall, seen on its form
// by the check or during a fill sets 'background' at that moment; a frame that "may need a check" or a passive check that clears itself does not.
// Only a new look at the form that finds no check lifts a captcha's limit (owner, 24 Dec 2026; lib/lift-limit.js), so the cause is kept beside it (`maxWhy`); a sign-in wall, or a cause nobody kept, stays for good.
// A job runs at the lower of the batch's pick and its own limit. Kept in the job's stored check text (lib/apply-readiness.js save, lib/background-apply-store.js queue/manual),
// one copy that the Jobs rows already carry. Pure, no I/O. Guard: test/guards/safety/max-automation.test.js.

export const FULL = 'full', BACKGROUND = 'background';
export const CAPTCHA = 'captcha', WALL = 'login';   // words-ok: our own ids of what set the limit
export const LOOK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;   // a limited form is looked at again this long after the last look

/** What one form check says about the limit: 'background' for a bot check covering the page (the AI saw it) or a sign-in wall, else 'full'. Not judged = not lowered. */
export const maxOfRead = read => (read?.captcha === true && read.why !== 'check') || read?.login === true ? BACKGROUND : FULL;

/** What a fill's hand-over reason says: 'background' for a CAPTCHA or a sign-in wall met during it (lib/background-apply-store.js manual), else null (nothing learned). */
export const maxOfReason = reason => (String(reason || '').startsWith('captcha_') || reason === 'sign_in_required' ? BACKGROUND : null);   // words-ok: our own hand-off reason ids, not page knowledge

/** The cause a form check or a hand-over reason gives its limit: CAPTCHA, WALL, or '' when it sets none. */
export const whyOfRead = read => (read?.login === true ? WALL : maxOfRead(read) === BACKGROUND ? CAPTCHA : '');
export const whyOfHandoff = reason => (reason === 'sign_in_required' ? WALL : maxOfReason(reason) === BACKGROUND ? CAPTCHA : '');   // words-ok: our own hand-off reason id

/** Whether a stored text is there but cannot be read (cut off, or not our JSON), so what it said about the limit is unknown. An empty text is readable: nothing was ever kept. */
export function unreadable(text) {
  if (!String(text || '').trim()) return false;
  try { const found = JSON.parse(String(text)); return !found || typeof found !== 'object'; } catch { return true; }
}

/**
 * The limit kept in a job's stored check text (its `apply_readiness`), whatever posting date or version the text has: 'background' once set, else 'full'. Never throws.
 * Why (19 Dec 2026, coordinator 27 on #4966): a text or a value that cannot be read is 'background', never "no limit": the job waits for the person's Submit.
 */
export function storedMax(text) {
  if (unreadable(text)) return BACKGROUND;
  const kept = String(text || '').trim() ? JSON.parse(String(text)).maxAutomation : undefined;
  return kept === undefined || kept === FULL ? FULL : BACKGROUND;
}

const parsed = text => { try { const found = JSON.parse(String(text || '')); return found && typeof found === 'object' ? found : {}; } catch { return {}; } };

/** The kept cause of a job's limit: CAPTCHA, WALL or '' (none kept). A text from before the cause was kept says it by its own check, when that one saw it. */
export function maxWhy(text) {
  const found = parsed(text);
  return storedMax(text) !== BACKGROUND ? '' : found.maxWhy ?? whyOfRead(found.read);
}

/**
 * The stored check text with the limit `max` kept on it: 'background' is added (an empty or unreadable text becomes just the limit); 'full' changes nothing. Never throws.
 * `why`: what set it. A sign-in wall stays the cause whatever comes later, and a limit whose cause was not known never gets a captcha's.
 */
export function withMax(text, max, why = undefined) {
  if (max !== BACKGROUND) return String(text || '');
  const had = storedMax(text) === BACKGROUND, old = had ? maxWhy(text) : why ?? '';
  return JSON.stringify({...parsed(text), maxAutomation: BACKGROUND, maxWhy: why === WALL ? WALL : old});
}

/** The stored text without its limit (lib/lift-limit.js only). */
export function withoutMax(text) {
  const {maxAutomation: _max, maxWhy: _why, maxLook: _look, ...rest} = parsed(text);
  return JSON.stringify(rest);
}

/** Whether a limited job's form is due a new look for a check: a captcha set the limit, and no look was taken in the last week. `now`: a time in ms. */
export const owesLook = (text, now) => maxWhy(text) === CAPTCHA && !(now - Date.parse(parsed(text).maxLook || '') < LOOK_AGAIN_MS);

/** A new check's text `next` over the stored one `old`: the limit, its cause and its last look stay; `read` may set a limit; `lookedAt` (ISO) is written when this check looked again. */
export function keepMax(next, old, read, lookedAt = '') {
  const had = storedMax(old) === BACKGROUND, sees = maxOfRead(read) === BACKGROUND;
  if (!had && !sees) return next;
  const kept = had ? withMax(JSON.stringify({maxAutomation: BACKGROUND, maxWhy: maxWhy(old)}), BACKGROUND, whyOfRead(read) || undefined) : withMax('', BACKGROUND, whyOfRead(read));
  const look = lookedAt || parsed(old).maxLook;
  return JSON.stringify({...parsed(next), ...parsed(kept), ...(look ? {maxLook: look} : {})});
}

/** The job's limit from what is known: a row's own field, its stored text, a fresh read. 'background' when any says so. */
export const maxOf = ({job = null, text = '', read = null} = {}) =>
  job?.maxAutomation === BACKGROUND || storedMax(text || job?.apply_readiness) === BACKGROUND || maxOfRead(read) === BACKGROUND ? BACKGROUND : FULL;

/** The mode a job runs at: the batch's pick ('auto' | 'fill' | 'check'), lowered to 'fill' when Full automation meets a 'background' job. Never raised. */
export const lowerMode = (pick, max) => (pick === 'auto' && max === BACKGROUND ? 'fill' : pick);
