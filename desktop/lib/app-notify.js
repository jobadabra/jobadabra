// The app's notifications and Recent activity (moved out of main.js, 8 Oct 2026): a notification (a toast with the app in front, the system's behind another app), the run list
// merged from Notion and this Mac, announcing finished runs, and the nudge after two weak job checks. The window and storage are passed as getters.
// Guards: the notify-watch, run-history, few-jobs and activity tests in desktop/test.
import {notificationLanguage} from './notification-language.js';
import * as critical from './critical.js';
import {record as sessionRecord} from './terminals.js';
import {joins, noteFew} from './daily-message.js';
import * as fewJobs from './few-jobs.js';
import * as github from './github.js';
import {keep} from './notice-history.js';
import {forTone} from '../renderer/targets.js';
import * as notifyChannel from './notify-channel.js';
import * as notifyWatch from './notify-watch.js';
import * as pipeline from './pipeline.js';
import * as runHistory from './run-history.js';
import {shownRuns} from './run-rows.js';
import {notCheckedNotice} from './not-checked-notice.js';
import * as telegram from './telegram.js';
import {useBotApi, usePlaceOf} from './waiting-message.js';
import {placeOf} from './waiting-place.js';
import {cloudNextAt, nextAt, nextMailAt} from './schedule.js';
import {nextApplyAt} from './scheduled-apply.js';
import {serversNextAt} from './one-place.js';
import {log as appLog} from './log.js';
import {runState} from './run-state.js';
import {runTone, slotOf, toneOf} from '../renderer/toast-tone.js';

/** Whether a finished stored row belongs to the press still running on this Mac (`running`: pipeline.running()). A minute of slack: Notion keeps start times to the minute. Pure. */
export const ofRunningPress = (run, running) => !!running && !running.waiting && running.where !== 'github' && run.where === 'mac' && !!run.pageId && !run.log
  && Date.parse(run.startedAt) >= Date.parse(running.startedAt) - 60000;

