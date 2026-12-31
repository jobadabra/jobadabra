// The app's reports at start-up (moved out of main.js's start, 8 Oct 2026): technical reports, crash reports (Sentry) and usage events (PostHog): only an installed
// build, only with Technical reports on, only where config/analytics.json names. Also the run-end events (a failed or warned run), the form issues and the daily
// health line. The reporter objects stay main.js's (they are read there): they are set through setters. Guards: the telemetry, sentry, analytics and health tests in desktop/test.
import {notificationLanguage} from './notification-language.js';
import * as analyticsConfig from './analytics-config.js';
import * as analyticsLib from './analytics.js';
import * as engineLog from './engine-log.js';
import * as installSource from './install-source.js';
import * as pipeline from './pipeline.js';
import * as recipesLib from './recipes.js';
import * as sentryLib from './sentry.js';
import * as telegramLib from './telegram.js';
import {createWatcher} from './real-errors.js';
import * as server from './server.js';
import * as telemetryLib from './telemetry.js';
import {onSearchDone, reportSearch} from './search-report.js';
import os from 'node:os';
import {installId as telemetryInstallId} from './app-feedback.js';
import {log as appLog} from './log.js';
import * as review from './review.js';
import * as terminals from './terminals.js';
import {startTracking} from './tab-expect.js';
import {applicationReport, startApplicationReport} from './application-report.js';
import {reliability, startReliabilityRecords} from './reliability-records.js';
import {applicationFields, startHeldCounts} from './application-counts.js';
import {formCounts} from './learning-counts.js';
import {recordsHeld} from './learning-day.js';
import {chainCounts} from './answer-chain.js';
import {reportPresses} from './press-line.js';
import {startKnockoutCounts} from './knockout-counts.js';
import {startMailPushCounts} from './mail-push.js';
import {startFactCounts} from './check-facts-counts.js';
import {applyFlowWatch} from './apply-flow-watch.js';
import {scheduledKind} from './scheduled-sessions.js';
import {startFlowHealth} from './flow-health.js';
import {startProblemReports} from './problem-report.js';
import {startSnapshots} from './settings-snapshot.js';
import {FEATURES} from './feature-rules.js';
import {startFeatureSteps, tellFeatureSteps} from './feature-steps.js';
import {searchDoneFacts} from './search-flow.js';
import {causedByPlant} from './planted.js';

import {noteUpdate} from './just-updated.js';
import {runFailure, runWarned, sleepBreaks} from './run-failure.js';
import {nameless, namelessError, namelessTail, notForSentry} from './nameless.js';
import {aroundWake} from './awake.js';
import {isDropout, stayingUnreachable} from './notion-dropout.js';
export {runFailure};   // moved to lib/run-failure.js (fb 4/7, 5 Nov 2026); callers and tests keep this path

