// The one step of an application at work, with the facts it is read from: every screen that names what an application needs asks here (Applying's Needs you and Ready to send, the Jobs list and board),
// so two screens cannot say different things about one job.
// Why (A55, 21 Dec 2026, seen live in 0.9.78, via coordinator 27): Jobs said "Waits for your Submit · 3 answers needed", from the check made before the application, while Applying said "Nothing was
// kept, so it starts from an empty form". Pure apart from the window's own reports; nothing here presses or sends. Guard: desktop/integration/app/screen-one-state.test.js.
import {rowSession} from '../job-row-session.js';
import {lineOf, nextStep, readyStep} from '../next-step.js';
import {sending} from '../ready-sending.js';
import {formCounts} from '../session-summary.js';
import {chromePaused} from '../session-state.js';
import {draftsOf} from './drafts-seen.js';
import {pageClosed} from './held-pages.js';
import {shared} from './shared.js';

// What the window knows of each form, handed in by session-needs.js, which keeps it: importing it here would close a cycle through every screen (arch check).
let known = {formGone: () => false, formReady: () => false, formShown: () => false, reviewStates: new Map()};
/** Called once by pages/session-needs.js with {formGone, formReady, formShown, reviewStates}. */
export const wireSteps = parts => { known = parts; };

/** What nextStep reads beside the session: its tab, its form's own count of what is left, and whether its held page is known to be closed. */
export function factsOf(entry) {
  const form = known.reviewStates.get(entry.id) || null, counts = formCounts(form);
  return {gone: known.formGone(entry), paused: chromePaused(entry, shared.formsOpen), ready: known.formReady(entry), left: counts.hasForm ? counts.left : 0, form, closed: pageClosed(entry), drafts: draftsOf(entry.id)};
}
/** The step [name, values] of `entry` at its pipeline `stage` (renderer/pipeline-stage.js): 'needs' and 'ready' have one, any other stage is the app's own work: null. */
export const stepAt = (entry, stage) => (stage === 'needs' ? nextStep(entry, factsOf(entry))
  : stage === 'ready' ? readyStep(entry, {sending: sending(entry.id), form: known.reviewStates.get(entry.id), closed: pageClosed(entry), drafts: draftsOf(entry.id)}) : null);

/**
 * A job's application at work for its Jobs row and board card: rowSession's {stage, label, tone, ready} plus its `step` and that step's `line`, or null. `entry`: the job's session; `starting`: its Apply press is still being queued.
 * `follows`: whether the row takes its line and button from it. Why (A56, 21 Dec 2026): a job at Applying carries the status "applied", so its row skipped its own open session and asked "Was it sent?"
 * about a form that was never reached. A job already applied to keeps its own row.
 */
export function workOf(job, entry, {starting = false} = {}) {
  const facts = entry ? factsOf(entry) : null, work = rowSession(entry, {starting, gone: known.formGone, formReady: !!facts?.ready, paused: !!facts?.paused, formShown: !!entry && known.formShown(entry)}), step = work && entry ? stepAt(entry, work.stage) : null;
  return work && {...work, step, line: step ? lineOf(step) : '', follows: job.status !== 'applied' || (job.stage === 'Applying' && work.stage !== 'sent')};
}
