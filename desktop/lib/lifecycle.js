// Testable Electron startup, activation, quit decisions and terminal shutdown; services are injected.
import {askedBy, takeAsker} from './quit-asker.js';
import {activityText} from '../i18n/activity-notices.js';
import * as quitDialog from './quit-dialog.js';
import {chooseCloud, offerFor} from './cloud-quit.js';
import {cloudAutoOf} from './cloud-auto.js';
import {NO_PLACE} from '../renderer/targets.js';
import {criticalLabel, taskLabel} from '../i18n/quit-labels.js';
import {alwaysOnHelps} from './quit-kinds.js';
import {rowsOf} from './quit-popup-handlers.js';
import {t} from '../i18n/quit-popup.js';
import {watchLeaving} from './system-leaving.js';
import {prepareUpdateRecovery} from './update-apply-recovery.js';

/**
 * One copy per data folder. The later copy quits at once (onDuplicate: it runs before start(), so its line cannot reach app.log);
 * the first copy brings its window forward and logs it (onSecondCopy), so a vanished second launch leaves a trace in app.log.
 * Windows foreground rights for window.focus() are unproven here (a taskbar flash is possible).
 */
/** Brings the app's window to the screen: opened again when it was closed, restored, shown, in front. -> the window, or null when none can be shown. */
function bringForward(getWindow, createWindow) {
  try {
    if (!getWindow() || getWindow().isDestroyed?.()) createWindow?.();
    const window = getWindow();
    if (!window || window.isDestroyed?.()) return null;
    if (window.isMinimized?.()) window.restore();
    window.show();
    window.focus?.();
    return window;
  } catch { return null; }
}

/** Resolves when the window is on the screen: a restore from the Dock is an animation (one second at most). */
const onScreen = window => (window.isVisible?.() && !window.isMinimized?.() ? Promise.resolve() : new Promise(resolve => { const timer = setTimeout(resolve, 1000); for (const name of ['show', 'restore']) window.once?.(name, () => { clearTimeout(timer); resolve(); }); }));

/**
 * One copy per data folder. -> true in the first copy. A second copy quits at once; the first brings its window forward and, when its own quit is
 * under way (`quitting()`), asks `reopen()` (lib/restart.js reopenAfterQuit) to open the app again once that quit has ended, so the person who opened it gets one.
 * Why (18 Dec 2026, coordinator 27, the owner's dev app): a copy refused the lock waited for Electron's ready to quit, and on a Mac it never gets ready: it stayed
 * without a window until killed. A copy opened during a 15 s quit was told "this window is brought forward" by a window about to close (integration/app/second-copy.test.js).
 */
export function claimInstance({app, onDuplicate = () => {}, onSecondCopy = () => {}, started = () => app.isReady(), getWindow, createWindow, quitting = () => false, reopen = () => {}}) {
  const firstCopy = app.requestSingleInstanceLock();
  if (!firstCopy) { onDuplicate(); app.quit(); }
  app.on('second-instance', () => {
    if (!started()) return;   // the app's data is not open yet: the start under way opens the window itself
    const duringQuit = !!quitting();
    onSecondCopy(duringQuit);
    // During a quit only a window that is still there comes forward (a new one in a quitting app would close at once); a quit that is then cancelled keeps it.
    bringForward(getWindow, duringQuit ? () => null : createWindow);
    if (duringQuit) reopen();
  });
  return firstCopy;
}

/** `ready`: when the start may begin (lib/helper-ready.js), the same promise the Keychain step waits for (app-identity.js), which runs first. */
export function startWhenReady({app, firstCopy, start, getWindows, createWindow, ready = null}) {
  if (!firstCopy) return Promise.resolve();
  return (ready || app.whenReady()).then(() => {
    // false means the app moved to Applications and is opening the moved copy instead.
    if (start() === false) return;
    app.on('activate', () => { if (!getWindows().length) createWindow(); });
  });
}

// Why (2026-10-28, owner): the hidden browser closes with the app, so an application it is still filling or about to submit counts as work a quit would cut off; one waiting for the person does not.
const WORKING = new Set(['queued', 'preflight', 'filling', 'waiting_to_submit', 'submitting']);
/** Whether the hidden browser is at work on this session's application. */
export const fillingHidden = session => WORKING.has(session.background?.state);