export function registerTelemetryHandlers(ctx) {
  const {DEMO, app, crashReporter, healthOnce, storage, testerLogsOn, testerOn, track, trackSetup, setTelemetry, setTrail, setAnalytics} = ctx;
  let telemetry = null, analytics = null, staleWarned = '';   // main.js keeps telemetry, trail and analytics too (track() reads them): set through the setters
  let trail = null;
  const quiet = DEMO ? 'demo mode' : telemetryLib.reportingOff(process.env, {packaged: app.isPackaged});
  pipeline.setInstalledBuild(app.isPackaged, DEMO);   // EURES is a source of an installed build only (lib/eures-on.js)
  // The recipe/meanings exchange (lib/recipes.js) follows learningOff: the same as `quiet`, except a live-test twin learns and shares (telemetry.js).
  const learning = DEMO ? 'demo mode' : telemetryLib.learningOff(process.env, {packaged: app.isPackaged});
  recipesLib.setSiteOff(learning);
  appLog('telemetry', learning ? `form learning with the site is off: ${learning}` : 'form learning with the site is on');   // the live twin loop reads it (9 Oct 2026)
  const sentryOnly = telemetryLib.sentryOnly(process.env);   // the journey on CI: Sentry (environment e2e, id "e2e") yes; the store and PostHog never
  telemetry = quiet && !sentryOnly ? null : telemetryLib.create(storage, {version: app.getVersion(), silent: sentryOnly});
  setTelemetry(telemetry);
  // No channel from the installer (a Download button): ask the website once which click from this network it was (lib/install-source.js).
  if (!quiet) installSource.attribute(storage).then(channel => appLog('install', channel ? 'channel matched to a download click' : 'no channel for this install', {channel}))
    .catch(error => appLog('install', 'channel lookup failed', {error: error.message}));
  appLog('telemetry', quiet ? `reporting is off: ${quiet}${sentryOnly ? ' (Sentry only, environment e2e)' : ''}` : 'reporting follows the Technical reports switch');   // the end-to-end harness reads this line
  if (!storage.settings().setupDone) trackSetup({wizardStep: 'welcome'}, storage.settings());  // the funnel's first step: the app opened
  // Real fill errors (lib/real-errors.js): a Sentry event when crash reports are on, and one Telegram line per error kind per hour through the owner's own bot.
  let sentryCapture = () => false;
  server.setErrorWatcher(createWatcher({locale: () => notificationLanguage(storage), sentry: (kind, fields) => sentryCapture(kind, fields), notice: text => {
    const token = storage.secret('TELEGRAM_BOT_TOKEN'), chat = storage.settings().telegramChatId;
    if (quiet || !token || !chat) return;
    telegramLib.api(token, 'sendMessage', {chat_id: chat, text}).catch(error => appLog('telegram', 'error notice not sent', {error: error.message}));
  }}));
  if (telemetry) {
    // Crash reports (Sentry) and usage events (PostHog): only an installed build, only with Technical reports on, only when
    // config/analytics.json (or env) names where. Every problem the app records for itself goes to Sentry too; native crashes go through
    // Electron's own reporter. Nothing a person wrote or read is part of any of it (lib/sentry.js, lib/analytics.js).
    const keys = analyticsConfig.load(pipeline.REPO);
    const identity = {installId: sentryOnly ? 'e2e' : telemetryInstallId(storage), version: app.getVersion(), os: os.release()};
    const sentryClient = sentryLib.create({dsn: keys.sentryDsn, release: `jobadabra@${identity.version}`, installId: identity.installId, os: identity.os,
      ...(sentryOnly ? {environment: 'e2e', tags: sentryLib.e2eTags(), enabled: (kind, fields = {}) => !causedByPlant({kind, source: fields.source, stack: fields.stack, message: fields.message ?? fields.error ?? fields.warning ?? fields.action ?? ''})} : {enabled: telemetry.enabled})});
    if (sentryClient.active) {
      const record = telemetry.record.bind(telemetry);
      trail = analyticsLib.stepsOnly(sentryClient.note);
      sentryCapture = sentryClient.capture;
      setTrail(trail);
      // Testers only (beta on), and only for one who switched it on (Settings → Technical reports): the scrubbed tail of the run log
      // rides along with a failed or hung run's report to Sentry (never to our own telemetry store).
      const logLines = kind => (['run_failed', 'stuck'].includes(kind) && testerOn() && testerLogsOn()) ? engineLog.tailLines(200) : undefined;
      telemetry.record = (kind, fields) => { record(kind, fields); if (!notForSentry(kind, fields)) sentryClient.capture(kind, {...fields, logLines: logLines(kind)}); };
      if (sentryOnly || telemetry.enabled()) sentryLib.startNativeCrashes(crashReporter, {dsn: keys.sentryDsn, release: `jobadabra@${identity.version}`, installId: identity.installId});
      pipeline.setCrashReports({dsn: keys.sentryDsn, version: identity.version, installId: identity.installId, enabled: sentryOnly ? () => false : telemetry.enabled});   // the engine's own reports carry no environment tag: off in the journey
    }
    analytics = sentryOnly ? null : analyticsLib.create({key: keys.posthogKey, host: keys.posthogHost, installId: identity.installId, version: identity.version, os: identity.os, enabled: telemetry.enabled, listed: events => telemetry.noteSent(events)});
    setAnalytics(analytics);
    track('app_start', {});
    const updated = analyticsLib.updateStep(storage.settings().lastRunVersion, identity.version);   // the first start after an update says so, once
    noteUpdate(updated);
    if (updated) track('update_installed', updated);
    if (storage.settings().lastRunVersion !== identity.version) storage.saveSettings({lastRunVersion: identity.version});
    onSearchDone(info => { void reportSearch(storage, telemetry, info); });   // one report per finished Find jobs run (lib/search-report.js)
    server.setAppliedHook(info => track('applied', info));
    startKnockoutCounts(track);
    startMailPushCounts(track);
    startFactCounts(track);
    startReliabilityRecords({storage, version: identity.version});   // one record per job, kept here (lib/reliability-records.js)
    const counted = ({facts, url, mode}) => { const fields = applicationFields({facts, mode, chain: chainCounts(storage, url), form: formCounts(storage, url)}); if (fields) telemetry.record('application', fields); };
    startApplicationReport({track, record: reliability.outcome, counted, bySchedule: id => scheduledKind(storage, id) === 'apply', formOf: id => review.allStates().find(state => state.id === id)});   // one event per application (lib/application-report.js)
    startHeldCounts({storage, enabled: telemetry.enabled, record: (kind, fields) => telemetry.record(kind, fields), recordsHeld});   // what the profile holds, once a day
    // Sent only with Technical reports on (analytics.track says so); "See what's sent" lists it as it leaves, like every usage event.
    reportPresses(props => { analytics?.track('submit_press', props); });
    review.onState(applicationReport.form);
    app.on('before-quit', () => { applicationReport.flush(); void analytics?.flush(); });
    pipeline.onRunEnd(({args, code, seconds, tail, timedOut, endedByTime, stopped, result, errorKind, warned, slept, willAskAgain, silent}) => {
      if (willAskAgain) return;   // lib/store/engine.js asks once more: only the last try counts and is reported
      const failure = code === 0 ? null : runFailure({code, timedOut, stopped, tail, errorKind, slept});
      if (!failure?.aroundSleep && !(stopped && args[0] === 'src.sources.read_ahead'))   // ended because a new search began (lib/read-ahead.js): neither a good run nor a failed one; nor is one the computer's sleep cut off
        telemetry.countRun(code === 0 || code === pipeline.JOB_STOPPED);  // the health line's runsOk / runsFailed (release check evidence)
      tellSearchDone({storage, track}, args, {code, seconds, timedOut, endedByTime});
      const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : /^[a-z_]+$/.test(args[1] || '') ? args[1] : '';
      const operation = args[0] === 'src.stores' && mode === 'call' ? ` ${args[2]}.${args[3]}` : '';   // our own method names, never their arguments
      const job = `${args[0]}${mode ? ` ${mode}` : ''}${operation}`;
      tellWarning({telemetry, storage}, {job, seconds}, {code, endedByTime, timedOut, warned, result, slept});
      if (failure) telemetry.record('run_failed', {job, code, seconds, ...failure, error: namelessError(failure.error, errorKind), ...(silent && {error: `NoAnswer (${silent})`}), tail: namelessTail(tail.slice(-5))});
    });
    server.setFormIssueHandler(fields => {
      // Claude not answering a form's questions is the AI step failing, not one unfilled field: a warning with its reason.
      if (fields.type === 'ai') { telemetry.record('run_warning', {job: 'extension fill', warning: `The AI did not answer: ${fields.reason}`, site: fields.site, aroundSleep: aroundWake()}); return; }
      telemetry.record('form_issue', fields);
      // A stale extension is not a filled field: it is the cause of the fields that failed, so the app's own log
      // says it too (once per version pair — the extension reports every field of every form).
      if (fields.type === 'version' && staleWarned !== fields.version) {
        staleWarned = fields.version;
        appLog('extension', fields.reason, {reportedBy: fields.site});
      }
    });
    // Key flows (Connect Gmail…): each attempt's start and end, and the ones the last run left open (lib/flow-health.js).
    const direct = {storage, record: (kind, fields) => telemetry.record(kind, fields), flush: () => telemetry.flush(), enabled: telemetry.enabled};   // a failure is sent right away (or in the send already running), not at the 10-minute tick
    startFlowHealth({...direct, version: identity.version, track});
    startProblemReports(direct);
    startSnapshots({storage, track: analytics?.track, enabled: telemetry.enabled});   // what this install has switched on: daily and on change (lib/settings-snapshot.js)
    review.onState(applyFlowWatch.form);   // Apply's part of it: each form report (its session changes come through lib/session-handlers.js watchSessions)
    // A form tab the app opened must be taken by the extension: one "tab" event per tab, taken or the step that failed (lib/tab-expect.js).
    startTracking({record: fields => { telemetry.record('tab', fields); appLog('apply', `form tab: ${fields.outcome}`, {ms: fields.ms}); },
      isBound: id => review.tabOf(id) !== '', extensionSeen: server.extensionHeard,   // Why (#2536): classify extension silence from any browser's check-in, as with pooled tab knowledge.
      isLive: id => { const session = terminals.get(id); return !!session && !session.outcome && !session.endedAt; }});
    setTimeout(() => { healthOnce(); tellFeatureSteps(); telemetry.flush(); }, 60 * 1000);
    setInterval(() => { healthOnce(); tellFeatureSteps(); telemetry.flush(); }, 10 * 60 * 1000);
  }
  startMarks({DEMO, storage, track: analytics?.track, telemetry});
}

