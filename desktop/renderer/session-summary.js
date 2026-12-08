// One source for every count on a session page (owner, 9 Dec 2026: "the numbers don't add up"): the bar's 7/9, the status line's "2 answers", the list's
// "Answer these 2" and "Filled answers (7)" all come from formCounts + listWords here. Pure, so test/unit/renderer/session-summary.test.js runs it without a window.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

/**
 * -> the form's counts as the extension's ring reports them (state: lib/review.js): total required fields, how many are filled, how many are left,
 * and the filled required fields by name (an optional field the fill also answered is listed under Optional questions, not here, so 7 + 2 = 9).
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
export function listWords({open, kind = 'answer', counts = {total: 0, done: 0}}) {
  const status = open ? t(kind === 'check' ? 'pagesSessionSimple.checkTurn' : 'pagesSessionSimple.yourTurn', {count: open}) : t('pagesSessionSimple.submitNow');
  const title = open ? t(kind === 'check' ? 'pagesSessionSimple.checkThese' : 'pagesSessionSimple.answerThese', {count: open}) : t('pagesSessionSimple.allAnswered');
  const bar = counts.total ? {done: counts.done, total: counts.total, text: `${counts.done}/${counts.total}`, width: `${Math.round(100 * counts.done / counts.total)}%`,
    title: t('pagesSessionSimple.barTitle', {done: counts.done, total: counts.total})} : null;
  return {status, title, bar};
}
