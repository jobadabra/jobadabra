// The window: setup wizard on first run, then Focus, Jobs, Strategy, sessions and Settings, one module per page
// (pages/). It only talks to the app through window.pilot (preload.cjs); it never sees a key's value.
// Each page's start-up code runs here in the order it always has.
import {init as core} from './pages/core.js';
import {installPopupEvents} from './popup-events.js';
import {installTooltips} from './tooltip.js';
installTooltips();   // one tooltip for every icon-only button (A149)
installPopupEvents();   // every pop-up counted by its name, before any page can open one (owner, 15 Dec 2026)
import {liveEvent} from './pages/session-live.js';   // __jp.liveEvent: a shot feeds the live card the pictures main would send
import {offerBrowser, showBrowserProgress} from './pages/browser-progress.js';   // __jp.browserProgress: a shot draws a download step
import {shared} from './pages/shared.js';
import {applyingNow, fillingNow, refreshSessions, removeSession, sessionList, sessionLogo} from './pages/sessions.js';
import {openSession} from './pages/session-log.js';
import {doStep} from './pages/step-press.js';
import {wireBoardSession} from './pages/jobs-board.js';
import {createRowApply} from './pages/jobs-apply-row.js';
import {renderJobs} from './pages/jobs-render.js';
import {init as wizard} from './pages/wizard.js';
import {init as cvBuild, cvSaved} from './pages/cv-build.js';
import {init as linkedinImport} from './pages/linkedin-import.js';
import {init as demo} from './pages/demo.js';
import {init as activity} from './pages/activity.js';
import {init as strategyReview} from './pages/strategy-review.js';
import {init as settings, openSetting} from './pages/settings.js';
import {init as theme} from './pages/theme.js';
import {init as textSize} from './pages/text-size.js';
import {init as nav, paletteCommands, openView} from './pages/nav.js';
import {showTour} from './pages/menu.js';
import {nextPart, drawerActions} from './job-drawer/drawer-actions.js';
import {openFact, openReadinessQueue} from './pages/jobs-readiness-queue.js';
import {init as sidebarRail} from './sidebar-rail.js';
import {init as jobs, showJobsIn} from './pages/jobs.js';
import {init as strategy} from './pages/strategy.js';
import {init as profile} from './pages/profile.js';
import {init as connections} from './pages/connections.js';
import {startSendHold} from './send-hold.js';
import {init as actions} from './pages/actions.js';
import {init as runsTab, showRunsTab} from './pages/runs-tab.js';
import {init as cvChange} from './pages/cv-change.js';
import {chooseBackupFolder, init as data} from './pages/data.js';
import {init as storeKept} from './pages/store-kept.js';
import {init as startup, toastMessage} from './pages/startup.js';
import {bindStoreToast} from './store-ask-once.js';
import {init as calendar} from './pages/calendar.js';
import {init as interviews, openDraft} from './pages/interviews.js';
import {init as reports} from './pages/reports.js';
import {init as matchCheck} from './pages/match-check.js';
import {init as tune} from './pages/tune.js';
import {init as focus} from './pages/focus.js';
import {askStoredWith} from './cloud-consent-ask.js';
import {askStored, init as restorePage} from './pages/restore.js';
import {init as restoreNotice} from './pages/restore-notice.js';
import {init as welcomeSignIn} from './pages/welcome-sign-in.js';
import {init as afterImport} from './pages/after-import.js';   // what to reconnect after a backup was imported
import {init as feedback} from './pages/feedback.js';
import {init as logs} from './pages/logs.js';
import {init as happened} from './pages/happened.js';
import {init as sessions} from './pages/sessions.js';
import {init as readyTab, showApplyingTab} from './pages/ready-tab.js';
import {init as sessionMenu, jobRuns} from './pages/session-menu-runs.js';
import {init as applyingPage} from './pages/applying-page.js';
import {init as sessionNeeds, reviewStates} from './pages/session-needs.js';
import {init as sessionStop} from './pages/session-stop.js';
import {init as sessionCancelAll} from './pages/session-cancel-all.js';
import {init as sessionLog} from './pages/session-log.js';
import {init as stateWatch} from './pages/state-watch.js';
import {init as phoneRows} from './pages/phone-rows.js';
import {init as runsPage} from './pages/runs-page.js';
import {init as openItem} from './pages/open-item.js';
import {init as reassign} from './pages/reassign.js';
import {init as prep} from './pages/prep.js';
import {init as update, tellReady, report as updateReport, offer as updateOffer, showFromMenu as updateShow} from './pages/update.js';
import {init as build} from './pages/build.js';
import {init as extensionUpdate} from './pages/extension-update.js';
import {init as telemetry} from './pages/telemetry.js';
import {init as consentSetting} from './pages/consent-setting.js';
import {init as fillSettings} from './pages/fill-settings.js';
import {init as applySettings, save as saveApplyMode} from './pages/apply-settings.js';   // Settings → Apply
import {useApplySave} from './pages/schedule-apply.js';   // the two Apply schedules' questions
import {init as resumedDownload} from './pages/apply-browser.js';   // a browser download that a quit cut off: its pop-up comes back
import {init as ownBrowserCard} from './pages/own-browser-card.js';   // Settings → Apply: the browser's state and download
import {init as needsBrowser} from './pages/schedule-needs-browser.js';   // a schedule stopped by the missing browser
import {init as applyChoice} from './pages/apply-choice.js';   // the first-Apply dialog
import {init as find} from './pages/find.js';
import {init as poolShare} from './pages/pool.js';
import {init as reportForm} from './pages/report-form.js';
import {init as license} from './pages/license.js';
import {init as appFeedback} from './pages/app-feedback.js';
import {init as report} from './pages/report.js';
import {init as askCard} from './pages/ask-card.js';
import {init as practiceInit} from './practice.js';
import {init as feedbackReply} from './pages/feedback-reply.js';
import {init as whyStop} from './pages/why-stop.js';
import {init as notionConnect} from './pages/notion-connect.js';
import {init as extensionNeeded} from './pages/extension-needed.js';
import {init as hostedMoment} from './pages/hosted-moment.js';
import {init as quitPopup} from './pages/quit-popup.js';
import {init as ownPopup} from './own-popup.js';
import {init as notices} from './pages/notices.js';
import {openLinkedinConsent} from './pages/linkedin-consent.js';
import {drawHint, drawNews, init as featureHints, quiet, tellUpdate} from './pages/feature-hints.js';
import {askUpdate} from './pages/update-dialog.js';
import {stopsNow} from './pages/mini-tours.js';
import {init as notifyMoment} from './pages/notify-moment.js';
import {initBatchDock} from './pages/batch-dock.js';
import {initDiscoveryPopup} from './pages/discovery-popup.js';
import {init as confirmEmail} from './pages/confirm-email.js';   // waits for the link or code after an address is saved
import {init as employers} from './pages/employers.js';
import {sayBoardNews} from './pages/employers-board.js';
import {startListening as saveProgress} from './save-progress.js';
import {openJobPanel} from './pages/job-panel.js';
import {wireTargets} from './pages/open-target.js';
import {showSubmitted} from './job-drawer/tab-application.js';
import {renderFindCard, wireFindRow} from './pages/jobs-find.js';
import {stopRunning} from './stop-task.js';
drawerActions.apply = job => rowApply(job).start(null);   // the Jobs row's own Apply, in the saved mode (a form-only question is asked when it runs)
drawerActions.openQueue = (job, items) => openReadinessQueue(job, items);   // Why (17 Dec 2026, owner): answering readiness must never start an application