export function createAppNotify(ctx) {
  const {DEMO, Notification, app, getStorage, targets, toWindow, getWindow, showPopup, getRunning = pipeline.running} = ctx;
  useBotApi(telegram.api);   // the waiting-application message reaches the person's own bot through the same sender (lib/waiting-message.js)
  usePlaceOf(placeOf);   // the message groups a job as the Applying screen places it (lib/waiting-place.js)
  // A system notification; clicking it brings the app to the front and, with a target (renderer/targets.js: a page, a section, a run's result, a job's row),
  // opens it. The target may also be a function (the older callers). The same message as a window toast carries the target too.
  // If macOS blocks notifications (common for an app run with npm start: "Electron" is off in System
  // Settings), the same message shows as a toast inside the window, with a one-time hint how to allow them.
  let notificationsBlocked = false;
  // Why (owner, 0.9.93: "too much text in this toast"): how to allow notifications is said once ever, not on every notice or every launch.
  function firstHint() {
    try {
      const storage = getStorage();
      if (storage.settings().notificationsHintAt) return false;
      storage.saveSettings({notificationsHintAt: new Date().toISOString()});
      return true;
    } catch (error) { appLog('notify', 'hint not remembered', {error: error.code || error.name}); return true; }
  }
  function openTarget(target) {
    const clean = targets.clean(target);
    if (clean) toWindow('openTarget', clean);
  }
  // The bell's history (lib/notice-history.js). A file that cannot be written loses the history's line, never the notice itself.
  function remember(notice) {
    try { if (keep(getStorage(), notice)) toWindow('notices'); } catch (error) { appLog('notify', 'not kept in the history', {error: error.code || error.name}); }
  }
  /**
   * One notice, said in one place (owner, 13 Dec 2026): the app in front, a toast; behind another app, a system notification; never both.
   * tone: the toast's kind (renderer/toast-tone.js) (every toast goes by itself; the bell keeps it: lib/notice-history.js). system: always a system notification (an interview in 10 minutes).
   * slot: the kind of news (run:search); a newer toast of a slot takes the older one's place (renderer/pages/startup.js toastMessage).
   * waits: a toast that lets the window's others go first (renderer/toast-place.js whenClear).
   * kind: a run's kind, for its icon in the history (lib/notice-history.js); place: where that history leads when `target` is a function.
   * popup ({yes, no, text, glyph, run, then, atOnce}): it needs the person, so the window shows a pop-up with the action, in front or waiting for their return. `run` is what "yes" does here, `then` what it
   * does in the window (renderer/own-popup.js); atOnce: a click on the notification is that "yes". -> {close()}: the need is over, the pop-up goes.
   */
  // A192: a notice about a session keeps its job's address too, so a click still has somewhere to go once the session is over.
  const withJob = target => { const url = target?.session && !target.job && sessionRecord(target.session)?.url; return url ? {...target, job: url} : target; };
  function notify(title, body, aim = null, tone = 'info', {system = false, popup = null, kind = '', place = null, slot = '', step = '', waits = false} = {}) {
    const target = forTone(withJob(aim), tone);
    if (process.env.JOBADABRA_SMOKE) return {close() {}};
    if (!DEMO) remember({title, body, target: typeof target === 'function' ? place : target, tone, kind});   // before it is shown in any form
    const asked = popup && showPopup({message: title, detail: popup.text || body, buttons: [popup.yes, popup.no], defaultId: 0, cancelId: 1, glyph: popup.glyph, then: popup.then, popup: popup.name});
    asked?.answer.then(said => { if (said === 0) popup.run?.(); });
    const close = () => asked?.close();
    const onClick = asked ? () => { if (popup.atOnce) { close(); popup.run?.(); } } : typeof target === 'function' ? target : () => openTarget(target);
    const toast = missed => { if (!asked) toWindow('toast', {title, body, hint: missed && firstHint(), notice: true, kept: true, ...(step ? {action: {label: step}} : {}), ...(slot ? {slot} : {}), ...(waits ? {waits} : {}), target: typeof target === 'function' ? null : targets.clean(target), tone: toneOf(tone)}); };
    if (!system && getWindow()?.isFocused()) { appLog('notify', asked ? 'pop-up in the window' : 'toast in the window', {title}); toast(false); return {close}; }
    if (!Notification.isSupported() || notificationsBlocked) { appLog('notify', 'window toast only', {title, blocked: notificationsBlocked}); toast(false); return {close}; }
    // Why (7 Nov 2026, desktop localization): callers format trusted platform templates before inserting personal values; sinks preserve the finished message.
    const note = new Notification({title, body, silent: false});
    note.on('click', () => { getWindow()?.show(); getWindow()?.focus(); onClick(); });
    // Titles only in the log, never the body (it can name an employer or an interview).
    notifyWatch.watch(note, {
      onShown: () => appLog('notify', 'shown by macOS', {title}),
      onFailed: () => { const first = !notificationsBlocked; notificationsBlocked = true; appLog('notify', 'macOS refused it: window toast instead', {title}); toast(first); },
      onMissing: () => {
        appLog('notify', 'macOS never showed it within 10 s (notifications not allowed for this app?): window toast and Dock bounce instead', {title, dev: !app.isPackaged});
        toast(true);
        if (!getWindow()?.isFocused()) app.dock?.bounce('informational');
      },
      // It was shown after all: the window's copy is taken back, unless the person is already looking at the window.
      onLate: ms => {
        appLog('notify', 'shown by macOS after the wait', {title, ms});
        if (!asked && !getWindow()?.isFocused()) toWindow('toastGone', {title, body});
      }});
    note.show();
    return {close};
  }

  // Recent activity: Notion's run history merged with this Mac's own runs and the jobs just sent to GitHub.
  // A run going on in GitHub can be stopped too, once Actions has listed it (its address carries the run id): Stop cancels it there.
  function cloudStop(run) {
    const githubRun = github.runIdOf(run?.runUrl || run?.url);
    return githubRun && getStorage().settings().cloud?.repo ? {...run, stoppable: true, githubRun} : run;
  }
  function activity() {
    runState.pendingCloud = runState.pendingCloud.filter(job => Date.now() - job.id < 10 * 60000);
    const local = pipeline.runs(getStorage());
    const {runs, live, waiting} = runState.notionRuns ? runHistory.merge(runState.notionRuns, local, runState.pendingCloud) : {runs: local, live: runState.pendingCloud[0] || null, waiting: runState.pendingCloud};
    runState.pendingCloud = waiting;
    const settings = getStorage().settings();
    const cloud = cloudNextAt(settings);  // Always on: GitHub's schedule (the Mac's own is off then)
    return {runs: shownRuns(runs), running: getRunning() || cloudStop(live), queued: pipeline.queued(), lastSearchAt: settings.lastSearchAt || null, lastSearchOk: settings.lastSearchOk, lastSearchStartedAt: settings.lastSearchStartedAt,
      nextStep: settings.nextStep || null,   // what the newest Find jobs run's card says comes next (plan P3; read fresh at each redraw, renderer/pages/next-step-line.js)
      nextSearchAt: serversNextAt() ?? nextAt(settings) ?? cloud.search, nextMailAt: nextMailAt(settings) ?? cloud.mail,
      nextReadyAt: nextApplyAt(settings, 'ready'), nextApplyAt: nextApplyAt(settings, 'apply'),
      cloud: !!settings.cloud?.repo, historyLoaded: !!runState.notionRuns,  // false until the run history was read from Notion
      busy: critical.labels()};  // the app's own work under way (the start-up move into Notion…): its engine steps take the run lock too
  }

  // While the app is open, every finished job is announced once, wherever it ran (this Mac, GitHub, a Telegram button), and only from here.
  // Why (12 Dec 2026, owner's picture: one More employers run, two pop-ups): the window announced runs too, by its own poll, so a run that ended with the
  // window behind was said twice. Now the window in front (or a demo, which never sends a system notification) is handed the run and says it itself.
  const announced = new Set();
  let announcing = false;
  function announceRuns() {
    const {runs: listed, running} = activity();
    // Why (14 Dec 2026, owner's picture: one search, "finished with warnings" and then "ended at the time limit"): the engine closes its stored row before the press ends (its employer steps follow), and
    // that row has another id than the press's own record. While a press runs on this Mac, a row of its time with no record here is the press's: it is said once, when the press ends.
    const runs = listed.filter(run => !ofRunningPress(run, running));
    if (!announcing) { runs.forEach(run => announced.add(run.id)); announcing = true; return; }  // history, not news
    const few = dueNudge(runs);
    for (const run of runs) {
      if (announced.has(run.id)) continue;
      announced.add(run.id);
      if (Date.now() - Date.parse(run.endedAt || run.startedAt) > 5 * 60000) continue;
      if (run.kind === 'prepare' && run.where === 'mac') continue;  // prepareKit gives its own ("Press Apply…")
      // Why (1 Jan 2027, seen in real use): "Insight had problems" here for the other Mac's run, while this one's insight ran fine. The list still shows it.
      if ((run.ok === false || run.off) && runHistory.otherMacs(getStorage(), run)) continue;
      const more = few?.found.runId === run.id;   // few new jobs: said in this run's own notice, never a second one beside it
      if (more) few.said = true;
      announce(run, more);
    }
    if (few) nudgeFewJobs(few);
  }
  // One ended run, said once: handed to the window in front (it draws the toast), else a notification. more: its words also say there were few new jobs.
  function announce(run, more) {
    if (DEMO || getWindow()?.isFocused()) { toWindow('runEnded', more ? {...run, fewJobs: true} : run); return; }
    const locale = notificationLanguage(getStorage());
    const note = notCheckedNotice(run, locale) || runHistory.notice(run, locale);
    if (note) notify(note.title, more ? fewJobs.joined(note.body, locale) : note.body, note.target, runTone(run), {kind: run.kind, slot: slotOf(run)});   // a click opens that run's result
  }

  // Two jobs checks in a row with few new jobs (lib/few-jobs.js): once per streak, open that run's "Few new jobs" box; a dot on Strategy;
  // one Telegram line at most weekly (Always on users are rarely in the app).
  function dueNudge(runs) {
    if (DEMO) return null;   // demo runs are fictional, and a prompt would land in the middle of the demo window's tests
    const found = fewJobs.streak(runs);
    const what = fewJobs.due(found, getStorage().settings());
    return what.notify ? {found, what, said: false} : null;
  }
  function nudgeFewJobs({found, what, said: joined}) {
    getStorage().saveSettings({fewJobsNudgedFor: found.runId, ...(what.telegram ? {fewJobsTelegramAt: Date.now()} : {})});
    const said = fewJobs.words(found, notificationLanguage(getStorage()));
    appLog('advice', 'few new jobs nudge', {run: found.runId, counts: found.counts.join(','), telegram: what.telegram, decidedBy: 'two weak checks in a row'});
    if (!joined) notify(said.title, said.body, {run: found.runId}, 'warn', {slot: slotOf({kind: 'search'})});
    toWindow('few-jobs', {runId: found.runId});
    const token = getStorage().secret('TELEGRAM_BOT_TOKEN'), chat = getStorage().settings().telegramChatId;
    if (what.telegram) noteFew(getStorage(), found);   // the daily message says it where a channel has joined
    if (what.telegram && !DEMO && !joins(getStorage(), 'email')) notifyChannel.sendEmail(getStorage(), {subject: said.title, text: said.telegram}).catch(() => {});   // the e-mail form, when e-mail is chosen
    if (what.telegram && token && chat && !DEMO && !joins(getStorage(), 'telegram') && notifyChannel.channelsOf(getStorage()).includes('telegram')) {
      telegram.api(token, 'sendMessage', {chat_id: chat, text: said.telegram})
        .catch(error => appLog('advice', 'few new jobs Telegram line not sent', {error: error.message}));
    }
  }
  return {notify, activity, announceRuns};
}
