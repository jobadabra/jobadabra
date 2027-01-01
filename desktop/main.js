// Jobadabra desktop app: a local-first cockpit for the job search. Data and keys stay on this Mac.
import {setPrinter} from './lib/tailored-files.js';
import {claudeConsentOptions, claudeOffText, stuckSessionNotice} from './lib/native-notices.js';
import {initializeStartupLocale} from './lib/locale-startup.js';
import {refreshDeliveryLanguage} from './lib/notification-refresh.js';
import {ownSecretsPresent} from './lib/secrets.js'; import {registerLocaleHandlers} from './lib/locale-handlers.js';
import {app, BrowserWindow, clipboard, crashReporter, Menu, desktopCapturer, dialog as systemDialog, ipcMain, nativeImage, nativeTheme, Notification, powerMonitor, safeStorage, screen, session, shell, systemPreferences} from 'electron';
import {guard as applyChoiceGuard} from './lib/apply-choice-gate.js'; import {countActions} from './lib/action-events.js';
import {aiNameOf, claudeFamily} from './lib/ai/names.js';
import {keysOf} from './lib/ai/index.js';
import {takeoverOffered, takeoverOn} from './lib/claude-ready.js';
import {SHOW_RESUME_CLAUDE} from './renderer/claude-help.js';
import {setPdfReader} from './lib/ai/codex-cli.js';
import {electronPdfReader} from './lib/ai/pdf-pages.js';
import {recordIpc} from './lib/e2e-ipc.js';
import {standInHost, watchRunner} from './lib/e2e-host.js';
import {isTwin, twinRefusal} from './lib/twin.js';
import {forWindow} from './lib/site-accounts.js';
import {channelsOf, refreshLanguage} from './lib/notify-channel.js';
import {computerName} from './lib/install-names.js';
import * as devMarker from './lib/dev-marker.js';
import {hideWindows} from './lib/e2e-hidden.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as apply from './lib/apply.js';
import {createRestarter} from './lib/restart.js';
import {installAppLinks} from './lib/app-links.js';
import {claimInstance, startWhenReady, installQuitHandling} from './lib/lifecycle.js';
import * as critical from './lib/critical.js';
import {createQuitPopup} from './lib/quit-popup-handlers.js';
import {createOwnPopup} from './lib/own-popup-handlers.js';
import * as pageRender from './lib/page-render.js';
import {closeSessionTab, registerSessionHandlers, watchSessions} from './lib/session-handlers.js';
import {registerAppMetaHandlers} from './lib/app-meta-handlers.js';
import {registerInterviewHandlers} from './lib/interview-handlers.js';
import {registerCvAndLettersHandlers} from './lib/cv-handlers.js';
import {registerPortraitHandlers} from './lib/portrait-handlers.js';
import {registerCvBuildHandlers} from './lib/cv-build-handlers.js';
import {registerExperienceHandlers} from './lib/experience-handlers.js';
import {registerContactHandlers} from './lib/contact-handlers.js';
import {registerStoreHandlers, settleStore, startOnNotionIfEmpty, storeState} from './lib/store-handlers.js';
import {registerJobPageHandlers} from './lib/job-page-handlers.js';
import {registerTextHandlers} from './lib/text-handlers.js';
import {registerReportsHandlers} from './lib/reports-handlers.js';
import {registerEmployersHandlers} from './lib/employers-handlers.js';
import {registerFormFillsHandlers} from './lib/form-fills-handlers.js';
import {registerSearchesHandlers} from './lib/searches-handlers.js';
import {registerSearchTuningHandlers} from './lib/search-tuning-handlers.js';
import {settingsDepsFor} from './lib/settings-deps.js';
import {createSessionFlow} from './lib/session-flow.js'; import {closedPostingEnder} from './lib/unreached-forms.js';
import * as cvlib from './lib/cv.js';
import * as github from './lib/github.js';
import * as reminders from './lib/interview-reminders.js';
import * as engineLog from './lib/engine-log.js';
import * as requestLog from './lib/request-log.js';
import * as sentLog from './lib/sent-log.js';
import {alwaysOnMailSecrets} from './lib/gmail-imap-handlers.js';
import * as targets from './renderer/targets.js';
import {clearlyTechnical} from './renderer/audience.js';   // pure (no DOM), the same rule as src/coverage.py   // pure (no DOM), shared with the window
import * as notion from './lib/notion.js';
import * as telegram from './lib/telegram.js';
import * as pipeline from './lib/pipeline.js';
import * as server from './lib/server.js'; import {openPagesOf, stopBeforeQuit} from './lib/stop-before-quit.js';
import * as terminals from './lib/terminals.js'; import {keptFormsFor} from './lib/kept-forms.js';
import * as transcript from './lib/transcript.js';
import {offerMove} from './lib/applications.js';
import * as aiFree from './lib/ai-free.js';
import * as claudeCode from './lib/claude-code.js';
import * as setupFunnel from './lib/setup-funnel.js';
import {sharedRead} from './lib/shared-read.js';
import * as pendingLicense from './lib/pending-license.js';
import * as installSource from './lib/install-source.js';
import * as review from './lib/review.js';
import * as sessionRuns from './lib/session-runs.js';
import {closeFormTab} from './lib/form-tab.js';
import {log as appLog, logEarly, logTo} from './lib/log.js';
import electronLog from 'electron-log/main.js';
import {versionLine} from './lib/window-log.js';
import * as viewCache from './lib/view-cache.js';
import * as migrate from './lib/migrate.js';
import * as reset from './lib/reset.js';
import {createDataJob} from './lib/data-job.js';
import {createCvSync} from './lib/cv-sync.js';
import {installCrashMonitors} from './lib/crash-monitors.js';
import * as backup from './lib/backup.js';
import * as notionGate from './lib/notion-gate.js';
import * as notionWorkspace from './lib/notion-workspace.js';
import {createStorage, safeStorageCrypto} from './lib/storage.js';
import {fileURLToPath} from 'node:url';
import * as licenseLib from './lib/license.js'; import * as trialServer from './lib/trial-server.js';
import * as demo from './lib/demo.js';
import * as intelLib from './renderer/intel.js'; import {jobKeyOf} from './renderer/same-job.js';
import {registerBrowserHandlers} from './lib/browser-handlers.js';
import {registerVisitsHandlers} from './lib/visits-handlers.js';
import {registerKitHandlers} from './lib/kit-handlers.js';
import {extensionGate, registerApplyHandlers} from './lib/apply-handlers.js';
import {registerFocusHandlers} from './lib/focus-handlers.js';
import {registerSystemHandlers} from './lib/system-handlers.js';
import {registerLeadsHandlers} from './lib/leads-handlers.js';
import * as calltap from './lib/calltap.js';
import * as interviews from './lib/interviews.js';
import {registerJobActionsHandlers} from './lib/job-actions-handlers.js';
import {registerCloudHandlers} from './lib/cloud-handlers.js';
import {registerJobsHandlers} from './lib/jobs-handlers.js';
import {registerJobsExportHandlers} from './lib/jobs-export-handlers.js';
import {registerStrategyDraftHandlers} from './lib/strategy-draft-handlers.js';
import {registerDraftEditHandlers} from './lib/draft-edit-handlers.js';
import {aiNeed, planTrouble, registerSetupHandlers} from './lib/setup-handlers.js';   // aiNeed: Apply's "Your AI isn't working yet"; planTrouble: Settings' AI row (lib/ai-needed.js)
import {registerExtServerHandlers} from './lib/ext-server-handlers.js';
import {registerBackgroundHandlers} from './lib/background-handlers.js';
import {createAppNotify} from './lib/app-notify.js'; import {startLearnedTold} from './lib/learned-told.js'; import {quietNotifier} from './lib/scheduled-sessions.js';
import {retrySave, watchSaves} from './lib/save-notice.js';
import {registerSwipe} from './lib/swipe-handlers.js'; import {createAppUpdates} from './lib/app-updates.js'; import {createZoom} from './lib/zoom-handlers.js';
import {createMainWindow} from './lib/main-window.js'; import {openOutside} from './lib/open-outside.js';
import {createAppReminders} from './lib/app-reminders.js';
import {createCvWindows} from './lib/cv-windows.js';
import {createAppAllowance, keyHealth} from './lib/app-allowance.js';
import {keepLegacyIdentity} from './lib/app-identity.js'; import {helperReady} from './lib/helper-ready.js';
import {registerTelemetryHandlers} from './lib/telemetry-handlers.js';

