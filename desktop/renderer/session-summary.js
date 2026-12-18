// Session progress uses the form report for completion and the desktop list for open actions.
// The report also supplies the named answers available in the history fold.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

/**
 * The app's form report (lib/review.js) counts required fields and additional answers that need attention.
 * The named filled answers are a history list supplied separately by the report.
 */
export function formCounts(state) {
  const total = Math.max(0, Number(state?.total) || 0), left = Math.min(total, Math.max(0, Number(state?.left) || 0));
  const optional = new Set(state?.optional || []);
  const filled = [...(state?.filled || [])].filter(field => field?.label && !optional.has(field.label));
  return {total, left, done: total - left, filled, hasForm: total > 0 && !state?.account};
}

/**
 * -> the words of one session page from the number of rows still open in its list (open), so the status line, the list's title and its bar never disagree.
 * kind: 'check' (Ready for review: the fill is done, the rows are answers to check) or 'answer' (fields left for you).
 */
export function listWords({open, manual = 0, needs = '', kind = 'answer', counts = {total: 0, done: 0}}) {
  const answers = Math.max(0, open - manual);
  const titleKey = kind === 'check' ? 'pagesSessionSimple.checkThese' : 'pagesSessionSimple.answerThese';
  const actions = manual ? t('pagesDynamicSessionReports.m347', {form: manual}) : '';
  const review = needs ? t('pagesDynamicSessionReports.m337', {value1: needs === '1' ? t('pagesSessionStates.seeForm') : needs}) : actions;
  const title = [answers ? t(titleKey, {count: answers}) : '', actions].filter(Boolean).join(' · ')
    || (review ? t('pagesSession.reviewForm') : t('pagesSessionSimple.allAnswered'));
  const status = review || (open ? t(kind === 'check' ? 'pagesSessionSimple.checkTurn' : 'pagesSessionSimple.yourTurn', {count: open}) : t('pagesSessionSimple.submitNow'));
  const bar = counts.total ? {done: counts.done, total: counts.total, text: `${counts.done}/${counts.total}`, width: `${Math.round(100 * counts.done / counts.total)}%`,
    title: t('pagesSessionSimple.barTitle', {done: counts.done, total: counts.total})} : null;
  return {status, title, bar};
}
