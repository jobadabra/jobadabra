// States that cannot be, judged in the main process where the facts live: a Send the page did not take, and a form with answers that nothing kept. Each judge reads one saved state and says which rule it breaks; it changes nothing.
// Why (21 Dec 2026, owner: "detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app"; 22 Dec 2026, A128, owner: the app must collect enough evidence "to answer this question programatically,
// without relying on user" whether a Send arrived): docs/superpowers/specs/2026-12-21-catch-problems-first.md, section 2, checks 7 and 8.
// Invariants:
//   - pure: a state in, a code out ('' when no rule is broken); no I/O, no clock of its own;
//   - only the app's own words and whole numbers come out (renderer/state-checks.js CHECKS lists the codes); never a job, an answer or a page's text;
//   - against false alarms: a Send is judged only by a read of its form made within a minute of the press (an older read says what the page was long after); a form with nothing filled in it is no loss.
// Called by lib/background-apply-controller.js (a hand-over and the keeper's `missing`) and lib/kept-forms-keeper.js (a read of a held tab); both only report, neither changes what it was doing. Guard: test/unit/main/state-checks.test.js.
import {UNKNOWN} from './after-send.js';

/** How long after a press a read of its page still says what the press did. */
export const READ_WITHIN_MS = 60_000;
const REFUSED = {form: 'form-open', refused: 'refused', spam: 'spam'};   // after-send.js's words for a form that is still there after Send, and what the page said

/**
 * A65: after a Submit press with no confirmation the page's own form reports more left than before. `state`: the saved state of the hand-over (`reason`, `afterPress`, `afterAt` the time of that read,
 * `submittedAt` or `humanPressAt` the press). -> 'form-open' (the form is still open with questions), 'refused' (the page said no), 'spam' (it took it for spam), or '' for anything else, a page that went on included.
 */
export function sendRefused(state) {
  if (state?.reason !== UNKNOWN) return '';
  const code = REFUSED[state.afterPress];
  const pressed = state.humanPressAt || state.submittedAt || 0, read = state.afterAt || 0;
  if (!code || !pressed || !read || read < pressed || read - pressed > READ_WITHIN_MS) return '';
  return code;
}

/**
 * A58: a form that reached its answers is handed over or its computer goes away, and no copy of it was kept. `reached`: the application got as far as answers in the page (Ready to send, or a fill with progress);
 * `read`: whether its held tab was read (false: no tab, no answer in time, a failure); `kept`: whether a kept form exists after this read (an earlier copy counts). A form with nothing filled in it is no loss.
 * -> 'unread' (its page could not be read), 'not-saved' (it was read and the copy was not written), or ''.
 */
export function keptMissing({reached, read, kept}) {
  if (!reached || kept) return '';
  return read ? 'not-saved' : 'unread';
}
