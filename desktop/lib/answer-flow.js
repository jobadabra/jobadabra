// Flow health of the person's answer into a form ("answer"): Use on a question (route use) and Continue filling with typed answers (route held). It ends ok only when the page took the answer and holds it afterwards.
// Why (22 Dec 2026, A122, 21 Dec 2026, A114: a refused "Use" left the answer out of the form and nobody but the person knew): the refusal was a toast in the window and a line in the app's log.
// What counts: failed = the page did not take (refused, or a held answer's way of it) or the call failed. A page that is gone or not held (the caller fills again from its kept copy) is a handoff, never a failure. Only a fixed code and seconds leave: never a question, an answer or a job.
// Invariants: the answer is passed on as it is and a throw goes on; nothing here writes into a page.
// Guard: test/unit/main/answer-flow.test.js.
import {trackFlow} from './flow-health.js';

/** `waitForFill` gives review.js's word for a Use: filled, unavailable (no tab or extension to ask), or anything else (the page did not take it). */
export const trackUse = work => trackFlow('answer', 'use', async attempt => { attempt.step('save'); return work(); },
  outcome => (outcome === 'filled' ? {ok: true} : outcome === 'unavailable' ? {handoff: true, code: 'unavailable'} : {ok: false, code: 'refused'}));

// Which way the first field refused (A256): the page had no such field, its menu was never clicked, or it did not hold the answer.
const refusal = field => (field.found === false ? 'not-found' : field.armed ? 'menu-armed' : field.found ? 'not-taken' : 'refused');

/** `work` gives lib/held-answer.js's answer {ok, gone, written: [{ok, found, armed}]}: ok is taken, gone is a handoff (the form is filled again), a field that took none is refused (with which way), anything else a failure. */
export const trackHeld = work => trackFlow('answer', 'held', async attempt => { attempt.step('save'); return work(); },
  result => (result?.ok ? {ok: true} : result?.gone ? {handoff: true, code: 'gone'} : {ok: false, code: (result?.written || []).some(each => !each?.ok) ? refusal((result.written.find(each => !each?.ok)) || {}) : 'failed'}));
