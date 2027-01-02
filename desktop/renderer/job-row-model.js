import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// What one Jobs row (the list and the Board card) draws for a job: the parts that fit the job's state and where it came from. Pure, no DOM.
// Guarded by: test/unit/renderer/job-row-model.test.js (every filter's rows) and integration/app/screen-jobs-inbound.test.js (the tester's screen).
// Why (2 Nov 2026, owner: "why the jobs list are showing in such a broken state?", a Windows tester's Inbound list): a job you applied to, a
// rejection and a recruiter's reply all said "Not checked" and "Not scored" (words about a job still waiting for your decision), a rejection
// said a bare "Unclear", and a reply with no employer drew a red "!" logo. One place decides what a row draws; the renderers only draw it.
import {isInbound} from './origin.js';
import {SENT} from './jobs-view.js';

/** What a slot says when this job has nothing to put in it (owner, 2 Nov 2026: "for the content we're missing, we should add N/A"). */
export const NA = 'N/A';

// A candidate is a job you may still apply to: not applied, not dismissed, not in an application stage, and nobody wrote to you about it.
// Only a candidate has an apply read ("Not checked") and a fit it waits for ("Not scored"); the others have what happened to them.
const isCandidate = job => !isInbound(job) && !SENT.has(job.stage) && job.status !== 'applied' && job.status !== 'dismissed' && job.stage !== 'Dismissed' && job.stage !== 'Closed';

const NOT_APPLIED = new Set(['', 'Saved', 'Kit ready', 'Dismissed']);
/**
 * Whether a job's page offers Save and Dismiss: only a job not applied to yet, by the list's row AND by the application the page read from the store (`app`, null when it has none).
 * A dismissed job's stage may also be Closed (it was being applied to): its page keeps Save, the way back.
 * Why (3 Jan 2027, the Coordinator on a picture): a rejected job whose row still said New offered both.
 */
export const canKeep = (job, app = null) => !isInbound(job) && job.status !== 'applied' && !job.applied_on && !app?.applied_on && [job.stage, app?.stage].every(stage => NOT_APPLIED.has(stage || '') || (stage === 'Closed' && job.status === 'dismissed'));

/** Whether a job's own Re-score is offered (the ring's mark, the ⋯ menu, the drawer, ⌘K): the engine takes only a job you may still apply to, with a score to replace (src/ai/score_old.py one_job). */
export const canRescore = job => isCandidate(job) && job.fit != null && !!job.code;

// The rejection review's verdict in words that stand alone (src/ai/rejection.py VERDICTS); "Unclear" alone says nothing.
/** Label an original rejection verdict without rewriting its content. */
export const rejectionWords = verdict => (verdict === 'Unclear' ? t('helperTail.rejectionUnclear') : t('helperTail.whyRejected', {verdict}));

/** The employer's name as every screen writes it: the clean one (src/employer_shown.py) where there is one, else the stored one. */
export const companyOf = job => (job?.company_shown || job?.company || '').trim();

/**
 * The row's parts for one job. Every row has the same slots (an inbound reply is built like a job match: owner, 2 Nov 2026, "there should not be much
 * difference between inbound jobs and normal jobs"); a slot with nothing to say says N/A. Returns {candidate, triage, fit, who, rejection}:
 * triage: true = the apply read ("Not checked" until read), only for a candidate; false = nothing is drawn (nothing to apply to);
 * fit: true = the score ring (a score, or the wait for one), for a candidate or any scored job; false = the ring says N/A;
 * who: {name, blank} the employer, else (an opportunity that found you) the sender's agency or company; no name = a blank avatar and N/A;
 * rejection: the chip's words, or ''.
 */
export function rowModel(job) {
  const candidate = isCandidate(job);
  const name = companyOf(job) || (isInbound(job) ? job.via || '' : '').trim();
  return {candidate, triage: candidate, fit: candidate || job.fit != null, who: {name: name || NA, blank: !name}, rejection: job.rejection ? rejectionWords(job.rejection) : ''};
}
