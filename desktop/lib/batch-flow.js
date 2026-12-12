// Flow health of Apply to jobs… ("batch"): one start and one end per batch, read from the answer the window gets (lib/apply.js start, lib/apply-check-first.js confirm). What each application does next is lib/apply-flow-watch.js.
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a batch that started nothing said so only in that person's dialog.
// Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (10).
// What counts: worked = at least one application started. A batch held for its form check is the person's turn; their answer is a batch of its own (route "checked"). Nothing left to start (not eligible, already open, moved on, no job picked) is no fault.
// Invariants: the answer is passed on as it is; only a code and a count leave, never a job, a company or an error's text.
// Guard: test/unit/main/batch-flow.test.js.
import {trackFlow} from './flow-health.js';
import {NO_CHROME} from './apply.js';

const FAULT = {failed: 'not-prepared', skipped: 'not-read'};   // a job's status -> why the batch started nothing: its kit failed, or the form check could not read it
/** A batch's answer -> {ok, code, handoff} for trackFlow. `code` on the answer is the app's own (BACKGROUND_BROWSER_MISSING). */
export function batchEnding(answer) {
  if (answer?.check) return {ok: false, code: 'form-check', handoff: true};
  if (answer?.ok) return {ok: true};
  if (answer?.code === 'BACKGROUND_BROWSER_MISSING') return {ok: false, code: 'no-browser', handoff: true};   // the window offers its download
  if (answer?.error === NO_CHROME) return {ok: false, code: 'no-browser'};
  const statuses = (answer?.outcomes || []).map(item => item.status), fault = Object.keys(FAULT).find(status => statuses.includes(status));
  return fault ? {ok: false, code: FAULT[fault]} : {ok: false, code: 'none-to-start', handoff: true};
}

/** Runs one batch (`work()` gives its answer, passed on) and reports how it ended. `track` is PostHog's (lib/analytics.js). `route`: chrome, fill, auto, or checked (the answer to a form check). A batch that started also counts as one apply_started in PostHog, as a single Apply does. */
export async function trackBatch(route, track, work) {
  const answer = await trackFlow('batch', route, attempt => { attempt.step(route === 'checked' ? 'start' : 'prepare'); return work(); }, batchEnding);
  if (answer?.ok && !answer.check) track('apply_started', {how: route === 'chrome' ? 'extension' : 'background', batch: true, jobs: (answer.outcomes || []).filter(item => item.status === 'started').length || answer.jobs?.length || 0});
  return answer;
}