// Recent activity: Notion ⏱️ Search runs rows (run-history.js), refreshed every 15 s, and the jobs just sent to
// GitHub that haven't opened their row yet.
const cloud = () => demo.cloudRuns(storage?.settings(), DEMO);   // never in the demo (lib/demo.js cloudRuns)
let telemetry = null;  // technical reports (lib/telemetry.js), made once storage exists
let analytics = null;  // usage events (lib/analytics.js, PostHog); crash reports (lib/sentry.js) have the same gate and switch as telemetry
let trail = null;  // lib/sentry.js note(): the last steps, attached to the next crash report
const track = (event, props) => { analytics?.track(event, props); trail?.(event, props); };   // signals of use stay out of the crash trail (lib/telemetry-handlers.js)
let recipeReporterRef = null;  // the batched, anonymous product counts (lib/recipes.js), made when the app is ready
let license = null;  // the free allowance and license keys (lib/license.js), made once storage exists
const {dialog, show: showPopup} = createOwnPopup({ipcMain, system: systemDialog, app, getWindow: () => window, toWindow: (...args) => toWindow(...args), log: appLog});   // questions as our own pop-up
const zoom = createZoom({screen, getWindow: () => window, getStorage: () => storage, toWindow});   // the window's size, remembered (lib/zoom-handlers.js)
const {getUpdateOffer, getUpdateProgress, setUpdateOffer, getUpdateCheckedAt, FROM_SOURCE, FROM_STORE, betaOn, testerOn, testerLogsOn, checkForUpdate, buildMenu, trackSetup, installUpdate, channels} =
  createAppUpdates({zoom, Menu, app, dialog, isDemo: () => DEMO, getStorage: () => storage, getTelemetry: () => telemetry, toWindow, track, getWindow: () => window, openExternal: url => openOutside(shell, url)});   // lib/app-updates.js
const here = path.dirname(fileURLToPath(import.meta.url));
// Demo mode (JOBADABRA_DEMO=1, with JOBADABRA_USER_DATA pointing at a copy of demo/): fictional
// profile and jobs for screenshots (scripts/screenshots.mjs). Nothing is contacted: no Python, Telegram,
// GitHub or local server, and the keys in demo/secrets.json are placeholders stored unencrypted.
// "Look around first" (setup wizard, lib/demo.js) starts it too, with --jobadabra-demo=<a fresh copy of demo/>:
// the same, plus the banner with "Set up my own", and the actions that would reach outside answer "demo".
const DEMO_FOLDER = demo.folderFrom(process.argv);
const LOOK_AROUND = !!DEMO_FOLDER;
const DEMO = !!process.env.JOBADABRA_DEMO || LOOK_AROUND;
const {licenseState, allowanceBlock, allowanceGate, aiGate, aiCaps, watchAiCaps, readSites, scoreVisitJobs, healthOnce, getPlan} = createAppAllowance({DEMO, getLicense: () => license, log: line => log(line), getStorage: () => storage, getTelemetry: () => telemetry, toWindow});   // lib/app-allowance.js
const JOBS_PAGE = 200;   // the Jobs list's first page; each "Show more" adds 500
const HIDDEN = hideWindows({app, BrowserWindow});   // an e2e run: windows never show or take focus (lib/e2e-hidden.js)
pipeline.setDemo(DEMO);  // Python: only the jobs that read the demo folder
// Always on also gives the repo the Google sign-in (kept in the Keychain by the Python side, not the app's store).
github.setExtraSecrets(() => (DEMO ? {} : alwaysOnMailSecrets()));   // Google (Calendar) and Gmail's connection through Truto (the app password, switched off, when its route is on)
setPdfReader(electronPdfReader(BrowserWindow));   // Codex reads a PDF as its pages' pictures and text (lib/ai/pdf-pages.js)
// The user's repo runs this app's own release of the code (a source checkout: main), so both update together.
github.setEngineRef(app.isPackaged ? `desktop-v${app.getVersion()}` : 'main');
// Version shown in the About box and the sidebar. build-info.json is written by the packaged build
// (scripts/stage.mjs --app); without it this is a development copy (npm start).
const buildInfo = (() => { try { return JSON.parse(fs.readFileSync(path.join(here, 'build-info.json'), 'utf8')); } catch { return null; } })();
const about = {version: app.getVersion(), build: buildInfo?.build || null, commit: buildInfo?.commit || null, dev: !app.isPackaged && !DEMO, mark: devMarker.mark(),
  label: DEMO ? app.getVersion() : buildInfo ? `${app.getVersion()} (build ${buildInfo.build}, ${buildInfo.commit})` : `${app.getVersion()} (development)`};
