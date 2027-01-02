// Searches, Gmail checks and the day's insight on the chosen schedule (Settings → How often) while the app is open, and catches up after the Mac wakes from sleep.
import {retryDue} from './ai-retry.js';
import {awakeNow, sleptMs, WAKE_SETTLE_MS} from './awake.js';
import {cadence, MAIL_HOURS} from './cadence.js';
import {mailEnding} from './everyday-flows.js';
import {log as appLog} from './log.js';

export const EVERY_HOURS = 4;  // default; the user picks it in Settings → How often


// When the next scheduled search is due (ms), or null when none is scheduled on this Mac.
export function nextAt(settings) {
  if (settings.autoSearch === false || !settings.setupDone || settings.cloud?.repo) return null; // cloud runs instead
  if (!settings.lastSearchAt) return null;  // the first search starts when the person presses Find jobs on the Jobs card
  const hours = cadence(settings).search;
  if (!hours) return null;  // searches only when asked
  return Date.parse(settings.lastSearchAt) + hours * 3600 * 1000;
}

export function due(settings, now = Date.now()) {
  const next = nextAt(settings);
  return next != null && now >= next;
}

/** With our servers searching, this Mac still owes its signed-in LinkedIn read (the session never leaves it): once per search time, by its own mark. */
export function linkedinDue(settings, now = Date.now()) {
  return due(settings, now) && now - (Date.parse(settings.linkedinScheduledAt) || 0) >= cadence(settings).search * 3600 * 1000;
}

// The next Gmail check (ms): the first of the chosen times of day (Settings → How often, this Mac's time
// zone) after the last check; in the past = due now. The first one runs soon after setup. null when off
// or when the cloud does it.
export function nextMailAt(settings, now = Date.now()) {
  if (!settings.setupDone || settings.cloud?.repo) return null;
  const hours = MAIL_HOURS[cadence(settings).mail];
  if (!hours) return null;
  const last = Math.max(0, ...[settings.lastMailAt, settings.mailSkippedAt].filter(Boolean).map(Date.parse));   // skipped: Gmail not connected (lib/scheduled-mail.js)
  const slots = [];
  for (let day = -1; day <= 2; day++) {
    for (const hour of hours) {
      const at = new Date(now);
      at.setDate(at.getDate() + day);
      at.setHours(hour, 0, 0, 0);
      slots.push(at.getTime());
    }
  }
  return slots.sort((a, b) => a - b).find(at => at > last);
}
export const mailDue = (settings, now = Date.now()) => { const next = nextMailAt(settings, now); return next != null && now >= next; };

// The day's insight, asked by the app itself while our servers run the search (that search's own --insight rides on a Mac search that no longer runs then).
// Once per UTC day, from 04:00 UTC like the engine's own rule (src/ai/insights.py SEND_HOUR_UTC; the engine is the second lock: one a day whoever asks).
// lastInsightAt marks the ask, as lastMailAt does for Gmail: a failed ask waits for the next UTC day, but a busy AI's is made again the same day (lib/ai-retry.js). Not when GitHub runs the search (its run carries the insight).
export const INSIGHT_HOUR_UTC = 4;
/** Whether the app should ask for today's insight now: setup done, no GitHub repo, Reports not 'off', 04:00 UTC passed and not asked yet this UTC day (settings.lastInsightAt). Pure. */
export function insightDue(settings, now = Date.now()) {
  if (!settings.setupDone || settings.cloud?.repo || cadence(settings).insights === 'off') return false;
  if (new Date(now).getUTCHours() < INSIGHT_HOUR_UTC) return false;
  if (retryDue(settings.insightRetry, now)) return true;   // the AI was busy: its own try again
  return !settings.lastInsightAt || new Date(settings.lastInsightAt).toISOString().slice(0, 10) !== new Date(now).toISOString().slice(0, 10);
}