/** PostHog's `search_done` when the run that ended was a Find jobs search, and `first_search_done` once per install; nothing for any other run. `ended`: how it ended (lib/search-flow.js searchDoneFacts). */
function tellSearchDone({storage, track}, args, ended) {
  if (args[0] !== 'src' || !['daily', 'check'].includes(args[1])) return;
  const searched = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : '';
  if (!['run', 'scheduled'].includes(searched)) return;
  const facts = searchDoneFacts(ended, searched);
  track('search_done', facts);
  if (facts.ok && !storage.settings().firstSearchTracked) { storage.saveSettings({firstSearchTracked: true}); track('first_search_done', {seconds: facts.seconds}); }
}

/** One `run_warning` with a run's first warning and how many it had (lib/run-failure.js runWarned), none when it had no warning; names in it are masked (lib/nameless.js). `about`: {job, seconds}; `ended`: how the run ended.
 *  A run that finished, or that its time limit ended, but said something went wrong (the AI not answering, Notion refusing a write) is not a crash and used to be invisible.
 *  Lines that only say Notion gave no answer are left out until it stays unreachable (lib/notion-dropout.js); with nothing else to tell, the report is marked `dropout` (never sent to Sentry). */
export function tellWarning({telemetry, storage}, about, ended) {
  const said = runWarned(ended);
  if (!said.length) return;
  const rest = said.filter(line => !isDropout(line)), dropped = rest.length < said.length;
  const lasting = dropped && !ended.slept && stayingUnreachable(storage);   // a run the sleep cut is no evidence either way
  const warnings = dropped && !lasting && rest.length ? rest : said;   // what this report tells
  telemetry.record('run_warning', {...about, warning: nameless(warnings[0]), count: warnings.length, ...(dropped && !lasting && !rest.length ? {dropout: true} : {}),
    // Why (29 Dec 2026, Sentry APP-77): a lid closed mid-run; the engine's plain words name no error class, so sleepBreaks alone missed it.
    ...(ended.slept && warnings.every(line => isDropout(line) || sleepBreaks([line])) ? {aroundSleep: true} : {})});
}

/** Starts the marks of which features are never used, and why; kept without reports too, for the hints (lib/feature-hints.js). Nothing is told unless Technical reports are on; none in the demo. */
function startMarks({DEMO, storage, track, telemetry}) {
  if (!DEMO) startFeatureSteps({features: FEATURES, storage, track, enabled: () => !!telemetry?.enabled()});
}
