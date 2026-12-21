import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {lineOf} from './next-step.js';
import {t} from '../i18n/index.js';
// Apply triage's pure parts (spec 2026-10-30-apply-triage, PR B): which jobs the popup picks (the best N not checked before), and the chip each read shows. No window, no I/O.
import {awaitsMatch, modeOfRead} from './apply-triage-mode.js';
import {postingGone, startable} from './open-to-apply.js';
import {jobOutcome} from './outcome-tag.js';

/**
 * The jobs the popup checks: the best `n` by fit among the jobs not checked before (owner, 30 Oct 2026: "the one that were not triaged before").
 * Only jobs that can still start an application (open-to-apply.js startable, with `allowIneligible` from Settings → Apply), so none already applied to, and none already under Applying:
 * fresh jobs only, as lib/apply.js starts them (owner's QA, 18 Dec 2026, finding 17: the scan spent reads on roles that had a session).
 * `isChecked(job)` says a job has a read already; jobs with no fit count as -1, so they come last. Returns a new array; the input is not changed.
 */
export function pickForTriage(jobs = [], {n = 10, isChecked = () => false, allowIneligible = false} = {}) {
  const fitOf = job => (Number.isFinite(job?.fit) ? job.fit : -1);
  const ranked = [...jobs].filter(job => startable(job, {allowIneligible}) && job.stage !== 'Applying' && !isChecked(job)).sort((a, b) => fitOf(b) - fitOf(a));
  return ranked.slice(0, Math.max(0, Math.floor(n)));
}

/**
 * The jobs a Start checks: waits for `listReady()` (the fresh read of the list under way), then picks from `listNow()` as it is then, never from the kept copy
 * painted before the read landed (pages/jobs-state.js). Resolves with pickForTriage's array.
 */
export async function pickWhenFresh(listNow, listReady, choice) {
  await listReady();
  return pickForTriage(listNow(), choice);
}

export const CHIPS = {
  auto: {label: t('helperTail.canAutoApply'), tone: 'good'},   // Why (13 Dec 2026, owner's yes to "Can auto-apply · nothing needed from you"): a job with nothing left for the person has its own words, since "Simple form" also names a form that still lacks an answer; the sub-status is the chip's detail (7 Nov 2026)
  fill: {label: t('helperTail.simpleForm'), tone: 'info'},
  check: {label: t('helperTail.needsYou'), tone: 'warn'},
  none: {label: t('helperTail.skipped'), tone: 'neutral'},
};
// "Couldn't read" is not a verdict of modeOfRead (a read that gave nothing has no mode), so it stays out of CHIPS.
// A form nobody tried to open (Apply readiness's own reasons, lib/background-apply-controller.js cannotRead): still "Not checked", with why.
const NOT_TRIED = {noBrowser: 'whyNoBrowser', busy: 'whyBusy', notStarted: 'whyNotStarted', offline: 'whyOffline'};
/** Whether a read says only why the form was never opened: the job is still not checked. Pure. */
export const notTried = read => read?.unreadable === true && Object.hasOwn(NOT_TRIED, String(read.why));
const UNREADABLE_CHIP = {label: t('helperTail.couldntRead'), tone: 'neutral'};
// Why a read could not be made (the reader's `why`): the sub-status of "Couldn't read", never the raw id.
const UNREAD_REASONS = {unreadable: 'triageNoLoad', frame: 'triageFrame', unknown: 'triageUnknown', timeout: 'triageTimeout', kit: 'triageKit', afterApply: 'triageAfterApply'};   // kit: Apply readiness could not draft the job's kit; afterApply: a read quiet after its Apply press

// The first three missing details or questions, the rest as "+N": a chip's tooltip stays one line (the whole list is the suggestion's job, L2c).
const namesOf = missing => { const labels = [...new Set([...missing.filter(item => item.kind === 'detail'), ...missing.filter(item => item.kind !== 'detail')].map(item => item.label))]; return labels.slice(0, 3).join(', ') + (labels.length > 3 ? ` +${labels.length - 3}` : ''); };