let storage;
let window, applyBatch, tailorFor, quitGuard;   // one Apply batch, and one job's tailored CV and letter (lib/apply-handlers.js), kept for the schedule (lib/background-handlers.js); the quit check (installQuitHandling), read when a second copy starts
// AI steps can run: the user chose their own Claude Code, or saved an API key (lib/claude-code.js).
const aiReady = () => claudeCode.aiReadyWith(storage.settings(), keysOf(storage));
let polling = null;

function restartTelegram() {
  polling?.stop();
  if (isTwin()) { polling = null; return; }   // a twin never polls the owner's bot (lib/twin.js)
  polling = telegram.startPolling(storage, log, undefined, dispatchNote);
}

const {openNotion, applyTheme, createWindow, windowBackground} = createMainWindow({BrowserWindow, DEMO, HIDDEN, app, dialog, here, nativeTheme, shell, getWindow: () => window, setWindow: value => { window = value; }, getZoom: () => zoom, getStorage: () => storage});   // lib/main-window.js

// Every message to the window goes through here: a closed or crashed window is skipped, never a crash.
function toWindow(...args) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(...args);
}
const log = line => { if (pipeline.isDataLine(line)) return; pipeline.keep(line); toWindow('log', line); };   // JSON answers are for the app, not the window   // a running task keeps what the window was shown (lib/pipeline.js keep)

// Every cloud run this app starts is written to its own log, with the caller named at the call site: a dispatch
// spends money and time on GitHub, and two runs 38 s apart for one interview could not be told apart afterwards
// without it (1 Oct 2026). Lines: `start <caller> → <workflow> (<mode>) #<digest> in <repo>`, then `sent`/`failed`.
const dispatchNote = line => appLog('dispatch', line);
const dispatchCloud = (why, inputs, workflow) =>
  github.cloudDispatch(storage, log, {note: dispatchNote})(inputs, workflow, why);

const {keepLook, printPdf, renderDocx, openTailoredCv, readCvPdf, pageImages} = createCvWindows({BrowserWindow, HIDDEN, clipboard, shell, getStorage: () => storage}); setPrinter(printPdf);   // lib/cv-windows.js; a job's missing file is printed again (lib/tailored-files.js)
watchSaves({app, dialog, toWindow}); ipcMain.handle('retrySave', retrySave);   // a private file Windows holds too long: pop-up with Retry, last try at quit (lib/save-notice.js)
const {notify, activity, announceRuns} = createAppNotify({DEMO, Notification, app, getStorage: () => storage, targets, toWindow, showPopup, getWindow: () => window}); startLearnedTold(notify);   // lib/app-notify.js; "Learned 3 new things", once a batch (lib/learned-told.js)

