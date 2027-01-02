// "Send feedback…" in the main process: opening the dialog takes the window's screenshot (before the dialog draws over it) and builds the redacted logs text; sending uses exactly
// that held copy, so what "See what's sent" shows is what leaves (the window cannot hand in anything else). Pure parts: lib/feedback-bundle.js; the HTTP call: lib/app-feedback.js.
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import * as appFeedback from './app-feedback.js';
import {connectTries} from './connect-tries.js';
import {feedbackText} from '../i18n/feedback-notices.js';
import {applyFlowWatch} from './apply-flow-watch.js';
import {lastSearchAttempt} from './search-flow.js';
import * as pipeline from './pipeline.js';
import * as server from './server.js';
import * as terminals from './terminals.js';
import * as claudeCode from './claude-code.js';
import {keysOf} from './ai/index.js';
import {buildLogs, shotDataUrl, pageText, profileText, PROFILE_CHARS} from './feedback-bundle.js';
import {withWarningLines} from './feedback-run-warnings.js';
import {aboutYou} from './about-you.js';
import {emailOf} from './notify-channel.js';
import {logFile} from './log.js';
import {onNotion} from './notion-gate.js';
import {reportedEngine} from './ai/names.js';
import {testerMode} from './tester-mode.js';
import {osText} from '../i18n/platform.js';
import {findingOf, namesOf, writeFinding} from './tester-finding.js';
import {testerReport, testerLogs, testerState, testerEnv, uploadBundle} from './tester-bundle.js';

/** The state that matters for support: no keys, no names, no job or CV text. */
export function supportState({app, storage, getPlan, screen = ''}) {
  const settings = storage.settings();
  return {version: app.getVersion(), os: `${process.platform} ${os.release()} ${process.arch}`, locale: app.getLocale?.() || '-', screen: screen || '-',
    aiEngine: reportedEngine(storage, getPlan?.().state?.().plan), aiReady: !!claudeCode.aiReadyWith(settings, keysOf(storage)),
    store: settings.store === 'server' ? 'our servers' : onNotion(storage) ? 'notion' : osText('this Mac', process.platform), extensionPaired: !!server.extensionSeen(), theme: settings.theme || 'dark'};
}

/** The attempt id of what a report is about, read when its window opens (a later search must not take it): this session's application, or the search that finished last; '' when neither. */
export const attemptOf = ({sessionId = '', latestSearch = false, attempt = ''} = {}) => attempt || (sessionId ? applyFlowWatch.about(sessionId)?.attempt : latestSearch ? lastSearchAttempt() : '') || '';
const placeFields = ({about = '', chips = []}, attempt) => ({about: String(about).slice(0, 40), chips: Array.isArray(chips) ? chips.slice(0, 4) : [], attempt});

/** What every feedback carries, shown in "See what's sent": app version, the platform line (OS, version, architecture), the install id and the e-mail the person set for notifications (the dialog puts it in
 *  Contact, and says that we see it even when they clear it there). Why (2 Nov 2026, owner: "send the app version, the OS platform, the installation id (the email if user have set it)"). */
export function identity({app, storage}) {
  return {version: app.getVersion(), platform: appFeedback.platformLine(), install: appFeedback.installId(storage), email: emailOf(storage)};
}

/** Registers the dialog's IPC handlers: `feedbackPrepare(screen, pageData, {run, dialogs})` (picture, logs with the run and dialogs on screen, and this screen's data, held), `feedbackProfile()` (the Profile snapshot, read only when the person turns
 *  it on, held) and `sendFeedback(text, contact, {screenshot, logs, page, profile})` (sends the held copy of the parts left on; demo mode sends nothing; a window that cannot be captured still
 *  sends the note). What leaves is always the held, redacted copy: the window cannot hand in other data at send time. */