ownPopup({'linkedin-renew': () => openLinkedinConsent({mode: 'renew'})});   // before anything can ask (the question about interrupted jobs comes at the start)
sessionMenu();   // before the first wait: a list drawn while the window starts already has its ⋯ (live: "on.cv is not a function")
await core();
quitPopup();   // a quit while something works (pages/quit-popup.js)
notionConnect({toast: toastMessage, openToken: () => { document.getElementById('setting-developer').open = true; openSetting('developer'); }});
extensionNeeded();
hostedMoment();
notifyMoment();
initBatchDock();   // the Apply batch's card while it prepares (owner, 16 Dec 2026)
initDiscoveryPopup();   // one feature a day to turn on, after an hour of use (pages/discovery-popup.js; owner, 15 Dec 2026)
confirmEmail();
saveProgress();   // Search settings saves say how far they are (save-progress.js)
startSendHold();   // after a move: why nothing is sent automatically yet (send-hold.js)
await wizard();
cvBuild();   // Build a CV with the AI: its dialog and buttons (pages/cv-build.js)
linkedinImport({onCvBuilt: cvSaved});   // Import from LinkedIn: Profile → CV button, the setup's CV step and the dialog (pages/linkedin-import.js); cvSaved is what Build with AI ends with too
await demo();
await activity();
await notices();   // the menu's bell
await strategyReview();
await settings();
await theme();
await textSize();
sidebarRail();
wireBoardSession(openSession);
await nav();
await jobs();
await strategy();
await profile();
await connections();
await actions();
runsTab();
wireFindRow({showJobsIn, showRunsTab, stopRunning});   // the Find jobs row's buttons: handed in here, as jobs-find.js importing their pages would close import cycles
await reassign();
openItem();
await prep();
await update();
await build();
extensionUpdate({toast: toastMessage});   // the extension is older than the app: its notice in Settings and on Jobs (pages/extension-update.js)
bindStoreToast(toastMessage);   // the server-copy questions' one notice (store-ask-once.js)
await telemetry();
consentSetting();
fillSettings();   // Settings → Apply → Filling: the extension's fill switches (pages/fill-settings.js)
applySettings(); useApplySave(saveApplyMode); applyChoice();
await find();
await poolShare();
await reportForm();
await license();
await appFeedback();
report({openSession, sessions: () => sessionList, form: id => reviewStates.get(id), toast: toastMessage});
await feedbackReply();
askCard();
practiceInit(document.getElementById('practice-banner'));
await whyStop();
await cvChange();
await data();
storeKept();   // what the person agreed to keep on our servers (pages/store-kept.js): hidden for everyone while the server store is off
await startup();
needsBrowser();
ownBrowserCard();
resumedDownload();
await interviews();
matchCheck();
tune();
await calendar();
reports();
await focus();
afterImport();
restorePage(); askStoredWith(askStored);
restoreNotice(); welcomeSignIn();
await feedback();
await logs();
await happened();
await sessions();
await sessionNeeds();
wireTargets({sessions: () => sessionList, openJobPanel, toast: toastMessage});   // where a notice's press leads (pages/open-target.js)
const rowApply = job => createRowApply(job, {rerender: renderJobs, refresh: refreshSessions}), showReady = () => { openView('sessions'); showApplyingTab('ready'); };
readyTab({sessions: () => sessionList, logo: sessionLogo, open: {   // Applying → Ready to send: each button starts what the app already has; nothing here submits
  ...jobRuns, session: item => openSession(item.id), step: doStep, answer: (job, missing) => openReadinessQueue(job, missing, {stay: true}),
  apply: job => rowApply(job).start(null), details: job => { nextPart.set(job.url, 'readiness'); openJobPanel(job, 'application'); },
  check: () => document.getElementById('triage-open').click(), schedule: () => openSetting('schedule')}});