function handlers() {
  // Demo mode: what would reach outside or change this computer answers "demo" instead (lib/demo.js BLOCKED).
  if (DEMO) ipcMain.handle = demo.guard(ipcMain.handle.bind(ipcMain), appLog);
  // End-to-end run: log every call the window makes (the interaction probe reads it, see lib/e2e-ipc.js).
  ipcMain.handle = applyChoiceGuard(ipcMain.handle.bind(ipcMain), () => storage, appLog); ipcMain.handle = countActions(ipcMain.handle, track);   // first Apply: choose how to apply first (lib/apply-choice-gate.js); then a listed press is counted (lib/action-events.js)
  if (process.env.JOBADABRA_E2E) { globalThis.__jpIpc = []; ipcMain.handle = recordIpc(ipcMain.handle.bind(ipcMain), globalThis.__jpIpc); }
  standInHost({shell, clipboard, app}); watchRunner(() => app.exit(0));   // a test run's calls to the owner's browser, Finder, clipboard and login items are recorded, never made; the app ends when its runner does (lib/e2e-host.js)
  // Notion later: without Notion the app only tries; a tracking action returns notionGate.needs(reason) and the window
  // opens the connect dialog (pages/core.js gated()). null = go on.
  const needsNotion = reason => {
    const answer = notionGate.check(storage, reason, {demo: DEMO});
    if (answer) appLog('notion', 'gate', {reason, outcome: 'asked'});
    return answer;
  };
  ipcMain.handle('state', () => ({
    about,
    settings: forWindow(storage.settings()),   // the window shows the effective choice, whatever was never saved
    secrets: storage.secretsPresent(), aiKeyBad: keyHealth(storage).secret, aiKeyWhy: keyHealth(storage).why, aiPlanTrouble: planTrouble(storage), ownSecrets: ownSecretsPresent(storage), notifyBy: channelsOf(storage),   // how the person is told (Connections: Telegram optional once e-mail is chosen)
    hasCv: fs.existsSync(storage.path('cv.pdf')), hasProfile: !!(storage.settings().setupDone && (storage.settings().notionIds?.NOTION_PROFILE_PAGE_ID || storage.readText('profile.md'))),
    folder: storage.dir,
    store: storeState(storage),   // where the data lives (lib/store): {label, caps, trying}
    // Notion page links only when Notion is the store (lib/store): with the data on this Mac, none.
    notion: storage.secret('NOTION_TOKEN') && notionGate.onNotion(storage) ? Object.fromEntries(Object.entries(storage.settings().notionIds || {})
      .map(([env, id]) => [env, notion.pageUrl(id)])) : null,
    templateUrl: notion.TEMPLATE.template_url,
    notionReasons: notionGate.REASONS,  // the sentences after "Connect Notion …" (one source: lib/notion-gate.js)
    notionTitles: {...notion.TEMPLATE.databases, ...notion.TEMPLATE.pages},
    demo: DEMO ? {lookAround: LOOK_AROUND} : null,
  }));
  // "Look around first" (setup wizard): restart on a fresh copy of the demo data. The user's own folder, keys and
  // setup step stay as they are; "Set up my own" (leaveDemo) restarts back into them.
  ipcMain.handle('lookAround', async (_, from = '') => {
    let folder;
    try { folder = demo.prepare(demo.folder(here)); } catch (error) { return {ok: false, error: `The demo couldn't start: ${error.message}`}; }
    if (telemetry) {
      telemetry.record('setup', setupFunnel.lookAround(String(from), storage.settings()));
      await Promise.race([telemetry.flush(), new Promise(resolve => setTimeout(resolve, 1500))]);  // else sent at the next start
    }
    restartApp('look around (demo)', {args: demo.restartArgs(process.argv, folder)});
    return {ok: true};
  });
  ipcMain.handle('leaveDemo', () => {
    if (!LOOK_AROUND) return {ok: false};
    restartApp('leave the demo', {args: demo.restartArgs(process.argv)});
    return {ok: true};
  });
  // Connect to the user's Notion with a token (pasted, or from "Connect with Notion"): find the workspace, or
  // build it from the schema (lib/notion-workspace.js; templateRoot: the page Notion just copied the template into).
  let notionFrom = 'token';
  async function connectNotion(token, {templateRoot = null} = {}) {
    try {
      const titles = {...notion.TEMPLATE.databases, ...notion.TEMPLATE.pages};
      const send = progress => toWindow('notionProgress', {...progress, titles});
      const result = await notionWorkspace.connectWorkspace(token, {templateRoot, fresh: !Object.keys(storage.settings().notionIds || {}).length, onProgress: send});
      let kept = null, startedOnNotion = false;
      if (result.ok) {
        storage.setSecret('NOTION_TOKEN', token);
        storage.saveSettings({notionIds: result.ids});
        // Notion later: a strategy kept on this Mac while trying moves in (lib/migrate.js 'strategy from this Mac'). A workspace the
        // app just built (or Notion just copied the template into) is empty, so this Mac's strategy wins; any other workspace
        // already had data, and Notion wins. Saved first, so a step that fails retries next start with the same answer.
        const hadLocal = !!(storage.readText('profile.md').trim() || storage.readText('answers.md').trim());
        // This Mac's store with nothing in it yet: the data lives in Notion from now on. First, so the answer below reads the store as it is now (a Notion store takes this Mac's strategy in).
        if (!DEMO) startedOnNotion = await startOnNotionIfEmpty(storage, {log: appLog}).catch(error => { log(`Store not switched to Notion: ${error.message}`); return false; });
        storage.saveSettings(migrate.connectSettings(storage.settings(), {hadLocal, fresh: !!(result.built?.length || templateRoot)}));
        if (!DEMO) {
          if (hadLocal) send({moving: true});
          const moved = await migrate.run(storage, log);  // anything kept on this Mac moves in now
          kept = storage.settings().notionKeptFolder || null;
          if (kept) storage.saveSettings({notionKeptFolder: undefined});
          // A page made by this connect (Notion's template copy, or built by the app) is named after this computer and today, so a second
          // install connecting the same Notion doesn't leave two pages both called "Jobadabra". Never blocks the connect.
          const fresh = !!(result.built?.length || templateRoot);
          const page = fresh ? await notion.nameWorkspace(token, result.ids, notion.workspaceTitle(computerName()))
            .catch(error => { log(`Notion page not renamed: ${error.message}`); return null; }) : null;
          if (storage.settings().importedNotion) storage.saveSettings({importedNotion: null});   // the import's warning has done its job
          appLog('notion', 'connected', {from: notionFrom, fresh, page: page?.id?.slice(-8) || '', renamed: !!page?.renamed, moved, kept: !!kept, hadLocal});
          syncCv();
          // What was scored before Notion reaches Job Matches, with no AI spend; with Always on GitHub's next run does it.
          if (hadLocal || moved.length) { if (!cloud()) pipeline.syncMatches(storage, log).catch(error => log(`Job Matches not synced: ${error.message}`)); }
        }
      }
      return {...result, titles, kept, startedOnNotion, stayedOnMac: !!result.ok && storage.settings().store === 'sqlite'};
    } catch (error) {
      return {ok: false, error: error.status === 401 ? 'Notion rejected this token. Copy the API token of your Jobadabra connection again (Developer tools → Connections).' : error.message};
    }
  }
  if (!DEMO) settleStore(storage, {log: appLog});   // a new install's data on this Mac, a connected Notion stays Notion (D7)
  registerStoreHandlers({ipcMain, storage, DEMO, log: appLog, toWindow});   // lib/store-handlers.js: Settings → Your data
  registerContactHandlers({ipcMain, storage, DEMO, connected: () => notionGate.tracking(storage), needsNotion, log: appLog,   // lib/contact-handlers.js
    contactSaved: saved => server.contactSaved(storage, saved)});
  registerSetupHandlers({app, BrowserWindow, here, HIDDEN, windowBackground, clipboard, DEMO, connectNotion, dialog, handleImportant, ipcMain, licenseState, needsNotion, shell, storage, syncCv, getTelemetry: () => telemetry, track, trackSetup, getWindow: () => window, keepLook, renderDocx, toWindow,
    setNotionFrom: value => { notionFrom = value; }});   // lib/setup-handlers.js
  registerStrategyDraftHandlers({DEMO, here, ipcMain, storage, syncCv, toWindow, trackSetup});   // lib/strategy-draft-handlers.js
  registerDraftEditHandlers({ipcMain});   // lib/draft-edit-handlers.js: the draft edited through the Strategy cards
  registerJobPageHandlers({ipcMain, storage, DEMO, here, dialog, log: appLog});   // lib/job-page-handlers.js: Jobs → a job's page
  registerTextHandlers({ipcMain, storage, DEMO, log: appLog});   // lib/text-handlers.js: Settings → Profile's texts
  registerReportsHandlers({ipcMain, storage, DEMO, here, log: appLog});   // lib/reports-handlers.js: Reports → insights
  registerEmployersHandlers({ipcMain, storage, DEMO, here, log: appLog, scoutFromPage: file => pipeline.scout(storage, log, 'you', {paste: file})});   // lib/employers-handlers.js: the Employers page
  registerSearchesHandlers({ipcMain, storage, DEMO, here, log: appLog});   // lib/searches-handlers.js: Reports → Searches
  registerFormFillsHandlers({ipcMain, storage, DEMO, here, log: appLog});   // lib/form-fills-handlers.js: Reports → Form fills
  registerJobsExportHandlers({DEMO, app, dialog, getWindow: () => window, ipcMain, licenseState, storage});   // lib/jobs-export-handlers.js
  registerJobsHandlers({DEMO, JOBS_PAGE, activity, aiGate, allowanceBlock: allowanceGate, app, cloud, dispatchCloud, here, ipcMain, log, needsNotion, shell, storage, toWindow, track});   // lib/jobs-handlers.js
  registerCloudHandlers({DEMO, cloud, dialog, handleImportant, ipcMain, needsNotion, powerMonitor, restartTelegram, shell, storage, toWindow, getWindow: () => window});   // lib/cloud-handlers.js
  registerJobActionsHandlers({DEMO, allowanceBlock: allowanceGate, cloud, dispatchCloud, dispatchNote, intelLib, ipcMain, log, needsNotion, getRecipeReporter: () => recipeReporterRef, storage});   // lib/job-actions-handlers.js
  const settingsDeps = settingsDepsFor(toWindow);   // lib/settings-deps.js
  registerSearchTuningHandlers({DEMO, activity, here, ipcMain, needsNotion, getRecipeReporter: () => recipeReporterRef, storage, toWindow});   // lib/search-tuning-handlers.js
  registerInterviewHandlers({appLog, calltap, cloud, DEMO, dialog, dispatchCloud, handleImportant, here, interviews, ipcMain, needsNotion, notify, reminders,
    sharedRead, shell, storage, toWindow, viewCache, getWindow: () => window});   // the Interviews page (lib/interview-handlers.js)
  registerLeadsHandlers({DEMO, aiReady, app, clipboard, ipcMain, log, nativeImage, needsNotion, storage, toWindow});   // lib/leads-handlers.js
  registerSystemHandlers({DEMO, about, app, backupNow, dataJob, dialog, handleImportant, ipcMain, mediaAccess, getResetDone: () => resetDone, restartApp, shell, storage, getWindow: () => window});   // lib/system-handlers.js
  zoom.register(ipcMain); registerSwipe(ipcMain, systemPreferences); registerFocusHandlers({DEMO, aiReady, app, applyTheme, clearlyTechnical, here, ipcMain, log, needsNotion, settingsDeps, storage, toWindow, track});   // lib/focus-handlers.js
  const {prepareKitFor, tailorCv, finishJob} = registerKitHandlers({DEMO, aiReady, allowanceBlock: allowanceGate, app, ipcMain, keepLook, log, needsNotion, notify, openTailoredCv, pageImages, powerMonitor, printPdf, readCvPdf, renderDocx, shell, storage, track});   // lib/kit-handlers.js
  registerSessionHandlers({ipcMain, appLog, storage, getWindow: () => window, dialog, nativeImage, here,
    DEMO, extensionGate, apply, pipeline, review, server, notion, claudeConsent, getRecipeReporter: () => recipeReporterRef, version: app.getVersion()});
  registerAppMetaHandlers({DEMO, FROM_SOURCE, FROM_STORE, restartAfterQuitGuard: reason => restarter.askRestart(reason), app, betaOn, checkForUpdate, cloud, dialog, installUpdate, ipcMain, licenseState, log, storage, testerLogsOn, testerOn, track,
    getLicense: () => license, getPlan, aiCaps, shell, getTelemetry: () => telemetry, getUpdateOffer, getUpdateProgress, setUpdateOffer,
    getUpdateCheckedAt, getWindow: () => window, channels});   // lib/app-meta-handlers.js
  const {showForm, ...applyCalls} = registerApplyHandlers({DEMO, extensionGate, aiNeeded: () => aiNeed(storage), allowanceBlock: allowanceGate, claudeConsent, cloud, here, ipcMain, log, nativeTheme, needsNotion, prepareKitFor, tailorCv, finishJob, getRecipeReporter: () => recipeReporterRef, shell, startClaude, storage, toWindow, track}); ({applyBatch, tailorFor} = applyCalls);   // lib/apply-handlers.js
  registerCvAndLettersHandlers({BrowserWindow, DEMO, aiGate, cvOf, handleImportant, ipcMain, keepLook, openTailoredCv, printPdf, shell, storage, tailorCv, tailoring, toWindow});   // lib/cv-handlers.js
  registerPortraitHandlers({DEMO, ipcMain, storage});   // lib/portrait-handlers.js
  registerCvBuildHandlers({dialog, getWindow: () => window, ipcMain, printPdf, shell, storage, syncCv});   // lib/cv-build-handlers.js
  registerExperienceHandlers({DEMO, dialog, getWindow: () => window, ipcMain, shell, storage});   // lib/experience-handlers.js
  registerVisitsHandlers({DEMO, allowanceBlock, here, ipcMain, log, notify, readSites, shell, storage});   // lib/visits-handlers.js
  registerBrowserHandlers({app, BrowserWindow, clipboard, DEMO, HIDDEN, ipcMain, openNotion, shell, showForm, storage});   // lib/browser-handlers.js
}

