// Ready to send's words for a form the server filled, apart from any page (no DOM, so the app and a test can import it): what the site counted -> the text and tone of the row. Guard: test/unit/ready-fill/ready-site.test.js.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
const WORDS = {prepared: [t('pagesFinalCopy.complete'), 'good'], partial: [t('pagesExtraCommon.needsYou'), 'warn'], wall: [t('pagesExtraLabels.wall'), 'warn'], 'no-form': [t('pagesExtraLabels.noForm'), 'neutral'], closed: [t('pagesExtraLabels.jobClosed'), 'neutral'], failed: [t('pagesExtraLabels.fillFailed'), 'bad'], queued: [t('pagesFinalCopy.waiting'), 'info'],
  filling: [t('pagesFinalCopy.filling'), 'info'], stopped: [t('pagesFinalCopy.stopped'), 'neutral']};

// The one rule for "ready to submit" (owner, 19 Oct 2026): a form the night filled completely and you have not submitted or deleted. The Jobs list's chip and
// filter and the app's readyCodes all read it. Guard: test/unit/renderer/ready-to-submit.test.js.
export const READY_LABEL = t('pagesSessionStates.readySubmit');
export const readyToSubmit = row => !!row && row.state === 'prepared' && !row.cleared_at && !row.submitted_at;

export function rowOf(job) {
  const [text, tone] = WORDS[job.state] || [t('pagesFinalCopy.waiting'), 'info'];
  const left = job.state === 'partial' && job.left_empty ? t('pagesShortReady.m286', {"left_empty": job.left_empty}) : '';
  const wall = ['wall', 'failed'].includes(job.state) && job.wall && job.wall !== 'error' ? ` · ${job.wall}` : '';   // a failed night says why ("the night could not start")
  return {text: `${text}${left}${wall}`, tone, done: !!job.cleared_at, submitted: !!job.submitted_at};
}

// The morning line: how many forms wait for you (filled, not yet submitted or deleted), and how many of them still need you. null when none.
export function waitingOf(jobs) {
  const open = jobs.filter(job => !job.cleared_at && !job.submitted_at && ['prepared', 'partial'].includes(job.state));
  return open.length ? {ready: open.length, left: open.filter(job => job.state === 'partial').length} : null;
}

// A form the night still works on (owner, 18 Oct 2026: "2 rows, 2 progress bars", "a line with live updates from each row"): its badge, its live line and how far it is,
// from the step the container reported (site src/ready-line.js STEPS). null for a form that has its result, or when its night is not running.
// pending: the app just sent it (a row's Fill again) and the site has not shown it yet.
const STEP = {opening: [t('pagesExtraLabels.openingJob'), 15], form: [t('pagesExtraLabels.pageOpenFill'), 30], filling: [t('pagesExtraLabels.fillingForm'), 55],
  answering: [n => t('pagesDynamicProfileReady.m313', {"n": n, count: n}), 70], reading: [t('pagesExtraLabels.readingFilled'), 90]};
// why: the site's fixed word for a night whose forms wait for another reason than taking turns (site src/ready-why.js, 19 Oct 2026: "Waiting its turn" said nothing for 2 h).
const clock = at => displayDate(new Date(at), {hour: '2-digit', minute: '2-digit', hour12: false});
const WHY = {
  later: why => ({line: t('pagesDynamicProfileReady.m314', {"clock": clock(why.at)})}),
  soon: () => ({line: t('pagesReadyReports.sentFive')}),
  'no-queue': () => ({badge: 'stuck', tone: 'warn', line: t('pagesReadyReports.queueNotSetup')}),
  starting: why => ({line: t('pagesCommon.serverStarting'), since: Date.parse(why.at) || 0, percent: 2}),
  silent: why => ({badge: 'stuck', tone: 'warn', line: t('pagesDynamicProfileReady.m315', {"clock": clock(why.at)})}),
  capped: () => ({badge: 'stuck', tone: 'warn', line: t('pagesReadyReports.costCap')}),
};
export function liveOf(job, nightState, pending = false, why = null) {
  if (pending) return {badge: 'sending', tone: 'info', line: t('pagesReadyReports.sendingServer'), percent: 2, since: 0};
  if (!['queued', 'running', 'capped'].includes(nightState) || !['queued', 'filling'].includes(job.state)) return null;
  if (job.state === 'queued') {
    const reason = WHY[why?.kind]?.(why);
    if (reason) return {badge: 'waiting', tone: 'neutral', percent: 0, since: 0, ...reason};
    return nightState === 'capped' ? null : {badge: 'waiting', tone: 'neutral', line: t('pagesReadyReports.waitingTurn'), percent: 3, since: 0};
  }
  const [words, percent] = STEP[job.step] || [t('pagesExtraLabels.startingFill'), 8];
  return {badge: 'filling', tone: 'info', line: typeof words === 'function' ? words(job.step_n || 0) : words, percent, since: Date.parse(job.started_at || '') || 0};
}
