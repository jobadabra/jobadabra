// Save and Dismiss of one job, for its Jobs row, its ⋯ menu, its page's bar and ⌘K: one write and one rule for when each is offered.
// The list hands in what it owns (`wire`, pages/jobs-render.js), so this module imports neither the list nor the job's page. Guard: test/unit/renderer/job-keep.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {savePlacement} from '../apply-settings-model.js';
import {setStatusOnCopies} from './jobs-copies.js';

let list = null;
/** The list's own parts: {jobsChanged, rerender, failed, askWhy, dropped, workAt}; `workAt(job)` says {atWork, unsure, open}: its application, whether its Send is unconfirmed, and the way to it. */
export const wire = parts => { list = parts; };

/** Writes a job's new status (saved, applied, dismissed) in the store, then in the list. Takes the list's row; a failed write changes nothing and says why. */
export async function changeStatus(job, next) {
  const {unsure, open} = list.workAt(job);
  if (unsure) return open();  // Why (18 Dec 2026, QA N07; the job's page too since 3 Jan 2027): a menu or page opened before the receipt was lost, or before a Send in the person's own Chrome, still leads to verification.
  const result = await setStatusOnCopies(job, next, (url, status) => window.pilot.setStatus(url, status));   // a merged row stands for every copy of its posting (pages/jobs-copies.js)
  if (!result.ok) { list.failed(job, result.error || t('pagesCommon.wrong')); return; }
  const stage = result.stage || job.stage;   // what the store now holds (a dismissed job in process becomes Closed)
  list.jobsChanged(job, {status: next, stage: next === 'applied' && stage === 'Applying' ? 'Applied' : stage});
  if (next === 'dismissed') list.dropped(job);
  list.rerender();
  if (next === 'dismissed') list.askWhy(job);   // one optional tap: why (counted with the score band only)
}

/** What a job offers now: {save, dismiss}, each {icon, label, title, run} or null. Neither while its Send is unconfirmed; Save also brings a dismissed job back. */
export function keepItems(job) {
  const {atWork, unsure} = list?.workAt(job) || {unsure: true};
  if (unsure) return {save: null, dismiss: null};
  return {
    save: savePlacement(job, atWork) && {icon: 'bookmark', label: t('pagesCommon.save'), title: t('pagesJobsHelp.keepList'), run: () => changeStatus(job, 'saved')},
    dismiss: job.status === 'dismissed' ? null : {icon: 'close', label: t('pagesCommon.dismiss'), title: t('pagesJobsHelp.notInterested'), danger: true, run: () => changeStatus(job, 'dismissed')},
  };
}