// Started from a terminal that's since closed, writing a log line fails (EIO/EPIPE); that must never crash the app.
for (const stream of [process.stdout, process.stderr]) stream?.on?.('error', () => {});

// A separate data folder for tests and demos (JOBADABRA_USER_DATA), so they never touch the real one (nor move it: lib/app-identity.js moves a pre-rename folder).
const {sealer, chooseName, ready} = keepLegacyIdentity({app, ready: helperReady({app, session, log: text => logEarly('app', text)}), safeStorage, isFirstCopy: () => firstCopy, userDataOverride: DEMO_FOLDER || process.env.JOBADABRA_USER_DATA || '', log: text => logEarly('data', text), restart: args => { logTo(path.join(app.getPath('userData'), 'logs'), electronLog); restartApp('the saved keys are still under the old name', {args}); }});   // macOS: the Keychain item is "Jobadabra Safe Storage", an older one is moved (lib/keychain-migration.js)
if (DEMO_FOLDER || process.env.JOBADABRA_USER_DATA) app.setPath('userData', DEMO_FOLDER || process.env.JOBADABRA_USER_DATA);
// A live-test twin (lib/twin.js) on the real folder, or without the mirror's Notion token, stops here, before anything opens it.
if (twinRefusal()) { console.error(`Jobadabra twin refused: ${twinRefusal()}`); app.exit(3); }
// A reset asked for in Settings → Danger zone: the data folder is moved aside (or deleted) now, before anything
// opens it; the app then starts like the first time (the setup wizard).
let resetDone = null;
// What the form's panel shows about a job's CV: tailored already, or being tailored now in the window (lib/cv-handlers.js 'tailorCv').
const tailoring = new Set();
const cvOf = url => ({tailored: !!cvlib.forUrl(storage, url), working: tailoring.has(jobKeyOf(url))});
const syncCv = createCvSync({DEMO, getStorage: () => storage});   // lib/cv-sync.js
const {dataJob, backupNow} = createDataJob({toWindow, backupWith: options => backup.run(storage, {version: about?.label || '', ...options}), appLog});   // one export, import or backup at a time, its progress for the window (lib/data-job.js)
try { resetDone = reset.applyPending(app.getPath('userData')); } catch (error) { console.error('Reset failed:', error.message); resetDone = {failed: error.message}; }
chooseName();   // the Keychain item, from the folder as it is now: Electron takes the name when this file has loaded (lib/app-identity.js)

