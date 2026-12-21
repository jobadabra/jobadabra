// A kept form whose Submit has no known result comes back after a restart, filled and still saying so (A85). Nothing here ever presses Submit.
// Why (owner, 21 Dec 2026, live: "The session state got lost… with no option to solve the captcha anymore"): a press that met a site check left a whole kept copy that no restart reopened.
// The run keeps its attempt and press time, carries `unsurePress` while it is filled again (renderer/ready-groups.js pressedUnsure), and every end of it is "check whether it went through" again.
import {reopenedNow} from './background-continue.js';

const UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason id, not page knowledge
const MODES = new Set(['fill', 'auto']);
const TRIES = 2;   // as background-continue.js: a page that will not stay open is the person's after two reopenings in ten minutes

const REFILLING = new Set(['queued', 'preflight', 'filling']);   // the reload itself, cut off by one more restart
const heldUnsure = state => state.state === 'needs_user_handoff' && state.reason === UNKNOWN || !!state.unsurePress && REFILLING.has(state.state);

/** Pure: whether this run, a press with no known result, may be opened again at `now`. The person's "It was not sent", a press on our servers and a page that moved on (the job sits in Sent, A63) are not this. */
export const unsureComesBack = (state, {now}) => !!state && heldUnsure(state) && MODES.has(state.mode)
  && !state.cloudAt && !state.notSentAt && !state.receiptAt && state.afterPress !== 'moved' && reopenedNow(state, now).length <= TRIES;

/** The reason a hand-over is saved with: a run filled again after an unknown press stays "check whether it went through", whatever ends it. */
export const handoffReason = (state, reason) => (state.unsurePress ? UNKNOWN : reason);
