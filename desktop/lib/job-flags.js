// Which of a job list's rows have a tailored CV and a cover-letter PDF on this Mac: the two flags "finished" (lib/ready.js complete) and "Tailor CVs for top matches" read.
// Set where the list is read (pipeline.jobs), so every caller sees the same rows (17 Oct 2026: only the Jobs page set `tailored` and nothing set `letter`, so Send tonight could never find a finished job). Guard: test/unit/main/job-flags.test.js.
import * as cvlib from './cv.js';
import * as jobLetter from './job-letter.js';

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