// An IPC handler whose work quitting must not cut off half-way (lib/critical.js): the quit check names it and offers to wait.
function handleImportant(channel, label, handler) {
  ipcMain.handle(channel, (...args) => critical.during(label, () => handler(...args)));
}
// Every restart says why: app.exit skips 'will-quit', so without this line a restart looks like a silent exit (a Windows e2e relaunch, 6 Oct 2026).
const restarter = createRestarter({app, log: message => appLog('window', message), beforeExit: () => Promise.allSettled([pipeline.stopRunning(), dataJob.stop()])});
function restartApp(reason, options) { restarter.restart(reason, options, {how: 'exit'}); }
// How the app ended, in logs/app.log: a Windows e2e relaunch closed with no line at all (6 Oct 2026). No line after "start" now means the
// process was killed from outside (nothing in the app can log that).
app.on('will-quit', () => appLog('window', 'quitting'));
process.on('exit', code => appLog('window', `process exit ${code}`));
// One copy per data folder: lifecycle callbacks are tested without launching Electron.
const firstCopy = claimInstance({app, started: () => !!storage, getWindow: () => window, createWindow,   // Why (3 Nov 2026, #3060, Windows tester): a second copy quits at once; the first brings its window forward (lifecycle.js), once its data is open (`started`: the start waits for lib/helper-ready.js since 21 Dec 2026). It used to stop on a blocking box first.
  quitting: () => !!quitGuard?.underWay(), reopen: () => restarter.reopenAfterQuit('a second copy was started during the quit'), onSecondCopy: duringQuit => appLog('window', duringQuit ? 'a second copy was started during the quit: it quits, the app opens again after the quit' : 'a second copy was started: it quits, this window is brought forward'),
});
if (firstCopy) installAppLinks({app, ipcMain, getWindow: () => window, createWindow, toWindow});
// Apply with Claude sessions run without asking before each action (--permission-mode bypassPermissions), so the
// user agrees once, knowing what that means; the answer is kept in settings.
// Apply with Claude for one job: the job row's button, the page's "Take over" and an account page the extension reached.
const startClaude = async (url, details = null) => !claudeFamily(storage) ? {ok: false, error: `Apply with Claude needs a Claude engine; your AI is ${aiNameOf(storage)} (Settings → Connections → AI).`}
  : !SHOW_RESUME_CLAUDE ? {ok: false, error: 'Applying by session is not available in this version. Use Fill in Chrome.'}   // the one flag (renderer/claude-help.js): no button, IPC or take-over starts it while off
  : allowanceBlock() || (await claudeConsent())
  ? apply.claudeOne(storage, url, undefined, undefined, undefined, details).then(result => {
    if (result?.ok) { track('apply_started', {how: 'claude'}); handOverForms(url); } else terminals.dropForm(url);
    return result;
  })
  : {ok: false, error: claudeOffText()};
// The Applying flows' decisions (stuck → hand-over, the stage from each report, the hand-over's tab): lib/session-flow.js, unit-tested.
let sessionFlow = null;
const flow = () => (sessionFlow ||= createSessionFlow({terminals, review, apply, appLog, toWindow, startClaude,
  claudeAllowed: () => takeoverOffered(storage),
  offerNotice: ({id, company}) => { const {title, body} = stuckSessionNotice({company}); notify(title, body, {view: 'sessions', session: id}, 'warn'); }, closeTab: session => closeSessionTab({review, closeTab: closeFormTab}, session), postingClosed: item => closedPostingEnder({DEMO, storage, toWindow, log: appLog})(item)}));   // a posting its page called closed ends at once (lib/unreached-forms.js)
const handOverForms = url => flow().handOver(url);
async function claudeConsent() {
  if (!claudeFamily(storage)) return false;   // an OpenAI engine: no Claude feature, and no question about one
  if (storage.settings().claudeConsent) return true;
  const {response} = await dialog.showMessageBox(window, claudeConsentOptions());
  if (response !== 0) return false;
  storage.saveSettings({claudeConsent: new Date().toISOString()});
  return true;
}

// Screen capture needs a permission only on the Mac; Windows lets any app capture the screen and its audio; Linux has no getMediaAccessStatus: nothing is denied.
function mediaAccess(type) {
  return typeof systemPreferences.getMediaAccessStatus !== 'function' || (process.platform !== 'darwin' && type === 'screen') ? 'granted' : systemPreferences.getMediaAccessStatus(type);
}

