// Flow health of Apply to jobs… ("batch"): one start and one end per batch, read from the answer the window gets (lib/apply.js start, lib/apply-check-first.js confirm). What each application does next is lib/apply-flow-watch.js.
// Why (12 Dec 2026, owner: "any ability to detect inconsistent/unexpected behaviour of our app... even without the users reporting it to us?"): a batch that started nothing said so only in that person's dialog.
// Plan: jobadabra-web docs/superpowers/plans/2026-12-12-flow-health.md (10).
// What counts: worked = at least one application started. A batch held for its form check is the person's turn; their answer is a batch of its own (route "checked"). Nothing left to start (not eligible, already open, moved on, no job picked) is no fault.
// Invariants: the answer is passed on as it is; only a code and a count leave, never a job, a company or an error's text.
// Guard: test/unit/main/batch-flow.test.js.
import {featureUsed} from './feature-steps.js';
import {startAttempt, trackFlow} from './flow-health.js';
import {NO_CHROME} from './apply.js';

// Why one job of a batch that started nothing is a failure, or ''. A row says its own cause in `fault` (not-read: lib/apply-check-first.js, not-saved: lib/background-apply-controller.js), because "skipped" also means
// not eligible or busy; "failed" without one is a kit that could not be made (lib/apply.js draftMissing). (Gitar on #4632)
const faultOf = item => item.fault || (item.status === 'failed' ? 'not-prepared' : '');
const HOW = {chrome: 'extension', agents: 'claude'};   // PostHog's words for how, as a single Apply says them; any other route is the hidden browser
/** A batch's answer -> {ok, code, handoff} for trackFlow. `code` on the answer is the app's own (BACKGROUND_BROWSER_MISSING). */
export function batchEnding(answer) {
  if (answer?.check) return {ok: false, code: 'form-check', handoff: true};
  if (answer?.ok) return {ok: true};
  if (answer?.code === 'BACKGROUND_BROWSER_MISSING') return {ok: false, code: 'no-browser', handoff: true};   // the window offers its download
  if (answer?.error === NO_CHROME) return {ok: false, code: 'no-browser'};
  const fault = (answer?.outcomes || []).map(faultOf).find(Boolean);
  return fault ? {ok: false, code: fault} : {ok: false, code: 'none-to-start', handoff: true};
}

/** Runs one batch (`work()` gives its answer, passed on) and reports how it ended. `track` is PostHog's (lib/analytics.js). `route`: chrome, fill, auto, agents (Claude sessions), or checked (the answer to a form check). A batch that started also counts as one apply_started in PostHog, as a single Apply does. */
export async function trackBatch(route, track, work) {
  const answer = await trackFlow('batch', route, attempt => { attempt.step(route === 'checked' ? 'start' : 'prepare'); return work(); }, batchEnding);
  // Why (21 Dec 2026, A57): a job the store did not take no longer ends the batch, so the batch reads as worked; that job's own application never ran, and says so itself.
  if (answer?.ok) for (const item of answer.outcomes || []) if (item.fault === 'not-saved') { const attempt = startAttempt('background', route); attempt.step('queue'); attempt.end('failed', 'not-saved'); }
  if (answer?.ok && !answer.check) featureUsed('batch');
  if (answer?.ok && !answer.check) track('apply_started', {how: HOW[route] || 'background', batch: true, jobs: (answer.outcomes || []).filter(item => item.status === 'started').length || answer.jobs?.length || answer.sessions || 0});
  return answer;
}