const UNDER_WAY_MS = 30 * 1000;   // a quit let through counts as under way this long: Ready's last send holds one up to 15 s (lib/ready-auto.js QUIT_WAIT_MS)
const SLOW_MS = 10 * 60 * 1000;   // "Quit when done" says so when the work takes this long; it goes on waiting, with both buttons there
const NO_POPUP = {ask: () => false, tell: () => false, close: () => {}, open: () => false};

export function installQuitHandling({app, platform, state, pipeline, terminals, critical = {labels: () => [], whenDone: () => Promise.resolve()}, stopDataJob = () => Promise.resolve(), dataRunning = () => false, shouldAskOnQuit,
  askWhyLeaving, showDialog, icon, getWindows, toWindow, notify, later = setTimeout, now = Date.now, log = () => {}, onCancel = () => {}, cloudQuit = {offerFor, chooseCloud}, popup = NO_POPUP, stopApplications = async () => {}, createWindow = null, askBox = null, powerMonitor, slowMs = SLOW_MS}) {   // cloudQuit: a test's own (lib/cloud-quit.js); askBox(options): the app's own pop-up for a question (lib/own-popup-handlers.js)
  let passed = 0, updateRecovery = null;   // the accepted update evidence is saved only when the quit finishes
  let quitting = false, asking = false, waiting = null;   // waiting: "Quit when done" was pressed in the pop-up and can still be taken back
  const leaving = watchLeaving({app, powerMonitor});
  app.on('window-all-closed', () => { if (platform !== 'darwin') app.quit(); });
  // Any quit, asked or not (update install, last window): an export, import or backup still running is stopped and its tar awaited first, then the quit goes on.
  let dataStopped = false;
  const stopDataThenQuit = () => {
    dataStopped = true;   // once: a job that will not stop does not hold the quit again
    Promise.resolve().then(stopDataJob).catch(error => log('window', `stopping the data job failed: ${error.message}`)).then(() => { askedBy('the quit under way'); app.quit(); });
  };
  // Why (31 Oct 2026, owner): every way out ends the engine's children and waits for their exit, so none outlives the app holding a hung AI call or the data folder. An untracked read
  // (src.focus, a store call) is no task the quit guard asks about, so this is the one place that stops it; it comes back here once they are gone.
  let enginesStopped = false;
  const stopEnginesThenQuit = () => {
    enginesStopped = true;   // once: a child that will not exit does not hold the quit again
    Promise.resolve().then(() => pipeline.stopRunning()).catch(error => log('window', `stopping the engine runs failed: ${error.message}`)).then(() => { askedBy('the quit under way'); app.quit(); });
  };
  app.on('will-quit', event => {
    if (!dataStopped && dataRunning()) { event.preventDefault(); stopDataThenQuit(); return; }   // the quit comes back here once the job is gone
    if (!enginesStopped && pipeline.hasChildren()) { event.preventDefault(); stopEnginesThenQuit(); return; }
    terminals.shutdown();
    if (updateRecovery) {
      try { state().storage.saveSettings({updateRecovery}); }
      catch { log('apply', 'update recovery evidence unavailable', {reason: 'save_failed'}); }
    }
  });
  // The quit dialog's Always on button (lib/cloud-quit.js): quit, or stay open on Always on's own card when nothing could be turned on.
  const thirdButton = (storage, cloud, window) => cloudQuit.chooseCloud(storage, cloud).then(next => {
    if (next === 'quit') { quitting = true; app.quit(); return; }
    onCancel(); window?.show(); toWindow('openTarget', {card: 'always-on'});
  });
  // The words and buttons for sessions alone, and what each button does: keep them, stop them and quit, or (a Pro install with Full automation applications) the Always on button.
  const sessionsAnswer = ({storage, window, sessions, cloud}) => choice => {
    log('window', 'quit decision', {choice: ['keep sessions', 'stop sessions', 'always on'][choice] || 'stop sessions', cloud: cloud || '', sessions: sessions.length});
    if (choice === 0) { onCancel(); window?.show(); toWindow('session', 'open', {id: sessions[0].id}); return; }
    if (choice === 2 && cloud) return thirdButton(storage, cloud, window);
    if (cloud === 'on') cloudAutoOf(storage)?.declineQuit();   // "Stop and quit" there stops them as before: this quit hands nothing over
    stopThen(storage, () => app.quit());
  };
  // The choices that say they stop the applications end them for good before the app goes (lib/stop-before-quit.js); a plain quit continues them at the next start.
  const stopThen = (storage, go) => { quitting = true; Promise.resolve().then(() => stopApplications(storage)).catch(error => log('window', `stopping the applications failed: ${error.message}`)).then(go); };
  // What "Quit now" does, from the system box and from the pop-up: the list said these stop, so this quit hands nothing over either (code review of cs 4/4).
  const quitNow = storage => {
    quitting = true;
    cloudAutoOf(storage)?.declineQuit();
    pipeline.freezeQueue(storage);
    pipeline.stopRunning();
    if (dataRunning()) stopDataThenQuit();   // the data job's tar is gone before the app goes
    else app.quit();
  };
  // "Quit when done" from the pop-up. Why (13 Dec 2026, coordinator for the owner: "must not quit silently with the failure unseen, and must not hang"): work that failed keeps the app open and says so; work that takes long says so too.
  const quitWhenDone = storage => {
    const mine = waiting = {}, since = Date.now();
    const slow = setTimeout(() => { if (waiting === mine) popup.tell({name: 'slow'}); }, slowMs);
    slow.unref?.();
    Promise.all([pipeline.whenIdle(), critical.whenDone()]).then(() => {
      clearTimeout(slow);
      if (waiting !== mine) return;
      waiting = null;
      const runs = (pipeline.runs?.(storage) || []).filter(run => run.ok === false && Date.parse(run.endedAt) >= since).map(run => taskLabel(run.kind || 'search', pipeline.taskName));
      const broke = [...(critical.failedSince?.(since) || []).map(criticalLabel), ...new Set(runs)];
      if (!broke.length) { quitting = true; app.quit(); return; }
      log('window', 'quit when done: not quitting, work failed', {failed: broke.length});
      onCancel();   // a restart waiting for this quit stands down
      const what = broke.join(', ');
      if (!popup.tell({name: 'broke', what})) notify(t('quitPopup.brokeTitle', {what}), t('quitPopup.brokeText'), NO_PLACE.app, 'bad');
    });
  };
  const fromPopup = ({storage, window, sessions, onlySessions, native}) => answer => {
    if (answer === 'done') { quitWhenDone(storage); return; }
    waiting = null;
    if (answer === 'native') { native(); return; }
    if (answer === 'quit') { quitNow(storage); return; }
    if (answer === 'stop') { stopThen(storage, () => quitNow(storage)); return; }
    onCancel();
    if (onlySessions) { window?.show(); toWindow('session', 'open', {id: sessions[0].id}); }
  };
  // What a quit would stop, read now: when the quit is asked, and again while its pop-up is open (A239).
  const atWork = () => ({busy: pipeline.running(), queue: pipeline.queued(),
    sessions: [...terminals.running().filter(session => session.status === 'running'), ...(terminals.list?.() || []).filter(fillingHidden)],
    important: critical.labels()});   // an export, a Notion workspace being built…: never cut off without asking
  const beforeQuit = event => {
    const {storage, window, telemetry, demo, smoke} = state();
    const who = takeAsker();
    if (who !== 'the quit under way') updateRecovery = null;
    // Why (17 Dec 2026, coordinator 27; 19 Dec 2026, owner): log who asked and keep that same signal for one-use update recovery. A version change alone cannot identify the quit.
    log('window', 'quit asked', {by: who || (quitting ? 'the quit under way' : 'outside the app: the Dock, a signal, another program or the system')});
    if (quitting || demo || smoke) { passed = now(); return; }
    if (leaving()) {   // the computer shuts down or logs out: nobody is asked, and what runs is offered again at the next start
      log('window', 'quit without asking: the system is leaving');
      if (pipeline.running() || pipeline.queued().length) { pipeline.freezeQueue(storage); pipeline.stopRunning(); }
      return;
    }
    if (storage && window && !window.isDestroyed() && shouldAskOnQuit(storage.settings(), !!telemetry?.enabled())) {
      event.preventDefault();
      storage.saveSettings({leaveAsked: true});
      window.show();
      askWhyLeaving();
      later(() => app.quit(), 5 * 60 * 1000);
      log('window', 'quit deferred for setup feedback');
      return;
    }
    const {busy, queue, sessions, important} = atWork();
    if (!busy && !queue.length && !important.length) {
      // An update can close these fills without stopping them. Any other active work still goes through the quit question.
      if (who === 'update' && storage) updateRecovery = prepareUpdateRecovery(storage, sessions);
      const sameWork = updateRecovery && sessions.every(item => updateRecovery.sessions.includes(item.id));
      if (sameWork) cloudAutoOf(storage)?.declineQuit();
      if (!sessions.length || sameWork) { passed = now(); return; }
    }
    updateRecovery = null;
    event.preventDefault();
    askQuit({storage, window, busy, queue, sessions, important});
  };
  // Why (14 Dec 2026, owner, on the system box he met: "let's transform this to in app/custom own popup"): the one place that asks about a quit while something works. The window comes forward (opened again when it was closed) and the app's
  // own pop-up asks there, a second quit included. The system box is left only when no window can draw it: none can be opened, its page crashed, or it did not draw in time.
  function askQuit({storage, window: was, busy, queue, sessions, important}) {
    const window = bringForward(() => state().window, createWindow) || was;
    const label = session => session.company || terminals.label(session);
    const show = (dialog, cancelId) => showDialog(getWindows()[0], {
      type: 'none', icon: icon(), ...dialog, defaultId: 0, cancelId,
    });
    const onlySessions = !busy && !queue.length && !important.length;
    const cloud = onlySessions && storage ? cloudQuit.offerFor(storage, sessions) : null;   // what Always on does for them (lib/cloud-quit.js, cs 4/4)
    const sessionsSaid = sessionsAnswer({storage, window, sessions, cloud}), sessionsBox = () => quitDialog.sessionsOnly(sessions, label, cloud);
    const native = () => {
      if (onlySessions) { sessionsSaid(show(sessionsBox(), 0)); return; }
      const dialog = quitDialog.working({busy, queue, sessions, important, label, taskName: pipeline.taskName});
      const choice = show(dialog, 2);
      log('window', 'quit decision', {choice: ['when idle', 'now', 'cancel'][choice], queued: queue.length, sessions: sessions.length, important: important.join(', ')});
      if (choice === 2) { onCancel(); return; }
      if (choice === 1) { if (sessions.length) stopThen(storage, () => quitNow(storage)); else quitNow(storage); return; }   // its words say that it stops them
      quitting = true;
      notify(activityText('quitTitle'), dialog.detail, NO_PLACE.app, 'info');
      Promise.all([pipeline.whenIdle(), critical.whenDone()]).then(() => app.quit());
    };
    // A second quit while a pop-up is open asks afresh: a pop-up that hangs is not drawn in time then, and the system box lets the person leave.
    if (popup.open()) { popup.close(); waiting = null; }
    // The hand-over to the cloud has two different quits (hand over, or stop and quit), so it has its own three buttons, in the app's pop-up for questions.
    if (cloud === 'on') {
      if (!askBox || asking || !window) { native(); return; }
      asking = true;
      onScreen(window).then(() => askBox({popup: 'quit-sessions', type: 'question', glyph: 'clock', stay: true, ...sessionsBox(), defaultId: 0, cancelId: 0})).then(({response}) => response, () => 0).then(choice => { asking = false; sessionsSaid(choice); });
      return;
    }
    const fresh = () => rowsOf({...atWork(), label, taskName: pipeline.taskName});
    if (!popup.ask({rows: rowsOf({busy, queue, sessions, important, label, taskName: pipeline.taskName}), fresh, helps: alwaysOnHelps({busy, queue, sessions, important})}, fromPopup({storage, window, sessions, onlySessions, native}))) native();
  }
  // Why (cs 4/4, 10 Nov 2026): the Ready send and the cloud hand-over (lib/ready-auto.js startAutoSend) also listen to before-quit and skip a quit that is already held; this one goes FIRST, so
  // "Keep working" never finds its applications already handed to the cloud, and "Stop and quit" can say so before anything is sent.
  (app.prependListener || app.on).call(app, 'before-quit', beforeQuit);
  // Whether a quit is under way: one the person chose (Quit now, Quit when done), or one this check let through less than UNDER_WAY_MS ago (Electron says nothing when a
  // later guard cancels it, so it is forgotten after the longest hold, Ready's last send). claimInstance opens the app again after such a quit when someone opened it meanwhile.
  beforeQuit.underWay = () => quitting || (passed > 0 && now() - passed < UNDER_WAY_MS);
  return beforeQuit;
}