// Applying's sections open the verification drawer or the Applied list on Jobs.
const showApplied = () => { openView('jobs'); const card = document.querySelector('[data-stat="applied"]'); if (card?.getAttribute('aria-pressed') !== 'true') card?.click(); };
shared.openSentJob = job => { showSubmitted(job.url); openJobPanel(job, 'application'); };
applyingPage({open: item => openSession(item.id), sentJob: shared.openSentJob, applied: showApplied, notSent: item => removeSession(item, 'notSent')});   // "It wasn't sent" on a Sent row that was not confirmed (A63/A65): the same answer as the drawer's
// Why-changed: a finished check opened Ready to send — owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)": Ready to send holds saved forms only, so a check ends on Jobs, its reads on the rows.
document.addEventListener('readiness-checked', () => openView('jobs'));
document.addEventListener('open-ready-tab', showReady);   // ⌘K (pages/nav.js)
document.addEventListener('open-applying-stage', event => { openView('sessions'); showApplyingTab(event.detail); });   // ⌘K: Needs you, Filling, Sent (pages/nav.js)
document.addEventListener('open-schedules', () => openSetting('schedule'));   // a scheduled run that waits for the browser, in Recent activity (pages/activity-render.js)
sessionStop();
sessionCancelAll();
await sessionLog();
phoneRows();   // Applying for the connected iPhone's copy (pages/phone-rows.js)
stateWatch();   // states that cannot be, told to the app's reporter (pages/state-watch.js)
await runsPage();
employers();
setTimeout(() => void sayBoardNews(toastMessage), 20000);   // a board this person asked for is supported, or can't be: said once (pages/employers-board.js)
featureHints({filling: fillingNow, openDraft, toast: toastMessage, tour: showTour, addFact: openFact, chooseBackup: () => { openView('settings', {section: 'data'}); void chooseBackupFolder(false); }, open: {view: openView, applying: showApplyingTab}});
tellReady(() => quiet() || applyingNow());   // a newer version: its pop-up, once per version

// For checks and debugging (npm run shot -- --eval, the DevTools console): the window's state, read-only by convention.
window.__jp = {showTour, drawHint, drawNews, tellUpdate, askUpdate, updateReport, updateOffer, updateShow, miniStops: stopsNow, showApplyingTab, liveEvent, browserProgress: event => { offerBrowser(document.getElementById('ss-browser'), true); showBrowserProgress(event); }, findCard: renderFindCard, paletteCommands, shared, openJob: (url, tab) => { const job = shared.allJobs.find(each => each.url === url); return job ? openJobPanel(job, tab) : null; }, get sessions() { return sessionList; }, get openSession() { return sessionList.find(item => item.id === shared.openSessionId) || null; },
  terminal: () => { const term = shared.xterm; if (!term) return null; const buffer = term.buffer.active;
    return {rows: term.rows, cols: term.cols, screen: buffer.type, mouse: term.modes.mouseTrackingMode, viewportY: buffer.viewportY,
      lines: Array.from({length: term.rows}, (_, i) => buffer.getLine(buffer.viewportY + i)?.translateToString(true) || '')}; }};
