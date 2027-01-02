// The app's background jobs at start-up (moved out of main.js, 8 Oct 2026): the one-time move of user data left on this Mac to Notion, the update check, the
// timers (the focus reminder, the run announcements), resuming the queue and the Always-on checks. main.js passes in the services they share.
// Guards: the update, queue and focus-reminder tests in desktop/test.
import * as backup from './backup.js';
import * as critical from './critical.js';
import * as aiFree from './ai-free.js';
import * as github from './github.js';
import * as migrate from './migrate.js';
import * as notionGate from './notion-gate.js';
import {startOldCancels} from './old-cancels.js';
import * as pipeline from './pipeline.js';
import {hasChildren} from './pipeline-run.js';
import * as poolShare from './pool-share.js';
import * as reminders from './interview-reminders.js';
import {notificationLanguage} from './notification-language.js';
import * as runHistory from './run-history.js';
import {coveredUpkeep} from './covered-upkeep.js';
import {refreshRights} from './rights-refresh.js';
import * as startupMove from './startup-move.js';
import * as telegramCloud from './telegram-cloud.js';
import * as viewCache from './view-cache.js';
import {backgroundApplyFor, watchStalled} from './background-apply-controller.js';
import {e2eMs} from './e2e-timing.js';
import {log as appLog} from './log.js';
import {bindJobKey, sendOwnerFor} from './send-owner.js';
import {readLinks} from './store-push-read.js';
import {resumeDelay, scheduleResume} from './resume-queue.js';
import {networkUp, siteAnswers} from './network-up.js';
import {serversRunSearch} from './one-place.js';
import {startSchedule} from './schedule.js';
import {scheduledMail} from './scheduled-mail.js';
import {gmailConnected} from './gmail-offer.js';
import {googleSecrets} from './google-keys.js';
import {startScheduledApply} from './scheduled-apply.js';
import {askInstalledTwice} from './two-installs-notice.js';
import {startDailyMessage} from './daily-wire.js';
import {watchOrphans} from './orphans.js';
import {settleOwed} from './owed-sends.js';
import {markAppliedOf} from './cloud-auto-wire.js';
import {watchSleep, startHeartbeat} from './awake.js';

import {runState} from './run-state.js';
import {isTwin} from './twin.js';
import {startDailyCounts} from './learning-day.js';
import {startLearnLater} from './learn-later.js';
import {mailAfterSendParts, startMailAfterSend} from './mail-after-send.js';
import {mailPushParts, startMailPush} from './mail-push.js';
import {startDeviceProof} from './device-proof.js';
import {watchUnreached} from './unreached-forms.js';
import {takeUpdateRecovery} from './update-apply-recovery.js';
import {tellContinuing} from './background-continue-notice.js';

/** The start's look for the forms the last run left open, then the toast that says how many go on. It waits for the start-up `moves` only when they can still change a job's row (`touchJobs`). */
function lookForCutOff({storage, moves, touchJobs, toWindow}) {
  const apply = backgroundApplyFor(storage);
  // After the moves, beside the look: sent Sends of the last week whose reservation a quit cut off get it (send-at-once; the store logs each failure; it changes no state).
  const repair = () => { void apply.repairSent().catch(error => appLog('apply', `sent Sends not repaired: ${error.message}`)); };
  void (touchJobs ? moves.catch(() => {}) : Promise.resolve()).then(repair);
  return (touchJobs ? moves.catch(() => {}) : Promise.resolve()).then(() => apply.sweepInterrupted())
    .then(handed => appLog('apply', 'forms from the last run looked at', {handed: handed?.length || 0})).then(() => tellContinuing(apply.continuing(), toWindow, apply.continuingOne())).catch(error => appLog('apply', `interrupted presses not checked: ${error.message}`));
}

