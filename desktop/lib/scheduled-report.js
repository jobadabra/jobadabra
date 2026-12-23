// The one report of a scheduled run (Ready to send, Apply for me; plan docs/superpowers/plans/2026-12-13-scheduled-apply.md): when its forms are done, one record in this Mac's run history, which
// lib/app-notify.js announceRuns says once like any finished run (#4617), and the same words by the person's e-mail and Telegram.
// Invariants: a run ends when every application it started is filled and held, handed to the person, sent or gone, read from the applications themselves, never after a fixed wait; the numbers are the
// Ready to send tab's own groups (renderer/ready-groups.js), and "sent" is only a press the site confirmed (one without a confirmation has its own number); nothing new since the last report = nothing at all (a form given up is new once: lib/scheduled-unread.js); a run is struck off before its report goes, so a
// crash loses a report and never repeats one; two runs due at the same time are one report, sent when the later one ended; a form an earlier run of the app held is never called ready. Guard: test/unit/main/scheduled-report.test.js.
import {createHash} from 'node:crypto';
import {scheduledWords} from '../i18n/scheduled-words.js';
import {notificationText} from '../i18n/user-notifications.js';
import {readyGroups} from '../renderer/ready-groups.js';
import {rowCheck} from './apply-readiness.js';
import {joins} from './daily-message.js';
import {log as appLog} from './log.js';
import {allowed} from './mail-choices.js';
import {notificationLanguage} from './notification-language.js';
import * as notifyChannel from './notify-channel.js';
import * as pipeline from './pipeline.js';
import {began, bookOf, expect, writeBook} from './scheduled-sessions.js';
import {takeGivenUp} from './scheduled-unread.js';
import * as terminals from './terminals.js';
import {sendBot} from './waiting-message.js';
import {applyOf} from '../renderer/apply-settings-model.js';
import {startable} from '../renderer/open-to-apply.js';

const ENDED = new Set(['needs_user_handoff', 'manual_submit_required', 'receipt_confirmed']);
const WIDE_READ = 5000, TRIES = 3, HOUR_MS = 3600 * 1000;
// Why (13 Dec 2026, owner: both 09:00 messages joined into one): how long a finished run waits for the other while nothing at all moves there. A form that hangs while it is filled has no limit of its own; the longest
// one the app puts on any other step is 5 minutes (lib/cloud-auto.js GIVE_UP_MS), so twice that without one step is a run that will not end by itself.
export const STILL_MS = 10 * 60 * 1000;
const APP_STARTED = Date.now() - process.uptime() * 1000;

const stale = (session, started) => Date.parse(session.startedAt) < started;   // an earlier run of the app held it: its window is gone, and the start-up sweep is about to hand it over

/** Whether nothing more will happen to an application by itself. `session`: its Applying record, null when it left the list. Pure. */
export function settled(session, started = 0) {
  if (!session || session.outcome) return true;
  const state = session.background?.state;
  return ENDED.has(state) || (state === 'ready_for_review' && !stale(session, started));
}

// The tab's groups a report speaks of: u = pressed, no confirmation came, s = filled and waiting, a = can be sent automatically, n = needs the person. With Apply for me in it, 'a' is left out: its next runs send those jobs. Pure.
const saidBy = kinds => ['u', ...(kinds.includes('ready') ? ['s'] : []), ...(kinds.includes('apply') ? [] : ['a']), 'n'];

/** The numbers a report says, from the tab's groups. `kinds`: 'ready', 'apply', or both when they ran together. Pure. */
export const tallyOf = (kinds, groups, sent = 0) => {
  const said = saidBy(kinds);
  return {unsure: groups.unsure.length, ready: said.includes('s') ? groups.submit.length : 0, sent, auto: said.includes('a') ? groups.auto.length : 0, needs: groups.needs.length};
};

const NAMED = 10;   // jobs named per group; the tally has the whole count
/** The jobs behind the numbers, for the run's panel: [{group: 'sent' | 'unsure' | 'ready' | 'auto' | 'needs' | 'unread', title, company, url}], only the groups the report says. Pure. */
export function jobsOf(kinds, groups, sent = [], unread = []) {
  const said = saidBy(kinds), named = (group, list) => list.slice(0, NAMED).map(({title = '', company = '', url = ''}) => ({group, title, company, url}));
  const of = list => list.map(({session, job}) => session || job);
  return [...named('sent', sent), ...named('unsure', of(groups.unsure)), ...(said.includes('s') ? named('ready', of(groups.submit)) : []), ...(said.includes('a') ? named('auto', of(groups.auto)) : []),
    ...named('needs', of(groups.needs)), ...named('unread', unread)];
}

