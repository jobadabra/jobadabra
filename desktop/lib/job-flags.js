// Which of a job list's rows have a tailored CV and a cover-letter PDF on this Mac: the two flags "finished" (lib/ready.js complete) and "Tailor CVs for top matches" read.
// Set where the list is read (pipeline.jobs), so every caller sees the same rows (17 Oct 2026: only the Jobs page set `tailored` and nothing set `letter`, so Send tonight could never find a finished job). Guard: test/unit/main/job-flags.test.js.
import * as cvlib from './cv.js';
import * as jobLetter from './job-letter.js';
import {keyOf, onForm} from '../renderer/question-filter.js';

export function markFinished(storage, result) {
  const stale = cvlib.staleTemplates(storage);   // cv.pdf hashed once for the whole list
  for (const job of result?.jobs || []) {
    job.tailored = !!job.code && cvlib.exists(storage, job.code);
    job.retailor = job.tailored && stale(job.code);   // a template CV whose cause is gone: tailored again when the job is prepared (cv.js)
    job.letter = !!job.code && jobLetter.hasPdf(storage, job.code);
  }
  return result;
}

/** Marks the jobs the person said "It was not sent" about (lib/scheduled-apply.js leaveOut): automation never sends them again, so no screen or report calls them automatic. */
export function markNotSent(storage, result) {
  const urls = new Set(storage.settings?.().scheduledApply?.notSent || []);
  for (const job of urls.size ? result?.jobs || [] : []) if (urls.has(job.url)) job.notSent = true;
  return result;
}

/** Marks the jobs whose application the person cancelled (lib/scheduled-apply.js skipCancelled): Applying leaves them out until they apply again (renderer/ready-groups.js). */
export function markCancelled(storage, result) {
  const urls = new Set(storage.settings?.().scheduledApply?.cancelled || []);
  for (const job of urls.size ? result?.jobs || [] : []) if (urls.has(job.url)) job.cancelled = true;
  return result;
}

/**
 * Marks, in each row's stored check, the missing questions only their form can take (`formOnly`, as lib/triage-match.js marks a new check). The store is not written: the row is a copy.
 * Why (A61, seen live 21 Dec 2026): a check stored before the mark named "Data Consent" on a Needs you row, with an Answer the app cannot take. The kept verdicts say which they are: no site read, no AI.
 */
export function markFormOnly(storage, result) {
  const known = storage.settings?.().questionVerdicts || {};
  for (const job of result?.jobs || []) {
    if (!String(job.apply_readiness || '').includes('"missing":[{')) continue;
    try {
      const entry = JSON.parse(job.apply_readiness);
      for (const item of entry.read.match.missing) if (item.kind === 'answer' && onForm(known[keyOf(item.asked || item.label)])) item.formOnly = true;
      job.apply_readiness = JSON.stringify(entry);
    } catch { /* not a check of ours: renderer/row-check.js reads it as none */ }
  }
  return result;
}
