// After a restart, a form whose Submit has no known result stays closed: it is not filled again until it is known that it was not sent (A128). One the site itself refused is known, so it comes back filled (A85). Nothing here ever presses Submit.
// Why (owner, 22 Dec 2026, after two such forms came back filled on 0.9.87 with "Form filled: a few things left for you" beside "Was it sent?"): "Let's make sure that we collect enough data/logs/evidences so that we can answer this
// question programtically, withouth relying on user". Until then a filled copy is one click on the site's own Submit away from a second application. Narrows "Reload with same answers (Recommended)" (owner, 21 Dec 2026, A85) to the refused ones.
// A version before this one filled it again: such a run carries `unsurePress`, and every end of it is "check whether it went through" again.
import {reopenedNow} from './background-continue.js';

const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const REFILLING = new Set(['queued', 'preflight', 'filling']);
const REFUSED = new Set(['refused', 'spam']);   // what the page said after the press (lib/after-send.js): the site did not take it
const MODES = new Set(['fill', 'auto']), TRIES = 2;   // as background-continue.js: a page that will not stay open is the person's after two reopenings in ten minutes

/** Pure: a run whose Submit has no known result, handed over already: it stays exactly as it is. */
export const staysUnsure = state => state.state === 'needs_user_handoff' && state.reason === UNKNOWN;   // words-ok: our own state id
/** Pure: whether this run, a press the site refused, may be opened again at `now`. The person's "It was not sent" and a press on our servers are not this. */
export const refusedComesBack = (state, {now}) => (staysUnsure(state) || refilledUnsure(state)) && REFUSED.has(state.afterPress) && MODES.has(state.mode)
  && !state.cloudAt && !state.notSentAt && !state.receiptAt && reopenedNow(state, now).length <= TRIES;
/** Pure: the run as it is kept once its page is gone: "the form is still open" was true of that page only, so what is left is the question. `unsurePress`: its press was counted already (lib/press-line.js). */
export const withoutPage = state => ({...state, unsurePress: true, afterPress: ''});
/** Pure: an earlier version was filling such a form again when the app closed: it goes back to "check whether it went through". */
export const refilledUnsure = state => !!state.unsurePress && REFILLING.has(state.state);

/** The reason a hand-over is saved with: a run filled again after an unknown press stays "check whether it went through", whatever ends it. */
export const handoffReason = (state, reason) => (state.unsurePress ? UNKNOWN : reason);
