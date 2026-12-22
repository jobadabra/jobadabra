// A Send the site itself refused, naming what it still needs (A169): the job is a form with questions again, so the person answers and presses Send once more. Nothing here presses.
// Why (owner, 22 Dec 2026, through 27, "Yes, build it (Recommended)"): "Was it sent?" asked the person what the page had already said. Only the page's own refusal naming a field counts, never a timeout or a guess; the press stays used and Full
// automation never presses again (mode 'fill' here, and the reserved attempt stays).
import {UNKNOWN} from './after-send.js';

const LET_GO = new Set(['stopped', 'cancelled']);
const QUESTION = 'incomplete_or_uncertain';   // words-ok: our own hand-off reason id, not page knowledge
const names = list => (Array.isArray(list) ? list : []).map(each => String(each || '').trim().slice(0, 120)).filter(Boolean).slice(0, 5);

/** Whether this hand-over is the page's refusal of a press, with the fields named. */
export const namedRefusal = (state, {reason, afterPress, missing}) => reason === UNKNOWN && afterPress === 'form' && names(missing).length > 0
  && !LET_GO.has(state.reason) && state.state !== 'receipt_confirmed' && !state.cloudAt;

/** The run after that refusal. `attempt`: the used one, kept so a later confirmation of it is still accepted. */
export const refusedState = (state, {missing, attempt, at, realAt}) => ({...state, state: 'needs_user_handoff', manualOverride: true, reason: QUESTION, handoffAt: at, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: '',
  attempt: '', submittedAt: 0, humanSubmittedAt: 0, humanPressAt: 0, unsurePress: false, afterPress: '', afterAt: 0, refusedPress: attempt, refusedAt: realAt, afterMissing: names(missing)});

/** A run still waiting on that refusal's answers. */
export const waitsAfterRefusal = state => !!state.refusedPress && !state.attempt && !!state.manualOverride && state.reason === QUESTION;
