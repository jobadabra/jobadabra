// Flow health of Tailor CV ("tailor") and of the job's own cover letter ("letter"): one start and one end each, with the step it stopped at (lib/kit-handlers.js, lib/job-letter-handlers.js).
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a failed tailoring was said only in that
// person's notification, and a letter that failed beside a good CV only in a few words of it. Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (6/8).
// Invariants: only a code leaves, never the error's text; the window's answer is passed on as it was. A missing AI or CV is the person's turn, not a failure.
// Guard: test/unit/main/tailor-flow.test.js.
import {failureOf} from './plan-failure.js';
import {trackFlow} from './flow-health.js';

const STATUS = {401: 'refused', 402: 'refused', 403: 'refused', 429: 'limit'};   // the person's own AI key, as lib/cv-import-at-upload.js tells it
const PERSONS_TURN = ['no-ai', 'no-cv'];

/** An AI call's or a file's error -> its reason code: the plan's own kind, the key's refusal, else "failed". */
export const errorReason = error => STATUS[error?.status] || failureOf(error) || 'failed';

/**
 * Runs `work(flow)` as one attempt at `name` ("tailor" | "letter") and passes its {ok, error?} on as it is. On its way it calls flow.step(name), and flow.why(code or error) before a
 * failing answer; flow.done() says the result is kept, so what follows it (the letter, the new score) is not part of this attempt.
 */
export function trackTailoring(name, route, work) {
  let code = '';
  const why = reason => { code = typeof reason === 'string' ? reason : errorReason(reason); };
  return trackFlow(name, route, attempt => work({step: step => attempt.step(step), why, done: (note = '') => attempt.end('ok', note)}),   // note: 'template-<code>' when the CV came from the template
    answer => ({ok: !!answer?.ok, code: code || 'failed', handoff: PERSONS_TURN.includes(code)}));
}
