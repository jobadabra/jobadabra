// Which jobs may still start an application: the ONE rule of the Apply picker (lib/apply.js), the schedule (lib/scheduled-apply.js), the job check (apply-triage-pick.js) and Applying → Ready to send (ready-groups.js). Pure.
// Why (13 Dec 2026, seen live): the job check had no such rule and spent a kit and a form read on 3 jobs already applied to.
// Why (17 Dec 2026, owner's 10-job batch): a posting its check found closed was still picked, prepared and ranked first; closedPosting is now part of startable.
import {rowCheck} from './row-check.js';

/** The stages a job may be in when an application starts: not yet applied (Saved, Kit ready) or already being applied (Applying: its session is reused). */
export const STARTABLE_STAGES = ['Saved', 'Kit ready', 'Applying'];

/** True when a job at `stage` may start an application; a job with no stage yet (nothing recorded) may. */
export function canStart(stage) { return !stage || STARTABLE_STAGES.includes(stage); }

const NOT_YET = ['Saved', 'Kit ready', 'Recruiter lead'], SET_ASIDE = ['Dismissed', 'Closed'];
/**
 * Whether the job's application was sent: Applied or any stage past it, or marked applied, whatever happened since (closed, dismissed). An application under way ("Applying", with "Was it sent?") is not.
 * `app` is the job page's record, which may know before the list is read again. Why (A184, owner, 22 Dec 2026): a sent job asked for a form check.
 */
export function wasSent(job, app = null) {
  const stage = app?.stage || job?.stage || '', on = app?.applied_on || job?.applied_on;
  if (stage === 'Applying' || NOT_YET.includes(stage)) return false;
  if (stage && !SET_ASIDE.includes(stage)) return true;
  return !!on || (!stage && job?.status === 'applied');
}

/** True for a job nobody applied to or dismissed yet (new or saved, with a link) whose stage may still start one. Says nothing about eligibility. */
export const openToApply = job => ['unreviewed', 'saved'].includes(job?.status) && !!job.url && canStart(job.stage);

/** True for a check that found the posting closed (404, 410, or the AI calls the page closed; lib/triage-reader.js): a finished check with nothing left to open, so neither the job check nor the schedule takes the job again. */
export const postingGone = read => read?.unreadable === true && read.why === 'posting_gone';

/** True when the job's own check found its posting closed: the check the window holds (`job.check`), else the one stored on its record (rowCheck). Pure. */
export const closedPosting = job => postingGone(job?.check || rowCheck(job));

/**
 * The row as the Jobs list shows it: a new or saved job whose check found its posting closed reads as Closed (the "Closed" view), anything else is the row itself. Nothing is stored, so a later check that
 * finds the form brings it back. Never an application under way or sent. Its status stays the person's own: only they dismiss a job. Why (30 Dec 2026, a user, ref 41297806fac0650d): jobs labelled "Not open any more" still read "New" at the top of the matches.
 */
export const listedAsClosed = job => (openToApply(job) && job.stage !== 'Applying' && closedPosting(job) ? {...job, stage: 'Closed', closedByCheck: true} : job);

/** openToApply, not a closed posting, and not marked not eligible unless the person allowed those. Why (2026-11-07, owner): the shared setting may include a kit's explicit ineligible verdict; unknown eligibility stays distinct. */
export const startable = (job, {allowIneligible = false} = {}) => openToApply(job) && !closedPosting(job) && (!job.ineligible || allowIneligible);
