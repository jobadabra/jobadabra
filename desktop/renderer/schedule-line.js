// The schedule line under a task on the Actions page: "runs every 4 h · next Today 05:29", from the real schedule (Settings → Automation) and the next run the app computes. Guarded by test/unit/renderer/actions-layout.test.js.
import {autoConfirmed} from './apply-settings-model.js';
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {date as formatDate} from '../i18n/format.js';
export const DEFAULT_SCHEDULE = {search: 4, mail: 2, ready: 2, apply: 0};   // lib/cadence.js DEFAULTS (test/unit/main/cadence.test.js ties them)

// The saved schedule with ONE choice changed. Why (5 Nov 2026, owner: the person sees Find jobs and Gmail only): the old
// save wrote this screen's defaults for every task, and its scout default (daily) differs from the app's (lib/cadence.js: off for new
// installs), so changing any row on a new install switched the separate employer run on. Only what the person changed is written.
export const scheduleWith = (saved, kind, value) => ({...(saved || {}), [kind]: value});

/**
 * Where a scheduled job really runs, in the words Schedules shows (owner, 5 Nov 2026: "Yes, say where"). Find jobs: our servers when that Always on is on,
 * else the person's GitHub when theirs is, else this Mac while the app is open. Ready to send and Apply for me: our servers too once the person agreed
 * (`formsToo`, lib/cloud-runs.js), else this Mac while open. Gmail is always this Mac, while open.
 */
export function whereRuns(kind, {hostedOn = false, cloudRepo = '', formsToo = false} = {}) {
  if (formsToo && hostedOn && (kind === 'ready' || kind === 'apply')) return t('helperFlow.scheduleOurs');
  if (kind !== 'search') return t('helperFlow.scheduleMac');
  if (hostedOn) return t('helperFlow.scheduleOurs');
  if (cloudRepo) return t('helperFlow.scheduleGithub');
  return t('helperFlow.scheduleMac');
}
/** The short place beside a schedule, "Our servers" · "This Mac" · "GitHub", for the sentence `where` (whereRuns): the row names it with the time; the sentence is its tooltip (owner, 2 Jan 2027: short status texts). */
export const shortPlace = where => (where === t('helperFlow.scheduleOurs') ? t('pagesSettingsPlaces.ours') : where === t('helperFlow.scheduleGithub') ? 'GitHub' : t('pagesSettingsPlaces.here'));
/** "13:22" for a run still to come today, else "Tomorrow 07:00" / "Mon 07:00". */
export const shortWhen = (at, now = new Date()) => { const word = nextWord(at, now), today = word && new Date(at).toDateString() === now.toDateString(); return today ? word.split(' ').at(-1) : word; };
const REFUSED = {'': '', pro: 'refusedPro', credit: 'refusedCredit', day: 'refusedDay', all: 'refusedAll'};
/** Why our servers would not take (or did not take) a run of the two Apply schedules, from the site's own code (lib/cloud-consent-site.js `refused`); '' when they would. Pure. */
export const refusedWords = (code = '') => (code === '' ? '' : t(`pagesCloudConsent.${REFUSED[code] || 'refusedOther'}`));
/** True while our servers really run the search: on, and not paused (14 days idle, trial over, budget, guard: renderer/hosted-words.js). Why (5 Nov 2026, review): "on" alone showed "Our servers" for a paused job. */
export const hostedRuns = hosted => !!hosted?.on && hosted.schedule?.state !== 'paused';
/** True while the one-time notice about Ready to send is still owed: set up, on (its default), and never told. Pure. */
export const readyNoticeDue = settings => !!settings?.setupDone && !settings.readyToldAt && Number(settings.schedule?.ready ?? DEFAULT_SCHEDULE.ready) > 0;
/** "Today 07:00" / "Tomorrow 07:00" / "Mon 07:00" in the person's own time; '' when there is no time or it is not a date (a garbled server answer must not print "Invalid Date"). */
export function nextWord(at, now = new Date()) {
  const date = at ? new Date(at) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const day = date.toDateString() === now.toDateString() ? t('helperFlow.today')
    : date.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() ? t('helperFlow.tomorrow')
      : formatDate(date, {weekday: 'short'});
  return `${day} ${date.toTimeString().slice(0, 5)}`;
}
/** Find jobs' next run, from where it runs: the server's own time on our servers, else the one the app computes (lib/schedule.js: this Mac, or GitHub's cron). */
export const searchNextAt = ({hostedOn = false, hostedAt = null, appAt = null} = {}) => (hostedOn ? hostedAt : appAt);
const dayWord = (date, now) => {
  if (date.toDateString() === now.toDateString()) return t('helperMore.hostedToday');
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return date.toDateString() === tomorrow.toDateString() ? t('helperMore.hostedTomorrow') : formatDate(date, {weekday: 'short'});
};
// `kind` 'mail': the value counts checks a day (lib/cadence.js MAIL_HOURS), not hours between runs.
export function scheduleLine(value, nextAt, now = new Date(), kind = '') {
  if (value === undefined || value === null || value === '') return '';
  if (String(value) === '0' || value === 'off') return t('helperFlow.onDemand');
  const every = value === 'daily' || (kind === 'mail' && Number(value) === 1) ? t('helperFlow.runsDaily')
    : kind === 'mail' ? t('helperFlow.runsTimesDaily', {count: value})
      : t('helperFlow.runsEvery', {hours: value});
  const date = nextAt ? new Date(nextAt) : null;
  if (!date || Number.isNaN(date.getTime())) return every;
  return t('helperFlow.scheduleNext', {every, day: dayWord(date, now), clock: date.toTimeString().slice(0, 5)});
}

/** Whether to ask someone on Pro whose Apply for me was turned on with the limit in its words: once, whatever they answer. Pure. */
export const moreDue = ({settings, license} = {}) => license?.kind === 'pro' && !!settings?.setupDone && Number(settings.schedule?.apply) > 0 && autoConfirmed(settings) && !settings.applyAll;
