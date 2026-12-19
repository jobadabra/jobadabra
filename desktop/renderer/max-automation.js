// The highest automation a job may run at, kept on the job for good (plan 1/3 of the per-job limit; owner, 19 Dec 2026: "Yes, as written", "Yes, with these changes").
// 'full' (Full automation may send it) or 'background' (it is filled, and the person presses Submit). A captcha the person must solve, or a sign-in wall, seen on its form
// by the check or during a fill sets 'background' at that moment and it never goes back; a frame that "may need a check" or a passive check that clears itself does not.
// A job runs at the lower of the batch's pick and its own limit. Kept in the job's stored check text (lib/apply-readiness.js save, lib/background-apply-store.js queue/manual),
// one copy that the Jobs rows already carry. Pure, no I/O. Guard: test/guards/safety/max-automation.test.js.

export const FULL = 'full', BACKGROUND = 'background';

/** What one form check says about the limit: 'background' for a bot check covering the page (the AI saw it) or a sign-in wall, else 'full'. Not judged = not lowered. */
export const maxOfRead = read => (read?.captcha === true && read.why !== 'check') || read?.login === true ? BACKGROUND : FULL;

/** What a fill's hand-over reason says: 'background' for a CAPTCHA or a sign-in wall met during it (lib/background-apply-store.js manual), else null (nothing learned). */
export const maxOfReason = reason => (String(reason || '').startsWith('captcha_') || reason === 'sign_in_required' ? BACKGROUND : null);   // words-ok: our own hand-off reason ids, not page knowledge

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

/** The stored check text with the limit `max` kept on it: 'background' is added (an empty or unreadable text becomes just the limit); 'full' changes nothing. Never throws. */
export function withMax(text, max) {
  if (max !== BACKGROUND) return String(text || '');
  let found = {};
  try { found = JSON.parse(String(text || '')) || {}; } catch { found = {}; }
  return JSON.stringify({...(found && typeof found === 'object' ? found : {}), maxAutomation: BACKGROUND});
}

/** The job's limit from what is known: a row's own field, its stored text, a fresh read. 'background' when any says so. */
export const maxOf = ({job = null, text = '', read = null} = {}) =>
  job?.maxAutomation === BACKGROUND || storedMax(text || job?.apply_readiness) === BACKGROUND || maxOfRead(read) === BACKGROUND ? BACKGROUND : FULL;

/** The mode a job runs at: the batch's pick ('auto' | 'fill' | 'check'), lowered to 'fill' when Full automation meets a 'background' job. Never raised. */
export const lowerMode = (pick, max) => (pick === 'auto' && max === BACKGROUND ? 'fill' : pick);