const EVERY_MS = 10 * 60 * 1000, SETTLE_MS = 5 * 60 * 1000;
// Every 10 minutes (and after waking): a due search, then a due Gmail check. Neither is announced before it starts (owner, 13 Dec 2026: the notice a minute ahead said nothing to act on); what it found is.
// online(): false while no host can be reached. Then nothing starts, so a search is not counted and not shown; it is asked again every minute until the network is back.
// Why (owner, 14 Dec 2026, asked via AskUserQuestion: "Yes, same PR"): at least 7 scheduled searches ran with no network, 5 of them ended after 2 s as failed, and each one
// counted as the search of those 4 hours.
// covered(): true while our servers run the search (lib/one-place.js): then this Mac does not search, reads only signed-in LinkedIn, and asks for the day's insight instead.
// answers(): one small request to our site got an answer. A name that resolves is not enough: on 24 Dec 2026 the names resolved (from the cache) while every read said "fetch failed".
// settled(): true once the app's own start-up work is done (no engine process runs). The search the app catches up at its start waits for two quiet looks in a row, at most
// SETTLE_MS; never a later check, never the person's own Find jobs press. While it waits, the window says "due now", as for any check a few minutes past its time.
// Why (A306, 24 Dec 2026, coordinator 27: "yes, build it as you propose"): after a restart the caught-up search started beside the start-up reads (load 708), spent 97 s of its 3 minutes before it read anything, and scored 0 of 769. Only the search waits: `upkeep` (our servers search, this Mac only looks over its applications) runs no search and does not.
export function startSchedule(storage, {search, mail = async () => {}, insight = async () => {}, upkeep = async () => {}}, powerMonitor,
  {linkedin = async () => {}, firstCheck = 30 * 1000, covered = async () => false, online = async () => true, retryMs = 60 * 1000, clock = Date.now,
    mailBusy = () => false, settled = () => true, answers = async () => true, settleMs = SETTLE_MS, settleEvery = 1000, pause = ms => new Promise(done => setTimeout(done, ms))} = {}) {
  let busy = false, retry = null, mailRetry = null, stopped = false, atStart = true;
  const settle = async () => {
    const since = clock();
    let quiet = 0, net = null;
    while (!stopped && quiet < 2 && clock() - since < settleMs) {
      net = settled() ? await answers() : null;   // our site is asked only once the app is quiet
      quiet = net ? quiet + 1 : 0;
      if (quiet < 2) await pause(settleEvery);
    }
    appLog('schedule', 'the search caught up at start waited for the start-up work', {waitedMs: clock() - since, settled: quiet >= 2, siteAnswered: net});
    return net !== false;   // false: the app was quiet and our site still did not answer: no network, so nothing starts (as with no name resolving)
  };
  const wakeMark = now => ({awakeAt: awakeNow(now), slept: sleptMs(now)});
  const mailRetryReady = (settings, now) => {
    if (!mailRetry) return false;
    if (nextMailAt(settings, now) == null || settings.lastMailAt !== mailRetry.lastMailAt) { mailRetry = null; return false; }
    const mark = wakeMark(now);
    // A short nighttime wake does not carry any time over to the next one.
    if (mark.slept !== mailRetry.slept) Object.assign(mailRetry, mark);
    return mark.awakeAt - mailRetry.awakeAt >= WAKE_SETTLE_MS && !mailBusy();
  };
  const runDueMail = async () => {
    if (stopped || mailRetry || !mailDue(storage.settings())) return;
    const answer = await mail();
    if (answer?.run?.trigger === 'schedule' && mailEnding(answer.run).reason === 'slept') {
      mailRetry = {...wakeMark(clock()), lastMailAt: storage.settings().lastMailAt};
    }
  };
  // The due search: the one caught up at start waits for the start-up work first (settle). -> false when it must wait for the network instead.
  const searchNow = async () => {
    // Why (1 Jan 2027): a lookup can answer from the cache with no connection; a real user's Mac ran 21 searches that reached nothing. So every scheduled search asks, not only the start's.
    if (!await (atStart ? settle() : answers())) { if (!stopped) { if (!retry) appLog('schedule', 'no network: no site answered; the search waits for it'); later(); } return false; }
    if (!stopped) await search();
    return true;
  };
  // What this Mac still does itself while our servers run the search: the rules on its applications (lib/covered-upkeep.js), its signed-in LinkedIn read, the day's insight.
  const whileCovered = async () => {
    if (!stopped) await upkeep();
    if (!stopped && linkedinDue(storage.settings())) await linkedin();
    if (!stopped && insightDue(storage.settings(), clock())) await insight();
  };
  // -> whether the network answers; without it the search and the Gmail check wait, asked again every minute.
  const connectedNow = async () => {
    const connected = await online();
    if (stopped) return false;
    if (!connected) {
      if (!retry) appLog('schedule', 'no network: the search and the Gmail check wait for it');
      later();
      return false;
    }
    clearTimeout(retry);
    retry = null;
    return true;
  };
  const later = () => { clearTimeout(retry); retry = setTimeout(check, retryMs); };
  const check = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      const settings = storage.settings(), now = clock();
      const retryMail = mailRetryReady(settings, now);
      // Why (20 Dec 2026, #4995): saved search and mail slots are wall dates. The injected insight and wake clock can be on another date.
      if (!retryMail && !due(settings) && (mailRetry || !mailDue(settings)) && !insightDue(settings, now)) return;
      if (!await connectedNow()) return;
      // Check again after the network probe. Consume this attempt before starting it, even if it also sleeps.
      const retrying = retryMail && mailRetryReady(storage.settings(), clock());
      if (retrying) { mailRetry = null; await mail(); }
      const servers = (due(storage.settings()) || insightDue(storage.settings(), clock())) && await covered();
      if (!stopped && due(storage.settings()) && !servers && !await searchNow()) return;
      if (!retrying) await runDueMail();
      if (servers) await whileCovered();
      const at = Date.parse(storage.settings().insightRetry?.at || '') - clock();   // the try lands at the minute the person was told, not at the next 10-minute check
      if (at > 0 && at < EVERY_MS) setTimeout(check, at);
    } finally {
      busy = false;
      if (!retry) atStart = false;   // a start that waited for the network is still the start
      if (!stopped && mailRetry) later();
    }
  };
  const timer = setInterval(check, EVERY_MS);
  powerMonitor?.on('resume', () => setTimeout(check, WAKE_SETTLE_MS)); // give the network a minute after waking
  setTimeout(check, firstCheck);
  return {stop: () => { stopped = true; clearInterval(timer); clearTimeout(retry); }};
}

// Always on: when GitHub runs each job next, from the schedule the app wrote to the user's repo (lib/cadence.js
// crons: jobs checks at :30 from 07:30, Gmail on the hour), in this Mac's time zone.
// GitHub may start a scheduled run some minutes late. {search, mail}: ms or null (off).
export function cloudNextAt(settings, now = Date.now()) {
  if (!settings.cloud?.repo) return {search: null, mail: null};
  const {search, mail} = cadence(settings);
  const next = times => {
    for (let day = 0; day <= 8; day++) {
      for (const [hour, minute] of [...times].sort((a, b) => a[0] * 60 + a[1] - b[0] * 60 - b[1])) {
        const at = new Date(now);
        at.setDate(at.getDate() + day);
        at.setHours(hour, minute, 0, 0);
        if (at.getTime() > now) return at.getTime();
      }
    }
    return null;
  };
  const searchHours = search === 24 ? [7] : search > 0 ? Array.from({length: 24 / search}, (_, i) => (7 + i * search) % 24) : [];
  return {
    search: searchHours.length ? next(searchHours.map(hour => [hour, 30])) : null,
    mail: MAIL_HOURS[mail] ? next(MAIL_HOURS[mail].map(hour => [hour, 0])) : null,
  };
}