/** The chip for a job's read: {label, tone, detail, short?}; `short`, when set, is the detail a row shows inline (detail goes to its tooltip). No read yet is "Not checked", never a guess. */
export function chipOf(read) {
  if (!read) return {label: t('helperTail.notChecked'), tone: 'neutral', detail: ''};
  if (notTried(read)) return {label: t('helperTail.notChecked'), tone: 'neutral', detail: t(`pagesCheckBrowser.${NOT_TRIED[read.why]}`)};
  if (postingGone(read)) return {label: t('pagesCheckBrowser.gone'), tone: 'neutral', detail: t('pagesCheckBrowser.whyGone')};
  if (read.unreadable === true) return {...UNREADABLE_CHIP, detail: t(`helperTail.${UNREAD_REASONS[read.why] || 'triageNoLoad'}`)};
  const {mode, reason} = modeOfRead(read);
  // Your details to fill, else (only questions no saved answer covers) an answer to give: the words never send the person to Your details for a question that is not one of its facts.
  if (reason === 'needs your details') {
    const details = read.match.missing.some(item => item.kind === 'detail'), count = new Set(read.match.missing.map(item => item.label)).size;
    // Why (17 Dec 2026, owner: "bad UI… this breaks the look and feel"): the row showed the three questions inline and squeezed "Simple form" to a letter a line; the row says how many, the tooltip names them.
    return {...CHIPS.fill, short: t(details ? 'helperTail.triageDetailsCount' : 'helperTail.triageAnswersCount', {count}),
      detail: t(details ? 'helperTail.triageNeedsDetails' : 'helperTail.triageNeedsAnswer', {names: namesOf(read.match.missing)})};
  }
  if (reason === 'answers not checked') return {...CHIPS.fill, detail: t(awaitsMatch(read) ? 'pagesCheckBrowser.answersSoon' : 'helperTail.triageUnchecked')};
  if (reason === 'a box without a question') return {...CHIPS.fill, detail: t('helperTail.triageUnnamed')};
  const reasonKey = {'not eligible': 'triageIneligible', 'login wall': 'triageLogin', 'asks you to create an account': 'triageAccount', 'answers you have not saved': 'triageUnsaved', 'every answer is a saved fact': 'triageFacts', captcha: 'triageCaptcha', check: 'triageCheck', 'a simple form': 'triageSimple', 'no form': 'triageNoForm', 'not a simple form': 'triageNotSimple'}[reason];
  return {...CHIPS[mode], detail: t(`helperTail.${reasonKey || 'triageNotSimple'}`)};   // a reason without words of its own (the extension's 'frame', 'posting', 'unknown') was shown raw
}

/**
 * The chip a job row shows: with an application at work (`work`: {stage, step}, renderer/pages/session-step.js; else null) that application's own line, else what will happen to it (renderer/outcome-tag.js) with the short reason, else
 * chipOf(read) for a check that found no way to apply. null before any check: no tag (owner, 19 Dec 2026). `job` carries the automation limit. Pure.
 * Why (owner's QA report, 18 Dec 2026, item 13): "nothing needed from you" from an earlier check sat beside the session's "Needs you"; the session is the newer evidence.
 * Why (A55, 21 Dec 2026): it won only while `isLive`, which is a running Claude terminal, never a form application; so the old check always spoke (sessions as lib/terminals.js lists them: the guard's).
 */
export function rowChipOf(read, work, job = null) {
  if (work?.step) return {label: lineOf(work.step), tone: work.stage === 'ready' ? 'info' : 'warn', short: '', detail: ''};
  if (work) return {label: t('pagesJobsHelp.inSession'), tone: 'neutral', short: t('pagesJobsHelp.inSessionShort'), detail: t('pagesJobsHelp.inSessionHelp')};
  if (!read || notTried(read)) return null;
  const chip = chipOf(read), tag = read.unreadable === true || postingGone(read) ? null : jobOutcome(read, job);
  if (!tag) return chip;
  return {label: tag.text, tone: tag.tone, short: tag.why || (tag.mode === 'can' ? '' : chip.short || chip.detail), detail: [tag.help, chip.detail].filter(Boolean).join(' ')};
}

// Why (30 Oct 2026, owner's "go" on the measured read): one real form-judge call on the Claude plan took 49 s wall; a first check has no timings yet, so the guess is a minute a job and says so.
const FIRST_GUESS_SECONDS = 60;
/** How many of the latest real read timings are kept and counted (one source for the stored window and the median). */
export const KEEP_TIMINGS = 10;

/**
 * How long checking `count` jobs takes, one at a time: the median of the last ten real read timings (seconds) on this Mac, or a first guess before any.
 * Takes the job count and the timings (bad numbers are ignored); returns {seconds, text, measured}, text '' when there is nothing to check.
 */
export function estimateOf(count, timings = []) {
  const usable = (timings || []).filter(value => Number.isFinite(value) && value > 0).slice(-KEEP_TIMINGS).sort((a, b) => a - b);
  const middle = Math.floor(usable.length / 2);
  const perJob = usable.length ? (usable.length % 2 ? usable[middle] : (usable[middle - 1] + usable[middle]) / 2) : FIRST_GUESS_SECONDS;
  const seconds = Math.round(perJob * Math.max(0, count));
  if (!count) return {seconds: 0, text: '', measured: usable.length > 0};
  const minutes = Math.max(1, Math.round(seconds / 60));
  const text = seconds < 45 ? t('helperTail.aboutSeconds', {count: Math.max(5, Math.round(seconds / 5) * 5)}) : t('helperTail.aboutMinutes', {count: minutes});
  return {seconds, text, measured: usable.length > 0};
}
