// The words and small tables of a background application: what each hand-over reason and state says, and what an Apply batch says about the jobs it did not start.
// Moved out of background-apply-controller.js (13 Dec 2026, its 500 lines were full); no state, no I/O.
import {codeWaits} from '../renderer/code-asked.js';
import {AI_STOPPED} from './application-journey.js';
import {LINKEDIN_NOTICES, LINKEDIN_SEND_NOTICES, LINKEDIN_SIGNED_OUT_NOTICE} from './easy-apply-batch.js';

/** The states of a run that was handed to the person. */
export const HANDOFF = new Set(['manual_submit_required', 'needs_user_handoff']);
/** A file the form asks for (the CV or the cover letter) is not known to be in it: the hold a row words as "Check that your files are attached" (owner, 20 Dec 2026). */
export const FILE_NOT_IN = 'file_not_in';
// What the check before Full automation's Submit may name as its reason to hold a form: the `stops` list of extension/background-submit.js, word for word (the store keeps no other word).
export const HOLDS = new Set(['letter_pending', FILE_NOT_IN, 'password_field', 'unread_draft', 'declared_without_fact', 'our_mark']);
/** Why a judged form is held: the page check's own words (`named`, from the extension), and the judge's reading of what the page wrote beside the file (form-judge.js file_state). -> [] when nothing is. */
export const heldWords = (named, answer) => [...new Set([...(Array.isArray(named) ? named : []), ...(answer?.fileState && answer.fileState !== 'accepted' ? [FILE_NOT_IN] : [])])].filter(word => HOLDS.has(word));
/**
 * What of `held` is kept with a state: all of it on a form handed over as unfinished, the file alone on a Background form that is ready, nothing on any other. -> {held} or {}.
 * Why (A39, 20 Dec 2026, coordinator 27): an optional CV field our file does not fit leaves the form ready, and the person could send it without a CV and not know it.
 */
export const heldIn = ({state, reason, held = []}) => {
  const kept = state === 'ready_for_review' ? held.filter(word => word === FILE_NOT_IN) : state === 'needs_user_handoff' && reason === 'incomplete_or_uncertain' ? held : [];   // words-ok: our own hand-off reason id, not page knowledge
  return kept.length ? {held: kept} : {};
};
/** Hand-overs the person makes in the app themselves (Review, Open in my browser, Cancel): they are looking at it, so no notice, e-mail or Telegram says it. */
export const OWN_STEPS = new Set(['review_requested', 'opened_in_browser', 'opened_in_window', 'cancelled']);   // words-ok: our own hand-off reason ids
const STOPPED = 'Background application stopped. Review and submit this form yourself.';
const SEND_CHECK = 'The site has a check for you. Solve it, and your application goes on from there.';   // a check opened after the Send (A148)
const SEND_CODE = 'Enter the code from your email.';   // the site e-mailed a code after the Send (lib/code-step.js)
export const NOTICES = {captcha_preflight: 'This application needs a CAPTCHA check. Open it, solve the check and press Submit yourself.', captcha_runtime: 'This application stopped at a CAPTCHA. The same form is open for you. Solve the check and press Submit yourself.', stopped: STOPPED, no_progress: STOPPED, ai_stopped: AI_STOPPED,   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
  submission_outcome_unknown: 'No confirmation of this application came back. Check whether it went through, and do not send it again until you know.',
  app_closed: 'The app was closed while it held this application, so nothing was sent. Open it, check the form and submit it yourself.',
  app_updated: 'Jobadabra updated and restarted while it held this application, so nothing was sent. Open it again to continue.',
  posting_gone: 'This posting is gone, so nothing was filled or sent.',
  run_unreadable: 'This job\'s saved application can\'t be read. Cancel it in Applying first.', not_started: 'Jobadabra could not start this application. Open it to try again.',   // words-ok: our own hand-off reason ids
  no_form: 'Jobadabra could not find this application\'s form, so nothing was filled or sent. Open the job and apply on the site yourself.', ...LINKEDIN_NOTICES, ...LINKEDIN_SEND_NOTICES, ...LINKEDIN_SIGNED_OUT_NOTICE};   // words-ok: our own hand-off reason id / user-facing word, not page knowledge
