// Which jobs may still start an application: the ONE rule of the Apply picker (lib/apply.js), the schedule (lib/scheduled-apply.js), the job check (apply-triage-pick.js) and Applying → Ready to send (ready-groups.js). Pure.
// Why (13 Dec 2026, seen live): the job check had no such rule and spent a kit and a form read on 3 jobs already applied to.
// Why (17 Dec 2026, owner's 10-job batch): a posting its check found closed was still picked, prepared and ranked first; closedPosting is now part of startable.
import {rowCheck} from './row-check.js';

/** The stages a job may be in when an application starts: not yet applied (Saved, Kit ready) or already being applied (Applying: its session is reused). */
export const STARTABLE_STAGES = ['Saved', 'Kit ready', 'Applying'];

/** True when a job at `stage` may start an application; a job with no stage yet (nothing recorded) may. */
export function canStart(stage) { return !stage || STARTABLE_STAGES.includes(stage); }

/** True for a job nobody applied to or dismissed yet (new or saved, with a link) whose stage may still start one. Says nothing about eligibility. */
export const openToApply = job => ['unreviewed', 'saved'].includes(job?.status) && !!job.url && canStart(job.stage);

/** True for a check that found the posting closed (404, 410, or the AI calls the page closed; lib/triage-reader.js): a finished check with nothing left to open, so neither the job check nor the schedule takes the job again. */
export const postingGone = read => read?.unreadable === true && read.why === 'posting_gone';

/** True when the job's own check found its posting closed: the check the window holds (`job.check`), else the one stored on its record (rowCheck). Pure. */
export const closedPosting = job => postingGone(job?.check || rowCheck(job));

/** openToApply, not a closed posting, and not marked not eligible unless the person allowed those. Why (2026-11-07, owner): the shared setting may include a kit's explicit ineligible verdict; unknown eligibility stays distinct. */
export const startable = (job, {allowIneligible = false} = {}) => openToApply(job) && !closedPosting(job) && (!job.ineligible || allowIneligible);
