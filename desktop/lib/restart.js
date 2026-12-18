// The one way the app restarts itself (Restart to get fixes, permission toast, reset, import, demo): exactly one new copy, started only once the quit is certain.
// Why: Electron starts one new copy per app.relaunch() at exit, so a second click during the quit guard's wait started two (probe, 18 Oct 2026), and a cancelled quit left a relaunch pending.
// Guards: test/unit/main/restart.test.js (incl. "app.relaunch( appears only in this file"), test/unit/main/build-handlers.test.js.
import {askedBy} from './quit-asker.js';

const REOPEN_MS = 60 * 1000;   // a reopen asked during a quit holds this long: a quit that a later guard cancelled says nothing, so a later quit must not reopen the app

/**
 * The app's one restart path. `app`: Electron's app; `log(text)`: the app log; `beforeExit()`: what an exit restart awaits first (a failure is logged, the exit goes on); `now()`: the clock of a reopen's lapse.
 * -> {restart(reason, options, {how}), askRestart(reason), reopenAfterQuit(reason), cancel()}: each relaunch is scheduled once, at will-quit for a quit, so a quit that is cancelled starts nothing.
 */
export function createRestarter({app, log = () => {}, beforeExit = () => {}, now = Date.now}) {
  let pending = null, reopenAt = 0, declined = [];   // declined: the answers waiting on a restart the person may decline at the quit guard (askRestart)   // reopenAt: when a copy opened during a quit asked for the app again (reopenAfterQuit); apart from `pending`, so a restart is never refused for it
  app.on('will-quit', () => {
    const reopen = reopenAt && now() - reopenAt < REOPEN_MS;
    reopenAt = 0;
    if (reopen && !pending) { app.relaunch(); return; }   // one new copy; a restart under way relaunches once below
    if (!pending || pending.how !== 'quit') return;
    const {options} = pending;
    pending = {...pending, how: 'done'};
    app.relaunch(options);   // the quit guards have all said yes: only now is a new copy safe to schedule
  });
  return {
    // how 'quit' goes through the quit guards (before-quit); 'exit' leaves at once (reset, import, demo: nothing to ask).
    restart(reason, options, {how = 'quit'} = {}) {
      if (pending) { log(`restart: ${reason} (already under way)`); return false; }
      log(`restart: ${reason}`);
      pending = {how, options};
      if (how === 'exit') {
        // app.exit skips the quit guards that stop the engine's runs: a run still going (a pip install into the data folder) would keep the folder a reset or an import moves (Windows).
        // beforeExit may return a promise (an export's tar is stopped and awaited first): the exit waits for it, whatever it ends in.
        const leave = () => { app.relaunch(options); app.exit(0); };
        const failed = error => log(`restart: stopping runs failed: ${error.message}`);
        let stopping;
        try { stopping = beforeExit(); } catch (error) { failed(error); }
        if (typeof stopping?.then === 'function') stopping.catch(failed).then(leave); else leave();
      } else { askedBy('restart'); app.quit(); }
      return true;
    },
    // The window's own Restart (lib/build-handlers.js): a restart through the quit guards. -> a promise of {declined: true} when the person keeps working at the quit guard (cancel),
    // or {already: true} when a restart is under way; it never settles when the app quits. Why (owner's screenshot, 18 Dec 2026, via coordinator 27): the button stayed on "Restarting…" after Keep working.
    askRestart(reason) {
      if (!this.restart(reason)) return Promise.resolve({already: true});
      return new Promise(resolve => { declined.push(resolve); });
    },
    // A copy opened while the app quits (lib/lifecycle.js claimInstance): one new copy once the quit is certain (will-quit), so the person who opened the app gets one;
    // nothing when that quit is cancelled at the quit guard (cancel) or another guard (it lapses after REOPEN_MS), and nothing more when a restart is under way. -> whether it was scheduled.
    reopenAfterQuit(reason) {
      if (pending || reopenAt) return false;
      log(`reopen after the quit: ${reason}`);
      reopenAt = now();
      return true;
    },
    // The user said Cancel at the quit guard: forget the restart so a later quit is just a quit.
    cancel() {
      if (pending?.how === 'quit') pending = null;
      reopenAt = 0;
      for (const answer of declined.splice(0)) answer({declined: true});
    },
  };
}
