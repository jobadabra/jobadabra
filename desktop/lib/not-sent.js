// The person's "No, it wasn't" (sent) about a pressed application: the press is settled, the application is not over. Its run keeps its session and answers and goes on by the person's Continue. Pure.
// Why (A325, 24 Dec 2026, seen live on 0.9.110): the answer ended the session and deleted its kept form, so a form of ten answers was "Not started" again. Owner, 21 Dec 2026: "We never want to reset a sessions. We just want to continue/resume until we get it done."
// Invariants: nothing here fills or presses; the run is Background from here on, so only the person sends it again (lib/background-apply-store.js reserve refuses the job for good as well);
//   it waits for their Continue, also after a restart (lib/background-continue.js noPress). Guard: test/guards/safety/pressed-unsure.test.js.
import {noPress} from './background-continue.js';

const NOT_SENT = 'not_sent';   // words-ok: our own hand-off reason id
// What the settled press left on the run: with it, every screen and check would still read a press that waits for an answer. The press itself stays in the store's events (lib/background-press-events.js) and as `notSentPressAt`.
const PRESS = {attempt: '', siteAttempt: '', submittedAt: 0, humanSubmittedAt: 0, humanPressAt: 0, afterPress: '', afterAt: 0, unsurePress: false, pressShown: false, sendWaits: false, cloudAt: 0, heldWas: ''};

/** The run after the person's "No" at `at`; `now`: the store's clock; `presses`: the ids of the reserved presses that answer settles (lib/background-press-events.js). */
export const notSentRun = (state, {at, now, presses}) => ({...state, ...PRESS, state: 'needs_user_handoff', manualOverride: true, handoffAt: now, reason: NOT_SENT, notSentAt: at,   // words-ok: our own state id
  settledPresses: [...new Set(presses.filter(Boolean))], notSentPressAt: state.submittedAt || state.humanPressAt || 0, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''});
const settled = state => (Array.isArray(state.settledPresses) ? state.settledPresses : []);
/** Whether every press the job has reserved (`presses`, their ids) is settled by the person's "No" on this run; true when there is none. */
export const settles = (state, presses) => presses.every(id => !!id && settled(state).includes(id));
/** Whether no press of this run waits for an answer: none was made, or the person said it was not sent and the app noted the presses that settles. Their word alone, with none noted, settles nothing here. */
export const pressSettled = state => (settled(state).length ? noPress({...state, notSentAt: 0}) : noPress(state) && state.reason !== NOT_SENT);