export function registerBackgroundHandlers(ctx) {
  const {BrowserWindow, DEMO, announceRuns, app, applyBatch, tailorFor, backupNow, checkForUpdate, cloud, dialog, focusReminder, licenseState, log, notify, powerMonitor, restartTelegram, resumeQueue, shell, skipUntilNotion, storage, syncCv, toWindow, updatedAtStart} = ctx;
  if (!DEMO) {
    askInstalledTwice({dialog, shell, storage, window: BrowserWindow.getAllWindows()[0], packaged: app.isPackaged});   // the one-time "installed twice" note (Windows, both copies); resolves, never rejects (lib/two-installs-notice.js)
    // User data left on this Mac -> Notion (source of truth), once. It runs while the window loads, so the
    // window reads again what moved (e.g. open questions read before they reached Notion looked like none).
    // Why (2026-10-28, red main after #2339): the move runs for seconds behind the first reads and drops this Mac's profile.md and answers.md once Notion has them, so anything
    // that writes or packs those files must know when it is over: the line below is that signal (desktop/e2e/suites/settings.mjs waits for it; guard test/unit/main/startup-moves-signal.test.js); the crash sweep below waits for the same moves to settle, but only when they can still change a job's row (migrate.movesTouchJobs).
    const touchJobs = migrate.movesTouchJobs(storage), moves = startupMove.track(critical.during('Moving your data to Notion', () => migrate.run(storage, log)), outcome => appLog('migrate', 'startup moves finished', outcome));
    moves.then(moved => { if (moved.length) toWindow('moved', moved); }, () => {});   // a failed move is already in the log line above
    // Crash rule (2026-10-29, owner): a press the last run's quit cut off is handed to the person once the store is settled; never retried (guard test/unit/main/crash-rule-wired.test.js).
    const interruptedByUpdate = takeUpdateRecovery(storage, updatedAtStart);
    if (updatedAtStart) backgroundApplyFor(storage).markUpdatedStart(interruptedByUpdate);   // before any poll can hand a held job over as "closed"
    lookForCutOff({storage, moves, touchJobs, toWindow});
    void moves.catch(() => {}).then(() => refreshRights(storage)).then(done => { if (done) appLog('profile', 'the work rights copy was corrected'); }).catch(error => appLog('profile', `the work rights copy was not looked at: ${error.message}`));
    // A confirmed Send the store did not take is written again until it does (lib/owed-sends.js), also after a restart: this timer's first round is 30 s after the start.
    watchStalled(() => settleOwed(storage, markAppliedOf(storage)), {onError: error => appLog('extension', `unsaved Sends not looked at: ${error.message}`)});
    // Stalled press (2026-10-29, owner): a press with no reply 3 minutes on is handed to the person by the app's own timer, extension open or not (guard test/unit/main/stalled-press-wired.test.js).
    watchStalled(() => backgroundApplyFor(storage).sweepStalled(), {onError: error => appLog('apply', `stalled presses not checked: ${error.message}`)});
    bindJobKey(async (from, url) => (await readLinks(from, [url]))[url]);
    watchStalled(() => sendOwnerFor(storage).renew(), {every: 60000, onError: error => appLog('apply', `the jobs held here were not renewed: ${error.message}`)});   // one owner per application (lib/send-owner.js): the site lets go after 3 minutes of silence
    syncCv();
    // Recent activity from Notion ⏱️ Search runs (every run's row, wherever it ran), every 15 s.
    let notionTimer;
    const readRuns = async () => {
      clearTimeout(notionTimer);
      let busy = false;
      try { runState.notionRuns = await runHistory.list(storage); } catch (error) { busy = error.status === 429; appLog('run', `history not read: ${error.message}`, {status: error.status || 0}); log(`Run history not read from Notion: ${error.message}`); }
      // While a GitHub run is only a placeholder, read Notion again in 5 s so its row replaces "Running"
      // as soon as it exists. Otherwise every 15 s. Notion busy: step back for a minute.
      notionTimer = setTimeout(readRuns, busy ? 60000 : runState.pendingCloud.length ? 5000 : e2eMs('HISTORY_MS', 15000));
    };
    readRuns();
    // A job sent to GitHub: "Starting on GitHub…" until its row appears (it's read again sooner than usual).
    // The dispatch itself returns no run id, so the link is filled in once Actions lists the run, and the
    // placeholder is dropped when that run finishes — a finished check must not stay "Running".
    const claimedGithubRuns = new Set();
    const watchGithubRun = (job, workflow) => {
      const since = job.id - 15000;
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      (async () => {
        let run = null;
        for (let attempt = 0; attempt < 24 && runState.pendingCloud.includes(job) && !run; attempt++) {
          await pause(attempt ? 5000 : 2000);
          if (!runState.pendingCloud.includes(job)) return;
          let runs = [];
          try { runs = await github.dispatchedRuns(storage, {workflow, since}); }
          catch (error) { appLog('dispatch', `github run not listed: ${error.message}`, {workflow}); continue; }
          run = runs.find(item => !claimedGithubRuns.has(item.id)) || null;
        }
        if (!run || !runState.pendingCloud.includes(job)) return;
        claimedGithubRuns.add(run.id);
        const describe = async current => {
          let jobs = [];
          try { jobs = await github.runJobs(storage, current.id); } catch (error) { appLog('dispatch', `github jobs not listed: ${error.message}`, {run: current.id}); }
          const link = github.runLink(current, jobs);
          if (link.url) job.url = link.url;
          if (link.runUrl) job.runUrl = link.runUrl;
          return link;
        };
        const link = await describe(run);
        appLog('dispatch', `github run ${run.id} for ${workflow}`, {status: link.status, job: link.jobId});
        setTimeout(readRuns, 1000);  // the row may already be there: drop "Starting on GitHub…" without a reload
        if (run.status === 'completed') {
          appLog('dispatch', `github run ${run.id} finished`, {conclusion: run.conclusion || ''});
          runState.pendingCloud = runState.pendingCloud.filter(item => item !== job);
          return;
        }
        while (runState.pendingCloud.includes(job)) {
          await pause(5000);
          if (!runState.pendingCloud.includes(job)) return;
          let again;
          try { again = await github.workflowRun(storage, run.id); }
          catch (error) { appLog('dispatch', `github run ${run.id} not read: ${error.message}`); continue; }
          if (!again || again.status !== 'completed') { await describe(again || run); continue; }
          appLog('dispatch', `github run ${run.id} finished`, {conclusion: again.conclusion || ''});
          runState.pendingCloud = runState.pendingCloud.filter(item => item !== job);
          setTimeout(readRuns, 1000);
          return;
        }
      })();
    };
    github.onDispatch(({workflow, inputs}) => {
      const mode = workflow === 'mail.yml' ? 'mail' : inputs.mode || 'scheduled';
      const kind = {scheduled: 'search', run: 'search'}[mode] || mode;
      const job = {id: Date.now(), mode, kind, live: true, where: 'github', trigger: 'you', startedAt: new Date().toISOString(), step: 'Starting on GitHub…'};
      runState.pendingCloud.push(job);
      watchGithubRun(job, workflow);
      setTimeout(readRuns, 20000);
    });
    // The repo's workflow files follow this version of the app (e.g. a new input), unchanged files untouched;
    // keys kept outside the app's store (the Google sign-in) go along.
    // Updates: shortly after start, then every 5 minutes (owner, 15 Dec 2026: "every 5 minutes I think it's ok"). Our site answers, from one copy kept 5 minutes for every install; only with the site down does an app ask GitHub itself, 12 of the 60 anonymous
    // checks an hour a network has, and past those 60 it waits for GitHub's reset (lib/updater.js fromGithub). (An installed app only; a source checkout updates with git.)
    if (app.isPackaged && !DEMO) { setTimeout(() => checkForUpdate(), 20000); setInterval(() => checkForUpdate(), 5 * 60 * 1000); }
    // Interview reminders: a Mac notification 10 and 1 minute before each Next interview (from the last read of the Jobs list).
    const remind = () => {
      if (DEMO || !storage.settings().setupDone || !reminders.on(storage) || !notionGate.tracking(storage)) return;
      const jobs = viewCache.recall(storage, 'jobs')?.result?.jobs || [];
      const sent = storage.settings().reminded || {};
      const items = reminders.due(jobs, sent);
      if (!items.length) return;
      const next = {...sent};
      for (const item of items) {
        const words = reminders.text(item, notificationLanguage(storage));
        notify(words.title, words.body, () => toWindow('openInterviews'), 'info', {system: true, place: {view: 'interviews'}});   // in front too: a missed interview costs the most (owner, 13 Dec 2026)
        for (const key of item.keys) next[key] = true;
      }
      storage.saveSettings({reminded: Object.fromEntries(Object.entries(next).slice(-200))});
    };
    setInterval(remind, 30000);
    if (!DEMO) watchOrphans(appLog, {onStopped: async run => {
      const closed = await runHistory.closeLost(storage, Date.now() - run.elapsed * 1000, `Stopped: the app had lost this run (${run.why}).`);
      for (const row of closed) appLog('run', 'closed the row of a run the app stopped', {kind: row.kind, started: row.startedAt, decidedBy: 'orphan watchdog'});
    }});   // an engine run left behind by a restart, stuck: stop it (lib/orphans.js)
    setTimeout(remind, 15000);
    // The engine repo renamed while the app runs (lib/engine-repo.js): the user's workflows get the new name within 6 hours, not at the next start.
    if (!DEMO) setInterval(async () => {
      if (!cloud() || !await github.resolveEngineRepo()) return;
      github.updateRepo(storage).then(changed => appLog('cloud', 'repo follows the engine\'s new name', {engine: github.currentEngineRepo(), what: changed.join(', '), decidedBy: 'engine renamed'}),
        error => appLog('cloud', 'repo not updated', {error: error.message}));
    }, 6 * 3600 * 1000);
    // The user's side kept in step with this app (lib/github.js updateRepo, lib/telegram-cloud.js refresh): names only, never a value.
    if (cloud()) aiFree.ensureTrialKey(storage).then(() => github.updateRepo(storage)).then(changed => {   // the install's key first: it is the proof the repo key is minted on (lib/ai-free.js)
      if (changed.length) { log(`Updated in your GitHub repo: ${changed.join(', ')}`); appLog('cloud', 'repo brought in step with this app', {changed: changed.length, what: changed.join(', '), decidedBy: 'app start'}); }
    }, error => { log(`GitHub repo not updated: ${error.message}`); appLog('cloud', 'repo not updated', {error: error.message}); })
      .then(() => telegramCloud.refresh(storage))
      .then(result => result && appLog('cloud', result.ok ? 'Telegram Worker redeployed: other code or settings' : 'Telegram Worker not redeployed', {error: result.error, decidedBy: 'app start'}),
        error => appLog('cloud', 'Telegram Worker not redeployed', {error: error.message}));
    const backupIfDue = why => {
      if (storage.settings().setupDone && backup.due(storage.settings())) backupNow(why);
      else appLog('data', 'backup not due', {decidedBy: why});
    };
    backupIfDue('due at start');
    setInterval(() => backupIfDue('weekly tick'), e2eMs('BACKUP_TICK', 6 * 3600 * 1000));
    startDailyCounts(storage, {demo: DEMO});
    startLearnLater(storage, {demo: DEMO});
    // Catch-up share to the central pool: what a cut-short or offline run could not send (finds go out one by one as they happen).
    if (!DEMO && storage.settings().setupDone && poolShare.on(storage)) setTimeout(() => pipeline.run(storage, ['src.contribute', '--send'])
      .then(({code}) => appLog('pool', 'catch-up share at start', {code}), error => appLog('pool', 'catch-up share failed', {error: error.message})), 60000);
    restartTelegram();
    startHeartbeat();
    startDeviceProof(storage);   // this computer's own secret, registered at our site once
    watchSleep(powerMonitor, appLog);   // the run watchdogs leave out the time this Mac sleeps (lib/awake.js)
    // On the chosen schedule while the app is open (the digest goes to Telegram when there's something new).
    // No notice before a search starts (owner, 13 Dec 2026); every finished run: announceRuns (every 5 s).
    if (!isTwin()) startSchedule(storage, {   // a twin runs nothing on a schedule (lib/twin.js)
      // Their notifications come from announceRuns, like every run's (wherever it ran).
      search: () => pipeline.refresh(storage, log, 'scheduled', 'schedule'),
      mail: () => (notionGate.tracking(storage)
        ? scheduledMail({storage, connected: () => gmailConnected() || !!googleSecrets().GOOGLE_REFRESH_TOKEN, check: () => pipeline.checkMail(storage, log, 'schedule')})
        : skipUntilNotion('mail')),
      insight: () => pipeline.insight(storage, log, 'schedule'),
      upkeep: () => coveredUpkeep(storage, {runEngine: (args, env) => pipeline.run(storage, args, undefined, env)}).catch(error => appLog('schedule', `applications not looked over: ${error.message}`)),
    }, powerMonitor, {linkedin: () => pipeline.linkedinRead(storage, log, 'schedule'), covered: () => serversRunSearch(storage), online: networkUp, settled: () => !hasChildren(), answers: siteAnswers,
      mailBusy: () => !!pipeline.running() || pipeline.queued().length > 0});
    startMailAfterSend(storage, mailAfterSendParts(storage, {pipeline, log, notionGate}));   // one Gmail check soon after applications are sent (A182); never in a twin
    startMailPush(storage, mailPushParts(storage, {pipeline, log, notionGate}));   // a check soon after Google says the mailbox changed (off until our site switches it on); never in a twin
    setInterval(announceRuns, 5000);
    startScheduledApply(storage, {applyBatch, tailor: tailorFor, powerMonitor, pro: () => licenseState?.()?.license?.kind === 'pro'});   // Ready to send and Apply for me (off until the person turns one on; never in a twin); after announceRuns, whose first look marks what is already history
    scheduleResume(pipeline, storage, {cloud: !!storage.settings().cloud?.repo, begin: resumeQueue, delayMs: resumeDelay()});  // after the schedule's own catch-up check has queued what's due; the queue is read now, not then
  }
  if (DEMO) setInterval(announceRuns, 5000);   // a demo run's end is said in the window too (lib/app-notify.js)
  startOldCancels(storage, {demo: DEMO, toWindow});
  if (!DEMO) startDailyMessage(storage, {app});   // one e-mail or Telegram message a day with everything that waits
  if (!DEMO) setInterval(() => focusReminder().catch(() => {}), 5 * 60 * 1000);
  watchUnreached({DEMO, storage, toWindow, log: appLog});   // a form not reached in 2 h ends (owner, 17 Dec 2026); never in a demo or the twin
}