const keyOf = (group, url) => `${group}:${createHash('sha1').update(String(url)).digest('hex').slice(0, 10)}`;
/** One short key per job and group, so two reports compare without keeping addresses. A refilled place is another session, so a new key. Pure. */
export const keysOf = (kinds, groups) => {
  const all = {u: groups.unsure.map(({session}) => `u:${session.id}`), s: groups.submit.map(({session}) => `s:${session.id}`), a: groups.auto.map(({job}) => keyOf('a', job.url)), n: groups.needs.map(({session, job}) => keyOf('n', (session || job).url))};
  return saidBy(kinds).flatMap(group => all[group]);
};

/** -> {expect(kind, jobs), began(run, urls), together(on), step(), look()}; `look` is called every few seconds and reads only memory and settings until a run ended. Everything else is injectable for tests. */
export function createScheduledReport(storage, {list = pipeline.jobs, sessions = terminals, started = APP_STARTED, clock = Date.now, log = appLog,
  addRun = run => pipeline.saveRuns(storage, [run, ...pipeline.runs(storage)]), channels = () => notifyChannel.channelsOf(storage),
  sendEmail = mail => allowed(storage, mail.mail) && notifyChannel.sendEmail(storage, mail), sendTelegram = text => sendBot(storage, text)} = {}) {
  let busy = false, open = null, steps = 0;   // open: the time both rows are running for now
  const seen = new Map(), failed = new Map();   // run id -> how often its jobs could not be read

  // Why (13 Dec 2026, owner: "One a day, joined"; 14 Dec, asked via AskUserQuestion, a Submit the site did not confirm: "At once (Recommended)"): where a channel has the daily message, only a new unconfirmed Submit still goes at once,
  // at most one an hour; the rest of the run waits for 10:00. `unsure`: how many are new since the last report.
  async function tell(tally, kinds, unsure) {
    const daily = channels().filter(name => joins(storage, name)), old = channels().filter(name => !daily.includes(name));
    await say(old, tally, kinds);
    if (!unsure || !daily.length || clock() - (Date.parse(storage.settings().unsureMessageAt) || 0) < HOUR_MS) return;
    storage.saveSettings({unsureMessageAt: new Date(clock()).toISOString()});
    await say(daily, {unsure}, kinds);
  }
  async function say(by, tally, kinds) {
    const locale = notificationLanguage(storage), {title, body} = scheduledWords(tally, locale);
    const rows = [tally.sent && 'app-applied', tally.ready && 'app-ready', !tally.sent && !tally.ready && 'app-needs-you'].filter(Boolean);
    const mail = rows.find(row => allowed(storage, row)) || rows[0];   // the row whose switch the person holds it by (lib/mail-choices.js): a joined report goes when either one is on
    const buttons = [{text: notificationText(locale, 'open'), url: 'https://www.jobadabra.top/open?view=sessions'}];
    const done = await Promise.all([by.includes('email') && (() => sendEmail({subject: title, text: body || title, buttons, urgent: true, mail})), by.includes('telegram') && (() => sendTelegram([title, body].filter(Boolean).join('\n')))]
      .map(send => Promise.resolve().then(() => send && send()).catch(() => false)));
    log('apply', 'scheduled run reported', {kind: kinds.join('+'), ...tally, ...(tally.unread ? {unread: tally.unread.length} : {}), email: !!done[0], telegram: !!done[1]});   // a count, never the names: Send feedback takes the log's last lines (feedback-bundle.js)
  }

  // The jobs whose form is no longer tried, as the report names them: only those the person can still apply to.
  function givenUp(jobs) {
    const {allowIneligible} = applyOf(storage.settings()), found = new Set(takeGivenUp(storage));
    return jobs.filter(job => found.has(job.url) && startable(job, {allowIneligible}) && !sessions.byUrl(job.url)).map(({title = '', company = ''}) => ({title, company}));
  }

  // `runs`: one run, or both of the same time.
  async function finish(runs) {
    const ids = runs.map(run => run.id), kinds = runs.map(run => run.kind), key = ids.join();
    let jobs = [], unread = false;
    try { ({jobs} = await list(storage, WIDE_READ)); } catch (error) {
      const times = (failed.get(key) || 0) + 1;
      failed.set(key, times);
      log('apply', 'scheduled report: the jobs were not read', {kind: kinds.join('+'), times, error: String(error?.message || error).slice(0, 200)});
      if (times < TRIES) return;
      unread = true;   // the forms held and the applications sent are the app's own facts: still said, without the jobs only checked
    }
    const strike = patch => writeBook(storage, {runs: bookOf(storage).runs.filter(each => !ids.includes(each.id)), ...patch});
    const held = sessions.list().filter(session => !(session.background?.state === 'ready_for_review' && stale(session, started)));
    const settings = storage.settings?.();
    const groups = readyGroups(jobs, held, url => rowCheck(jobs.find(job => job.url === url), settings), {allowIneligible: applyOf(settings).allowIneligible});
    const items = bookOf(storage).items.filter(item => ids.includes(item.run)), sentItems = items.filter(item => item.sent), sent = sentItems.length;
    // Why (13 Dec 2026, the first run on our servers): its row said "this Mac". Read from the run's own record: a sent application has left the list by now.
    const ours = items.length > 0 && items.every(item => item.server);
    const named = unread ? [] : givenUp(jobs);   // the jobs were not read: named by a later report
    const waiting = runs.reduce((sum, run) => sum + (run.waits || 0), 0), tally = {...tallyOf(kinds, groups, sent), ...(waiting ? {waiting} : {}), ...(named.length ? {unread: named} : {})}, keys = keysOf(kinds, groups), {last} = bookOf(storage);
    if (!sent && !named.length && keys.every(each => last.includes(each))) { strike({}); log('apply', 'scheduled run: nothing new to report', {kind: kinds.join('+')}); return; }
    const kept = unread ? last : last.filter(each => !saidBy(kinds).includes(each[0]));   // the groups this report did not say stay as the last one said them
    strike({last: [...new Set([...kept, ...keys])]});
    const at = new Date(clock());
    addRun({id: at.getTime(), kind: kinds.includes('ready') && !sent ? 'readyToSend' : 'applyForMe', trigger: 'schedule', where: ours ? 'cloud' : 'mac', startedAt: new Date(Math.min(...ids)).toISOString(), endedAt: at.toISOString(), ok: true, tally,
      jobs: jobsOf(kinds, groups, sentItems.map(item => ({...sessions.record(item.id), url: item.url})), named)});
    await tell(tally, kinds, keys.filter(each => each.startsWith('u:') && !last.includes(each)).length);
  }

  const ended = run => !run.starting && bookOf(storage).items.filter(item => item.run === run.id).every(item => item.sent || settled(sessions.get(item.id), started));
  // Whether the other run of the same time still moves: its applications' states and the schedule's own steps, compared with the last look.
  function moving(slot, runs) {
    const ids = new Set(runs.map(run => run.id)), sign = JSON.stringify([steps, runs, bookOf(storage).items.filter(item => ids.has(item.run)).map(item => [item.sent, sessions.get(item.id)?.background?.state])]);
    if (seen.get(slot)?.sign !== sign) seen.set(slot, {sign, at: clock()});
    return clock() - seen.get(slot).at < STILL_MS;
  }

  async function look() {
    if (busy) return;
    busy = true;
    try {
      // A quit while the batch was starting: the applications it did start are found by their address.
      for (const run of bookOf(storage).runs) if (run.starting && run.id < started) began(storage, run.id, bookOf(storage).items.filter(item => item.run === run.id && Date.parse(sessions.byUrl(item.url)?.startedAt) >= run.id).map(item => item.url), sessions);
      const {runs} = bookOf(storage);
      for (const slot of new Set(runs.map(run => run.slot || run.id))) {
        const together = runs.filter(run => (run.slot || run.id) === slot), done = together.filter(ended);
        if (!done.length || ((done.length < together.length || open === slot) && moving(slot, together))) continue;
        seen.delete(slot);
        await finish(done);   // one that stopped moving is left: it reports itself if it ever ends
      }
    } catch (error) { log('apply', 'scheduled report failed', {error: String(error?.message || error).slice(0, 200)}); } finally { busy = false; }
  }
  return {expect: (kind, jobs) => expect(storage, kind, jobs, clock(), open), began: (run, urls, how) => began(storage, run, urls, sessions, how), look,
    /** Both rows are due now: until `together(false)` their runs are one report. */ together: on => { open = on ? clock() : null; }, /** The schedule did one more step (a job checked). */ step: () => { steps++; }};
}
