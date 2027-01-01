// The app's updates and menu (moved out of main.js, 8 Oct 2026): the check for a newer release, installing it, the application menu with Check for Updates, the beta and tester
// switches, and the setup-funnel tracking. The update offer and when it was last checked stay inside; main.js reaches them through accessors.
// Guards: the updater, app-menu, setup-funnel and beta tests in desktop/test.
import * as appMenu from './app-menu.js';
import {askedBy} from './quit-asker.js';
import {t} from '../i18n/native.js';
import {displayText} from '../i18n/display-values.js';
import * as setupFunnel from './setup-funnel.js';
import * as updater from './updater.js';
import {createUpdateChannel} from './update-channel.js';
import {stopped} from './update-download.js';
import {installedAtStart, trackUpdate} from './update-flow.js';
import {createCheckReport} from './update-check-report.js';
import {log as appLog, logFile} from './log.js';

const STEP = {updateDownloading: 'download', updateUnpacking: 'unpack', updateReady: 'ready', updateInstalling: 'restart', updateRestarting: 'restart'};   // lib/updater.js onStep -> the window's step (renderer/update-view.js)

export function createAppUpdates(ctx) {
  const {Menu, app, dialog, getStorage, getTelemetry, toWindow, track, getWindow, isDemo = () => false, openExternal = () => {}, zoom = null, windowsStore = process.windowsStore} = ctx;
  const up = ctx.updater || updater;   // lib/updater.js; a test gives a stand-in
  const storage = {settings: () => getStorage().settings(), saveSettings: patch => getStorage().saveSettings(patch)};   // storage is made after this runs: every use goes through the getter
  let updateOffer = null;  // the newer stable release, when there is one (lib/updater.js)
  let updateCheckedAt = null;  // the last check that reached GitHub (Settings → Diagnostics shows it)

  // Running from source (npm start): never offer or install an update. It would quit the dev app and open the
  // downloaded one in its place. From source, updating is `git pull` + restart.
  const FROM_SOURCE = !app.isPackaged;
  // Installed from the Microsoft Store (MSIX): the Store updates it. Our own .exe would put a second, non-Store copy beside it, the one SmartScreen warns about.
  const FROM_STORE = !FROM_SOURCE && !!windowsStore;
  const NO_SELF_UPDATE = FROM_SOURCE || FROM_STORE;
  const betaOn = () => storage.settings().betaChannel === true;   // opt-in, off by default (Settings → Diagnostics → Beta, or the menu's Update Channel)
  // A tester: the person switched the beta on (versions are plain X.Y.Z since 0.5: the channel says how proven a build is).
  const testOn = () => storage.settings().testChannel === true;   // opt-in, off by default (Settings → Diagnostics → Test builds): unchecked builds, newest first
  const channel = () => (testOn() ? 'test' : betaOn() ? 'beta' : 'stable');
  const testerOn = () => betaOn() || testOn();
  // The tester's run-log switch. Saved as `alphaLogs` before 0.5: that choice still counts until the switch is touched.
  const testerLogsOn = () => { const s = storage.settings(); return (s.testerLogs ?? s.alphaLogs) === true; };
  const seen = createCheckReport({storage, log: appLog, route: process.platform === 'win32' ? 'windows' : 'mac', online: ctx.online, now: ctx.now});
  // `told`: the caller shows this offer itself (Menu → Check for Updates…), so the window's own once-per-version pop-up (renderer/update-ready.js) is marked as told and never opens beside it
  // (owner, 18 Dec 2026, 0.9.68: "it shows two popups. One after another").
  async function checkForUpdate(asked = false, {told = false} = {}) {
    // From source there is nothing to update, except under the e2e's fake release server (JOBADABRA_E2E_UPDATES_URL): the update flow is tested on the real check.
    if (FROM_SOURCE && !(process.env.JOBADABRA_E2E && process.env.JOBADABRA_E2E_UPDATES_URL)) return asked ? {ok: true, offer: null, current: app.getVersion(), fromSource: true} : null;
    if (FROM_STORE) return asked ? {ok: true, offer: null, current: app.getVersion(), fromStore: true} : null;
    // Why (21 Dec 2026, owner's 0.9.77 -> 0.9.78): the 5-minute check offered the version again in the middle of its download, over the button's step.
    if (busy()) return {ok: true, offer: updateOffer, current: app.getVersion()};
    let looked = false;
    try {
      let missing = false;
      const found = await up.check(app.getVersion(), {channel: channel(), onMissing: () => { missing = true; }});
      looked = true;
      if (busy()) return {ok: true, offer: updateOffer, current: app.getVersion()};   // an install began while GitHub answered
      updateOffer = triedBefore(found);
      updateCheckedAt = new Date().toISOString();
      if (updateOffer && told) storage.saveSettings({updateTold: updateOffer.version});   // before the window hears of it: its claim then answers false
      if (updateOffer) { appLog('update', `available: ${updateOffer.version}`); toWindow('update', updateOffer); seen.found(updateOffer.version); }
      if (missing) void seen.failed('no-installer');
      return {ok: true, offer: updateOffer, current: app.getVersion()};
    } catch (error) {
      // Only the look itself is a failed check; a step of ours after it is logged here and never counted as one.
      if (looked) appLog('update', `the check worked, a step after it failed: ${error.code || error.name}`);
      else void seen.failed(error);
      return {ok: false, text: t('native.updateCheckError', {error: displayText(error, error.message)}), current: app.getVersion()};
    }
  }
  // The last update this install started, and what became of it, read back at the next check: it runs after the app has quit,
  // so only a LATER start can tell. The same version still here means it didn't install (9 Oct 2026: Windows looped "Update to
  // 0.6.15" → closes → 0.6.11 again); that offer then opens the download page instead of the same failing round.
  // An install THIS run started is still under way, never judged (18 Dec 2026, 0.9.68: the 5-minute check 16 s into the download called it "did not take effect").
  let triedLogged = false, startedHere = false;
  function triedBefore(offer) {
    const tried = storage.settings()?.updateTried;
    if (!tried || startedHere) return offer;
    const current = app.getVersion();
    if (!triedLogged) installedAtStart(tried, current);   // ok (installed) or failed (still-old), once per start: the quit ended the install's own attempt as a handoff
    if (current !== tried.from) {
      if (!triedLogged) appLog('update', `installed: ${tried.from} → ${current}`);
      storage.saveSettings({updateTried: null});
      return offer;
    }
    if (!triedLogged) appLog('update', `install ${tried.to} over ${tried.from} did not take effect: still ${current}`, {platform: process.platform});
    triedLogged = true;
    return offer && offer.version === tried.to ? {...offer, failedBefore: true} : offer;
  }
  const parentWindow = () => (getWindow() && !getWindow().isDestroyed() ? getWindow() : undefined);
  // The channel switch shared by the menu and Settings → Diagnostics; a change redraws the menu's radio and tells the window to redraw its switches.
  const channels = createUpdateChannel({app, dialog, storage, updater: up, isLocked: () => isDemo() || NO_SELF_UPDATE, checkForUpdate: () => checkForUpdate(),
    installUpdate: () => installUpdate(), setUpdateOffer: value => { updateOffer = value; }, parentWindow,
    onChange: () => { buildMenu(); toWindow('updateChannel', channels.current()); }});
  // Menu → Update Channel → a channel: switch (asked first), then the same answer as Check for Updates…, with Update now when a build is there.
  async function pickChannel(name) {
    const result = await channels.pick(name);
    buildMenu();   // a cancelled dialog puts the radio back where it was
    if (result.ok === false && result.text) dialog.showMessageBox(parentWindow(), {popup: 'update-channel-unchanged', type: 'warning', message: t('native.updateChannelUnchanged'), detail: result.text, buttons: [t('native.ok')]});
    if (result.check) await checkForUpdatesNow();
  }
  function buildMenu() {
    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenu.template({name: app.name, mac: process.platform === 'darwin',
      checkForUpdates: checkForUpdatesNow, channel: getStorage() ? channels.current() : 'stable', pickChannel: NO_SELF_UPDATE ? null : pickChannel,   // built once before storage exists, then again
      sendFeedback: () => { if (getWindow() && !getWindow().isDestroyed()) { getWindow().show(); toWindow('openFeedback'); } },
      find: what => toWindow('find', what), zoom, quit: () => { askedBy('menu'); app.quit(); }})));
  }

  // Setup funnel (lib/setup-funnel.js): the furthest step each install reached, sent at once so a quit mid-setup still counts.
  function trackSetup(patch, before) {
    const event = setupFunnel.track(patch, before);
    if (!event) return;
    if (event.step !== 'done') storage.saveSettings({setupFurthest: event.step});
    if (getTelemetry()) { getTelemetry().record('setup', event); getTelemetry().flush(); }
    track('setup_step', {step: event.step, minutes: event.minutes});
  }

  // The running update as the window shows it (renderer/update-view.js): {step, version, beta, from, started, bytes, total, quiet, why, error, url}, null before the first. A failed one stays until the next try.
  let progress = null;
  const show = patch => { progress = {...progress, ...patch}; toWindow('updateProgress', progress); };
  const quitForUpdate = () => { askedBy('update'); app.quit(); };
  const busy = () => !!progress && progress.step !== 'failed';
  // One install at a time: a second Update now (the menu's dialog and the window's pop-up, or two clicks) joins the running one (18 Dec 2026: 0.9.68 "started" twice, 4 s apart).
  // `again`: Start again on a download that stands still. The first one is over (its request, file and timer gone) before the second begins; past the download there is nothing to start again.
  let installing = null, stop = null, restarting = null;
  function installUpdate({again = false} = {}) {
    if (restarting) return restarting;
    if (again && installing && progress?.step === 'download') {
      const first = installing;
      stop.abort();
      restarting = first.then(() => { restarting = null; return installUpdate(); });
      return restarting;
    }
    // Its new version is ready and waits for this app to close (the person said "keep working" to the quit): ask the quit again. Never a second install: two swaps would wait for the same app.
    if (!installing && busy()) { quitForUpdate(); return Promise.resolve({ok: true}); }
    if (!installing) installing = startInstall().finally(() => { installing = null; });
    return installing;
  }
  async function startInstall() {
    if (FROM_SOURCE) return {ok: false, text: t('native.updateFromSource')};
    if (FROM_STORE) return {ok: false, text: t('native.updateFromStore')};
    if (!updateOffer) return {ok: false, text: t('native.updateNone')};
    if (updateOffer.failedBefore) {
      appLog('update', `install ${updateOffer.version}: failed before, sending the person to the download page`);
      return {ok: false, manual: true, url: updateOffer.url,
        text: t('native.updateManual', {version: updateOffer.version})};
    }
    const update = updateOffer, flow = trackUpdate(process.platform === 'win32' ? 'windows' : 'mac');
    stop = new AbortController();
    progress = {version: update.version, beta: !!update.beta, from: app.getVersion(), url: update.url, started: Date.now(), bytes: 0, total: update.size || 0, quiet: 0};
    try {
      startedHere = true;
      storage.saveSettings({updateTried: {to: update.version, from: app.getVersion()}});
      appLog('update', `install ${update.version} over ${app.getVersion()}: started`);
      show({step: 'download'});
      let still = false;
      await up.install(update, {exe: app.getPath('exe'), logFile: logFile(), signal: stop.signal,
        onStep: (text, key) => { appLog('update', `install ${update.version}: ${text}`); flow.say(STEP[key]); if (STEP[key]) show({step: STEP[key], quiet: 0}); },
        onProgress: ({bytes, total, quiet}) => {
          if (still !== !!quiet) { still = !!quiet; appLog('update', `install ${update.version}: ${still ? 'the download stands still' : 'the download goes on'}`, {bytes, total}); }
          show({bytes, total, quiet});
        },
        quit: () => { appLog('update', `install ${update.version}: quitting so the new version can be put in place`); flow.quitting(); quitForUpdate(); },
        explain: async () => { await dialog.showMessageBox(parentWindow(), updater.windowsExplanation(update)); }});  // the quit dialog still asks if a job runs; the swap waits for the app to close
      return {ok: true};
    } catch (error) {
      startedHere = false;
      storage.saveSettings({updateTried: null});   // it never got to quit: nothing to read back at the next start, or the offer reads as "did not take" (#333)
      if (stopped(error)) { flow.stopped(); progress = null; appLog('update', `install ${update.version}: the download was stopped to start again`); return {ok: false, stopped: true}; }
      flow.failed(error);
      appLog('update', `install failed: ${error.message}`, {step: progress.step, bytes: progress.bytes, total: progress.total});
      const text = displayText(error, error.message);
      show({step: 'failed', quiet: 0, why: error.why || '', error: text});
      return {ok: false, text, url: update.url};
    }
  }
  // Menu → Check for Updates…: always answers (up to date, an update to install, or why it couldn't check).
  async function checkForUpdatesNow() {
    if (busy() && parentWindow()) { toWindow('updateShow'); return; }   // it is on its way: the window's own pop-up says how far
    const result = await checkForUpdate(true, {told: true}), parent = parentWindow();
    if (result?.offer && parent && !parent.webContents?.isLoading?.()) { parent.show?.(); toWindow('updateShow'); return; }   // a window still loading hears nothing, so the native answer below asks; else it has the offer already ('update'): its one pop-up asks, with the link to what is new (owner, 21 Dec 2026: "why I don't have a button for What's new")
    const shown = appMenu.answer(result, app.getVersion());
    const {response} = await dialog.showMessageBox(parent, {popup: 'update-ready', type: shown.type, message: shown.message, detail: shown.detail,
      buttons: shown.buttons, defaultId: 0, cancelId: shown.buttons.length - 1});
    if (!shown.install || response !== 0) return;
    const installed = await installUpdate();
    if (installed.manual && installed.url) openExternal(installed.url);
    if (!installed.ok && !(parent && progress?.step === 'failed')) dialog.showMessageBox(parent, {popup: 'update-install-failed', type: 'warning', message: t('native.updateInstallFailed'), detail: installed.text, buttons: [t('native.ok')]});
  }
  return {getUpdateProgress: () => progress, getUpdateOffer: () => updateOffer, setUpdateOffer: value => { updateOffer = value; }, getUpdateCheckedAt: () => updateCheckedAt, FROM_SOURCE, FROM_STORE, betaOn, testerOn, testerLogsOn, checkForUpdate, buildMenu, trackSetup, installUpdate, checkForUpdatesNow, channels};
}
