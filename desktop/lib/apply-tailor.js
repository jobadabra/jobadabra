// "Tailor each CV first" in Apply to jobs (owner, 13 Dec 2026): before a batch starts, each chosen job without a tailored CV gets one, one after the other (about 1-2 minutes each).
// Invariant: a job whose CV could not be tailored is left out with the reason, never sent with the main CV: the person asked for a tailored one. Guard: test/unit/main/apply-tailor.test.js.

/**
 * jobs: the batch's chosen jobs; tailor(job) -> {ok, error}; report(text): the dialog's status line.
 * -> {ready: the jobs that may start, left: one 'not-started' outcome per job left out}.
 */
export async function tailorChosen(jobs, tailor, report = () => {}) {
  const missing = jobs.filter(job => job.code && !job.tailored), left = [];
  for (const [index, job] of missing.entries()) {
    report(`Tailoring CV ${index + 1} of ${missing.length}: ${job.title} · ${job.company} (1-2 minutes each)…`);
    const result = await tailor(job).catch(error => ({ok: false, error: String(error?.message || '')}));
    if (!result?.ok) left.push({url: job.url, title: job.title || '', company: job.company || '', status: 'not-started', reason: `Its CV could not be tailored, so it was not sent: ${String(result?.error || 'something went wrong').slice(0, 160)}`});
  }
  const out = new Set(left.map(item => item.url));
  return {ready: jobs.filter(job => !out.has(job.url)), left};
}
