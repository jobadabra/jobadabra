// Puts the one daily message (lib/daily-message.js) on this computer: where its parts come from (the job list, the forms held, Focus), how it reaches our site and the person's bot, and when it looks (every 5 minutes, and at once when
// the person saves how they want to be told). Not for the twin, the demo, tests, CI or smoke runs. Guard: test/unit/main/daily-message.test.js.
import {rowCheck} from './apply-readiness.js';
import {realInstall} from './cloud-on.js';
import {cameBack, createDailyMessage, keepDaily} from './daily-message.js';
import {dailyParts} from './daily-parts.js';
import {log as appLog} from './log.js';
import {allowed} from './mail-choices.js';
import {notificationLanguage} from './notification-language.js';
import * as notifyChannel from './notify-channel.js';
import * as notionGate from './notion-gate.js';
import * as pipeline from './pipeline.js';
import {givenUpSince} from './scheduled-unread.js';
import {startable} from '../renderer/open-to-apply.js';
import {readyGroups} from '../renderer/ready-groups.js';
import * as terminals from './terminals.js';
import {sendBot} from './waiting-message.js';
import {applyOf} from '../renderer/apply-settings-model.js';

const DAY = 24 * 3600 * 1000, WIDE_READ = 5000, FIRST_MS = 2 * 60 * 1000, LOOK_MS = 5 * 60 * 1000;

/** The jobs found since `since` that the person has not decided on. A row with only a date counts until that day is over (what was told already is known by its key). Pure. */
export const matchesSince = (jobs, since) => jobs.filter(job => job.status === 'unreviewed' && Date.parse(job.first_seen_at) + (String(job.first_seen_at).length === 10 ? DAY : 0) > since);

/** What waits, read now. A list that cannot be read throws: nothing is said rather than half of it. */
export async function gatherParts(storage, {since, sent, few}, {jobs = pipeline.jobs, focus = pipeline.focus, sessions = terminals, tracking = notionGate.tracking, now = Date.now} = {}) {
  const {jobs: rows} = await jobs(storage, WIDE_READ), by = new Map(rows.map(job => [job.url, job]));
  const read = tracking(storage) ? await focus(storage) : {ok: true, focus: {items: []}};
  if (!read.ok) throw new Error('Focus was not read');
  // The forms given up, of jobs the person can still apply to, as the run's report has them (lib/scheduled-report.js givenUp).
  const going = new Set(sessions.list().map(session => session.url));
  const unread = givenUpSince(storage.settings(), since || now() - DAY).map(url => by.get(url)).filter(job => job && startable(job, {allowIneligible: applyOf(storage.settings()).allowIneligible}) && !going.has(job.url));
  // Tailored CVs get their line when the app tailors by itself: one the person just made is no news to them.
  const settings = storage.settings?.();
  return dailyParts({locale: notificationLanguage(storage), groups: readyGroups(rows, sessions.list(), url => rowCheck(by.get(url), settings?.acceptConsents), {allowIneligible: applyOf(settings).allowIneligible}), focus: read.focus.items || [], mail: (read.focus.mail || []).filter(each => Date.parse(each.at) > (since || now() - DAY)), matches: matchesSince(rows, since || now() - DAY), sent, few, unread});
}

/** Starts the looks (main's, once). `app`: Electron's, for "the person used the window". */
export function startDailyMessage(storage, {app, real = realInstall(), after = setTimeout, every = setInterval, fetcher = globalThis.fetch} = {}) {
  if (!real) return null;
  const current = createDailyMessage(storage, {gather: given => gatherParts(storage, given), channels: () => notifyChannel.channelsOf(storage), allowed: row => allowed(storage, row),
    site: (method, body) => notifyChannel.call(storage, method, '/api/notify/daily', body, fetcher), bot: (text, extra) => sendBot(storage, text, extra)});
  keepDaily(current);
  app?.on('browser-window-focus', () => cameBack(storage));
  const look = () => { if (storage.settings().setupDone) current.tick().catch(error => appLog('daily', 'look failed', {error: error.message})); };
  after(look, FIRST_MS);
  every(look, LOOK_MS);
  return current;
}