export function registerFeedbackHandlers({DEMO, app, ipcMain, storage, track, getWindow, getPlan, profileOf = store => aboutYou(store, 'portrait', {budget: PROFILE_CHARS}), tester = () => testerMode(), jobsOf = store => pipeline.jobs(store), sessionsOf = () => terminals.list(), upload = uploadBundle, attempts = attemptOf, post = appFeedback.send}) {
  let held = null;   // {shot, logs, page: {text, bytes, cut} | null, profile: {text, bytes, parts, cut} | null, screen}
  const reports = new Map();   // captureId -> the held copy of one report window (at most 4): Send feedback on top keeps its own `held`
  // Why (10 Nov 2026, owner): one persona notes several bugs before ranking them; evidence must stay at each note's moment.
  const captures = new Map();   // Invariant: only tester snapshots, at most 24; no credential is stored in a snapshot.
  const testerFiles = async keep => {
    const sessions = sessionsOf().slice(-3), focused = sessions.at(-1) || null;
    let jobs = [];
    try { jobs = (await jobsOf(storage))?.jobs || []; } catch { /* no job rows: the bundle says null */ }
    const job = focused?.url ? jobs.find(row => row.url === focused.url) || null : null;
    const state = supportState({app, storage, getPlan, screen: keep.screen}), seen = server.extensionSeen();
    const folder = logFile() ? path.dirname(logFile()) : path.join(app.getPath('userData'), 'logs');
    return {files: {'logs.txt': testerLogs({folder, runs: withWarningLines(pipeline.runs(storage)), state, at: keep.at}).text,
      'state.json': testerState({sessions, job}), 'env.json': testerEnv({version: app.getVersion(), platform: appFeedback.platformLine(), extensionVersion: seen?.version,
        aiEngine: state.aiEngine, store: state.store, mode: focused?.background?.mode, source: tester()?.source}), 'app.jpg': keep.shot?.dataUrl || ''},
    names: namesOf({sessions, jobs, email: emailOf(storage)})};
  };
  // The connections that were tried and did not connect (lib/connect-tries.js). Demo mode reads them from the environment, for screenshots.
  ipcMain.handle('connectTries', () => (DEMO ? JSON.parse(process.env.JOBADABRA_DEMO_TRIES || '{}') : connectTries()));
  // The dialog is about to open: take the picture first. -> {shot, logs, page, identity}
  ipcMain.handle('feedbackPrepare', async (_, screen = '', pageData = null, onScreen = null) => {
    const win = getWindow?.();
    let shot = null;
    try { if (win && !win.isDestroyed()) shot = shotDataUrl(await win.webContents.capturePage()); } catch { /* no picture: the note still goes */ }
    const folder = logFile() ? path.dirname(logFile()) : path.join(app.getPath('userData'), 'logs');
    const runs = withWarningLines(pipeline.runs(storage));
    const mine = onScreen?.report?.only === 'app';   // a connection's report: the app's own log, no search's summary and no engine log
    const logs = buildLogs({folder, runs: mine ? [] : runs, engine: !mine, run: onScreen?.run, dialogs: onScreen?.dialogs, state: supportState({app, storage, getPlan, screen: String(screen).slice(0, 60)})});
    let page = null;
    try { if (pageData && typeof pageData === 'object') page = pageText(pageData, {runs: mine ? [] : runs}); } catch { /* a page that cannot be written sends nothing */ }
    const keep = {shot, logs, page, profile: null, screen: String(screen).slice(0, 60), at: new Date()};
    if (onScreen?.report) {
      Object.assign(keep, {captureId: randomUUID(), attempt: attempts(onScreen.report)});
      reports.set(keep.captureId, keep);
      if (reports.size > 4) reports.delete(reports.keys().next().value);
      return {shot, logs, page, identity: identity({app, storage}), captureId: keep.captureId};
    }
    if (tester()) {
      Object.assign(keep, await testerFiles(keep));
      keep.captureId = randomUUID();
      captures.set(keep.captureId, keep);
      if (captures.size > 24) captures.delete(captures.keys().next().value);
    }
    held = keep;
    const who = identity({app, storage});
    keep.mailTold = !!who.email;   // the dialog then says that we see this address, cleared or not
    return {shot, logs, page, identity: who, tester: tester()?.source || null, ...(keep.captureId ? {captureId: keep.captureId} : {})};
  });
  // The person turned "Include a snapshot of my whole Profile" on: read it now (a Notion store takes a few seconds). -> {profile: {text, bytes, parts, cut} | null}
  ipcMain.handle('feedbackProfile', async () => {
    const mine = held;   // Why (Gitar on #3021): a Send or a new open during the read replaces `held`; this read lands on the dialog it was asked by
    if (!mine) return {profile: null};
    try { mine.profile = profileText(await profileOf(storage)); } catch { mine.profile = null; }
    return {profile: mine.profile};
  });
  // `place`: a report from its place (renderer/pages/report.js): it carries no contact, and the attempt id of the search or application it is about, so it joins that attempt's automatic reports.
  ipcMain.handle('sendFeedback', (_, text, contact, include = {}, place = null) => {
    if (DEMO) return {ok: true};
    if (tester()) return {ok: false, error: 'This is a tester app: file the bug with the tester fields.'};   // Why (code review, 7 Nov 2026): a failed prepare left the person dialog up; an AI report must never reach the real feedback box
    const keep = place ? reports.get(place.captureId) : held || {};
    if (!keep) return {ok: false, error: feedbackText('feedbackReopen')};
    const parts = {screenshot: !!(include.screenshot && keep.shot), logs: !!(include.logs && keep.logs), page: !!(include.page && keep.page), profile: !!(include.profile && keep.profile)};
    return post({text, contact, screen: keep.screen, screenshot: parts.screenshot ? keep.shot.dataUrl : '', logs: parts.logs ? keep.logs.text : '', page: parts.page ? keep.page.text : '',
      profile: parts.profile ? keep.profile.text : '', mailTold: place ? false : keep.mailTold, ...(place ? placeFields(place, keep.attempt) : {})}, {storage, version: app.getVersion()}).then(result => { if (result?.ok) { if (place) reports.delete(place.captureId); else held = null; track('feedback_sent', parts); } return result; });
  });  // Tester mode only (lib/tester-mode.js; no analytics event on purpose: AI reports stay out of real counts): files one bug bundle to the tester route. A person's app has no tester mode, so this refuses and nothing leaves; it never calls appFeedback.send (/api/feedback).
  // `input`: {title, journey, expected, seen, severity, steps}; the window picture and the log window are the held copy's moment (feedbackPrepare), so the evidence is of the bug, not of the press.
  ipcMain.handle('sendTesterBug', async (_, input = {}) => {
    const mode = tester();
    if (DEMO || !mode) return {ok: false, error: 'This app is not in tester mode.'};
    const keep = Object.hasOwn(input, 'captureId') ? captures.get(input.captureId) : held;
    if (!keep) return {ok: false, error: 'Open Send feedback first: the bundle is taken when it opens.'};
    const cleaned = testerReport(input, keep.at);
    if (cleaned.error) return {ok: false, error: cleaned.error};
    const result = await upload({source: mode.source, key: mode.key, report: cleaned.report, files: keep.files});
    if (result?.ok) { captures.delete(keep.captureId); if (held === keep) held = null; }   // a send consumes only its own capture; a failed send may retry
    if (result?.ok && mode.source === 'desktop-tester') {   // the twin launcher files the GitHub issue from this file (desktop/e2e/lib/tester-issue.mjs); the persona's issue is filed by the nightly run
      try { writeFinding(app.getPath('userData'), findingOf({input, at: keep.at, bundle: result, source: mode.source, names: keep.names})); } catch (error) { return {...result, filing: `The bundle is stored, but the GitHub issue was not queued: ${error.message}`}; }
    }
    return result;
  });
}