// The interview recorder asks for the screen's audio (the call). Chromium captures system audio on macOS 13+
// through ScreenCaptureKit behind these switches; without them (or without Screen Recording permission)
// the recorder falls back to the microphone alone.
app.commandLine.appendSwitch('enable-features', 'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride');
installCrashMonitors({getTelemetry: () => telemetry, getStorage: () => storage});   // lib/crash-monitors.js
startWhenReady({app, ready, firstCopy, getWindows: () => BrowserWindow.getAllWindows(), createWindow, start: () => {   // clean-code-ok: Why (21 Dec 2026): only `ready` is added here; the start's own steps are older code, not changed by this
  initializeStartupLocale({app});
  // Moving to Applications: Electron quits and opens the moved copy, so this start ends.
  if (offerMove({app, dialog})) return false;
  buildMenu();
  app.setAboutPanelOptions({applicationName: 'Jobadabra', applicationVersion: app.getVersion(),
    version: buildInfo ? `build ${buildInfo.build} · ${buildInfo.commit}` : 'development', copyright: '© 2026 Jobadabra'});
  if (!app.isPackaged) { app.dock?.setIcon(path.join(here, 'assets', 'icon.png')); app.dock?.setBadge(devMarker.mark()); }  // from source: never mistaken for the installed app
  logTo(path.join(app.getPath('userData'), 'logs'), electronLog); appLog('app', 'start', {version: app.getVersion(), os: `${process.platform} ${process.arch} ${os.release()}`, packaged: app.isPackaged});
  if (resetDone) appLog('data', resetDone.failed ? `reset or import not applied: ${resetDone.failed}` : `applied at start: ${resetDone.imported ? 'import' : resetDone.deleted ? 'reset (deleted)' : 'reset'}`, {backup: resetDone.backup || '', waitedMs: resetDone.waited || 0});   // waitedMs: Windows still held the folder after the old app quit
  requestLog.setFile(path.join(app.getPath('userData'), 'logs', 'notion-requests.log'));  // every Notion request, one line
  sentLog.setFile(path.join(app.getPath('userData'), 'logs', 'telegram-sent.log'));  // every message sent to Telegram, one line (lib/sent-log.js)
  engineLog.setFile(path.join(app.getPath('userData'), 'logs', 'engine.log'));  // everything a run printed, in full
  // E2E on a Linux CI runner only (no keyring there): Electron's safeStorage refuses the basic store unless told to. A user's app never takes this path.
  if (process.platform === 'linux' && process.env.JOBADABRA_E2E && process.env.CI) safeStorage.setUsePlainTextEncryption?.(true);
  storage = createStorage(app.getPath('userData'), DEMO ? {encrypt: value => value, decrypt: value => value} : safeStorageCrypto(sealer));
  registerLocaleHandlers({ipcMain, app, storage, onChange: () => { buildMenu(); void refreshDeliveryLanguage(storage, {demo: DEMO, cloud: true}); }});
  buildMenu(); void refreshDeliveryLanguage(storage, {demo: DEMO});   // saved appearance is ready; refresh derived delivery caches without blocking startup
  // An import on the Mac that made it: its sealed keys open here; an older export without them takes them from the same Profile's backup (lib/reset.js adoptBackupKeys).
  if (resetDone?.imported || reset.unsettled(storage)) {
    reset.adoptImported(storage);
    if (resetDone && storage.secret('NOTION_TOKEN')) resetDone.notionElsewhere = false;
  }
  if (resetDone?.notionElsewhere) appLog('data', 'import: Profile and tracking are in the backup\'s Notion workspace, no key came with it', {decidedBy: 'reset.notionLeftBehind'});
  // An import whose Profile is in a Notion workspace it brought no key for (lib/reset.js notionLeftBehind): the Notion dialog says to pick that one, until connected.
  if (resetDone?.notionElsewhere) storage.saveSettings({importedNotion: {page: storage.settings().notionIds?.NOTION_PROFILE_PAGE_ID || '', at: new Date().toISOString()}});
  { const lost = (storage.secretsPresent(), storage.unreadableSecrets()); if (lost.length) appLog('secrets', 'unreadable on this computer: asked again', {names: lost}); }
  const firstStart = DEMO ? null : versionLine(storage, app.getVersion(), buildInfo ? `build ${buildInfo.build} · ${buildInfo.commit}` : '');
  if (firstStart) appLog('update', firstStart);
  aiFree.apply(storage.settings()); watchAiCaps({notify, isFocused: () => !!window?.isFocused()}); if (!DEMO) aiFree.keepKey(storage, {renewed: () => toWindow('aiKeyRenewed')}).then(() => aiFree.ensureTrialKey(storage)).then(() => { void refreshLanguage(storage); return trialServer.keepFresh(storage, license); }).catch(() => {});  // Free AI, if on: the Anthropic SDK goes to our website; the old $1 credit moves over
  // Technical reports (lib/telemetry.js): on by default, off in Settings → Advanced; never in demo mode, and never
  // from a source checkout (npm start): its crashes are work in progress, not users' problems, and would open triage issues.
  license = licenseLib.create(storage, {appliedNow: () => viewCache.recall(storage, 'focus')?.result?.focus?.funnel?.steps
    ?.find(step => step.step.includes('Applied'))?.reached ?? 0});
  // A founder key left by the one-command install (lib/pending-license.js): unlock, before setup.
  if (!DEMO) {
    const taken = pendingLicense.consume(app.getPath('userData'), {license});
    if (taken) console.log(`Founder key from the installer: ${taken.ok ? `accepted` : taken.error}`);
  }
  // The channel the install came from (the install link's ?src=): kept once, reported with the app's anonymous id.
  if (!DEMO) { const channel = installSource.consume(app.getPath('userData'), storage); if (channel) appLog('install', 'channel taken from the installer', {channel}); }
  // CI smoke runs (windows-smoke.mjs) launch the packaged app with a fresh profile each time: they (any launch with CI/GITHUB_ACTIONS set) must not count as installs.
  registerTelemetryHandlers({DEMO, app, crashReporter, healthOnce, storage, testerLogsOn, testerOn, track, trackSetup,   // lib/telemetry-handlers.js
    setTelemetry: value => { telemetry = value; }, setTrail: value => { trail = value; }, setAnalytics: value => { analytics = value; }});
  applyTheme(process.env.JOBADABRA_THEME || storage.settings().theme);
  reset.adoptKeys(storage);  // keys that came with an import: stored encrypted, plain file deleted
  for (const file of pipeline.ensureConfig(storage)) appLog('config', 'removed the example notes from a settings file', {file});   // a copy made before 11 Oct 2026 kept them (lib/config-text.js)
  handlers();
  // Without Screen Recording permission there's no source (desktopCapturer rejects "Failed to get sources",
  // logged by Electron as an unhandled rejection), and Electron throws when a video request is answered
  // without video. So: when macOS says denied, refuse without asking for sources (not-determined still asks,
  // so macOS shows its prompt once); catch the rest. The recorder then shows the permission panel.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const answer = streams => { try { callback(streams); } catch {} };
    if (['denied', 'restricted'].includes(mediaAccess('screen'))) { answer({}); return; }
    desktopCapturer.getSources({types: ['screen']})
      .then(sources => answer(sources[0] ? {video: sources[0], audio: 'loopback'} : {}))
      .catch(() => answer({}));
  });
  if (!DEMO) {
    server.setNotifier(quietNotifier(storage, notify));   // silent about what a schedule started: its run's report says it
    server.setWindowSignal(toWindow);
  // The engine's pages that need their scripts run, in this app's own Chromium (lib/page-render.js): the address reaches engine runs (lib/pipeline.js).
  server.setRenderer((url, userAgent) => pageRender.renderPage(url, {BrowserWindow, userAgent}));
  pageRender.setAddress(`http://127.0.0.1:${server.PORT}/engine/render`);
  server.start(storage, error => log(error.code === 'EADDRINUSE'
      ? `Chrome extension connection is off: port ${server.PORT} is used by another program.`
      : `Chrome extension connection failed: ${error.message}`));
  }
  terminals.hideAsks(!takeoverOn); if (!DEMO) { terminals.persist(path.join(storage.dir, 'sessions.json')); terminals.restore(Date.now(), {keeps: id => keptFormsFor(storage).savedAt(id) !== null}); }  // sessions of the last run
  // Each form's last state (ready to submit?), so a restart shows it before Chrome's tabs report again.
  if (!DEMO) review.persist(path.join(storage.dir, 'review-states.json'), terminals.list().map(session => session.id));
  // A session's conversation (its Claude Code transcript) on its Agent Runs row, folded: the Mac's file doesn't last.
  // Into the store (lib/session-runs.js optionsFor): a Notion row, or the record on this Mac; none while trying.
  const saveConversation = session => {
    if (!session.runPage || !session.transcript) return;
    const talk = transcript.conversation(session.transcript);
    if (!talk?.length || talk.length === session.conversationSaved) return;
    sessionRuns.saveConversation(storage, session, talk)
      .then(count => { if (count == null) return; session.conversationSaved = count; terminals.saveNow(); }).catch(error => log(`conversation not saved: ${error.message}`));
  };
  // Each session's statistics on its Agent Runs row in Notion, a few seconds after each change (lib/session-runs.js).
  if (!DEMO) terminals.onStatus((view, session) => sessionRuns.schedule(session, () => sessionRuns.optionsFor(storage,
    {create: /^decided|^ended|^failed/.test(session.events?.at(-1)?.status || '')}), page => {
    session.runPage = page;
    terminals.saveNow();
    // Once it ended, its conversation goes on the row too (again if it was resumed and said more since).
    if (/^decided|^ended|^failed/.test(session.events?.at(-1)?.status || '')) saveConversation(session);
  }));
  // Sessions that ended before this was saved (or while Notion was busy): at start-up, none of them is running.
  if (!DEMO) for (const session of terminals.list()) { const record = terminals.record(session.id); if (record) saveConversation(record); }
  createWindow();
  terminals.onChange(watchSessions(toWindow, storage));   // lib/session-journal.js: the live step log
  registerExtServerHandlers({DEMO, app, createWindow, cvOf, flow, ipcMain, notify, readSites, scoreVisitJobs, sessionNeedsYou, storage, getTelemetry: () => telemetry, toWindow, getWindow: () => window,
    setRecipeReporter: value => { recipeReporterRef = value; }});   // lib/ext-server-handlers.js
  registerBackgroundHandlers({BrowserWindow, DEMO, announceRuns, app, applyBatch, tailorFor, backupNow, checkForUpdate, cloud, dialog, focusReminder, licenseState, log, notify, powerMonitor, restartTelegram, resumeQueue, shell, skipUntilNotion, storage, syncCv, toWindow, updatedAtStart: /updated from/.test(firstStart || '')});   // lib/background-handlers.js
}});

