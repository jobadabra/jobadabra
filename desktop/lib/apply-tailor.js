// "Tailor each CV first" in Apply to jobs (owner, 13 Dec 2026): before a batch starts, each chosen job without a tailored CV gets one, one after the other (about 1-2 minutes each).
// Invariant: a job whose CV could not be tailored is left out with the reason, never sent with the main CV: the person asked for a tailored one. Guard: test/unit/main/apply-tailor.test.js.

import {t} from '../i18n/kit-notices.js';

/**
 * jobs: the batch's chosen jobs; tailor(job) -> {ok, error}; report(text): the dialog's status line.
 * -> {ready: the jobs that may start, left: one 'not-started' outcome per job left out}.
 */
export async function tailorChosen(jobs, tailor, report = () => {}) {
  const missing = jobs.filter(job => job.code && (!job.tailored || job.retailor)), left = [];   // retailor: a template CV whose cause is gone (lib/cv.js staleTemplate)
  for (const [index, job] of missing.entries()) {
    const named = [job.title, job.company].filter(Boolean).join(' · ');
    report(t('kitNotice.batchTailoring', {at: index + 1, total: missing.length, job: named}), {step: 'tailor', at: index + 1, total: missing.length, job: named});   // the same step as numbers, for the batch's card
    const result = await tailor(job).catch(error => ({ok: false, error: String(error?.message || '')}));
    if (!result?.ok) left.push({url: job.url, title: job.title || '', company: job.company || '', status: 'not-started', reason: t('kitNotice.batchNotTailored', {reason: String(result?.error || t('kitNotice.unexpected')).slice(0, 160)})});
  }
  const out = new Set(left.map(item => item.url));
  return {ready: jobs.filter(job => !out.has(job.url)), left};
}

/** One job's CV and letter for the schedule: a job whose tailored CV is there (`kept()`, its CV) gets only the letter, so a letter that failed never pays for the CV again. -> {ok, letter, error?}. */
export async function finishJob(job, {kept, posting, letter, both}) {
  const cv = job.tailored && !job.letter ? kept() : null;
  if (!cv) return both();
  const read = await posting();
  if (!read.ok) return {ok: false, error: read.error};
  const made = await letter({...read, code: job.code}, cv);
  return {ok: true, letter: made.ok, ...(made.ok ? {} : {error: made.error})};
}

/** The batch's step: `tailor` null = the box is not ticked, nothing changes. -> {chosen: the jobs that may start, outcomes: with the left-out jobs last, each with its reason}. */
export async function tailorFirst({chosen, outcomes}, tailor, report) {
  if (!tailor) return {chosen, outcomes};
  const {ready, left} = await tailorChosen(chosen, tailor, report), out = new Set(left.map(item => item.url));
  return {chosen: ready, outcomes: [...outcomes.filter(item => !out.has(item.url)), ...left]};
}