const STATE_WORDS = {ready_for_review: 'Form filled — review the same background form and Submit', waiting_to_submit: 'Filled — waiting before automatic submission; Stop is available',
  submitting: 'Submission attempted — waiting for the site receipt', cloud: 'Handed to our cloud browser: it sends this application by itself, even with your computer off'};   // words-ok: our own state words
/** What the live step log and the card's note say for a background state (a hand-over says its reason's words). */
export const stateWords = state => (HANDOFF.has(state.state) ? (codeWaits(state) ? SEND_CODE : state.submittedAt && state.reason === 'captcha_runtime' ? SEND_CHECK : NOTICES[state.reason]) || 'This application needs you. Review and submit the same form yourself.' : STATE_WORDS[state.state] || 'Filling in the background');   // words-ok: our own hand-off reason id, not page knowledge

// What an Apply batch says about the jobs it did not start: not eligible (the store refused), busy (the person already has the job open in Chrome) and live (still queued for Full automation, Gitar on #3409: skipped and said, never a refusal after earlier jobs of the batch were queued).
export const SKIPS = {NOT_ELIGIBLE: 'skipped', LIVE_AUTO: 'live', RUN_UNREADABLE: 'unread'};   // the store's error codes that skip one job and keep the batch going
export const OUTCOME_STATUS = {NOT_ELIGIBLE: 'ineligible', LIVE_AUTO: 'already-queued'};
const plural = (n, why) => `${n} job${n === 1 ? ' was' : 's were'} skipped: ${why}`;
// A batch refused before any queue row: every job 'not-started' with the refusal as its reason (the one shape enqueue and canQueue answer with).
export const refusedFor = (jobs, error, extra = {}) => ({ok: false, ...extra, error, outcomes: jobs.map(job => ({url: job.url, title: job.title || '', company: job.company || '', status: 'not-started', reason: error}))});
// Why (owner's 0.9.71 retest, 18 Dec 2026, A12): a Submit with no confirmation pointed the person at the browser; it is the outcome to verify, never a second send.
export const HELD = {submission_outcome_unknown: 'Already sent once without a confirmation: verify the outcome in Applying before sending again.', opened_in_browser: 'Already open in your browser: finish it there.', opened_in_window: 'Already open in a Jobadabra window: finish it there.', other: 'This application already needs you in Sessions: finish it there.'};   // words-ok: our own hand-off reason ids
export const BROWSER_MISSING = "Download Jobadabra's browser first: about 200 MB, only once.";
/** How many jobs of a batch were left out, as sentences with a leading space; takes the counts {skipped, busy, live, unread}, '' when all are 0. */
export const skippedWords = ({skipped, busy, live, unread}) => (skipped ? ` ${plural(skipped, 'not eligible to start another application.')}` : '')
  + (busy ? ` ${plural(busy, busy === 1 ? 'it already has an application session open.' : 'they already have an application session open.')}` : '')
  + (live ? ` ${plural(live, live === 1 ? 'it is already queued for Full automation (stop or cancel it in Sessions first).' : 'they are already queued for Full automation (stop or cancel them in Sessions first).')}` : '')
  + (unread ? ` ${plural(unread, unread === 1 ? 'its saved application can\'t be read. Cancel it in Applying first.' : 'their saved applications can\'t be read. Cancel them in Applying first.')}` : '');
const ONLY = {
  busy: n => (n === 1 ? 'This job already has an application session. Continue that session first.' : 'These jobs already have an application session. Continue those sessions first.'),
  skipped: n => `${n === 1 ? 'This job is' : 'These jobs are'} not eligible to start another application. Pick another job in Jobs and try again.`,
  live: n => `${n === 1 ? 'This job is' : 'These jobs are'} already queued for Full automation. Stop or cancel ${n === 1 ? 'it' : 'them'} in Sessions first.`,
  unread: n => `${n === 1 ? 'This job\'s saved application' : 'The saved applications of these jobs'} can't be read. Cancel ${n === 1 ? 'it' : 'them'} in Applying first.`,
};
/** Why a batch started nothing: one kind of refusal as its own sentence with what to do next, several as their counts. Takes the same counts. */
export const nothingStarted = tally => {
  const kinds = Object.keys(ONLY).filter(kind => tally[kind]);
  return kinds.length === 1 ? ONLY[kinds[0]](tally[kinds[0]]) : `Nothing was started.${skippedWords(tally)}`;   // several kinds: say each count
};