// Focus reminders at 11:00, 15:00 and 19:00 (this Mac's time), once per slot: a notification and a Telegram
// message when someone waits for an answer, an interview is close, or today's applications are behind the target.
const FOCUS_HOURS = [11, 15, 19];
// Notion later: loops that read Notion do nothing until it is connected, and say so once per start (they pick up by themselves after a connect).
const skippedLoops = new Set();
const {skipUntilNotion, focusReminder, resumeQueue, sessionNeedsYou} = createAppReminders({FOCUS_HOURS, dialog, log, notify, skippedLoops, getStorage: () => storage, getWindow: () => window});   // lib/app-reminders.js
// Quitting decisions read current services, so they remain testable without global mocks.
quitGuard = installQuitHandling({app, platform: process.platform,
  state: () => ({storage, window, telemetry, demo: DEMO, smoke: !!process.env.JOBADABRA_SMOKE}),
  pipeline, terminals, critical, stopDataJob: () => dataJob.stop(), dataRunning: () => !!dataJob.running(), shouldAskOnQuit: setupFunnel.shouldAskOnQuit,
  askWhyLeaving: () => toWindow('askWhyLeaving'),
  showDialog: (parent, options) => dialog.showMessageBoxSync(parent, options),
  icon: () => nativeImage.createFromPath(path.join(here, 'assets', 'icon.png')),
  getWindows: () => BrowserWindow.getAllWindows(), createWindow, toWindow, notify, log: appLog, onCancel: () => restarter.cancel(),
  popup: createQuitPopup({ipcMain, getWindow: () => window, toWindow, storage: () => storage, log: appLog}), powerMonitor, stopApplications: store => stopBeforeQuit(store, {log: appLog}), openPages: ids => openPagesOf(storage, ids),
});
