// What this install has switched on, sent once a day and when a switch changes: PostHog's settings_snapshot and setting_changed (lib/analytics.js), for Admin → Growth → Feature adoption.
// Why (15 Dec 2026, owner: "how many users/installations have the Always on enabled... Linkedin Easy Apply / Read Messages... email notifications... telegram... fully automation apply
// mode, how many standard apply mode... I want to have as many analytics as possible"): the app told what people pressed, never what they had on.
// Invariants:
//   - only a flag, a fixed word or a small whole number per field leaves (each `read` returns one), never an address, a name, a key, a URL or anything the person wrote;
//   - nothing is sent, and nothing is marked sent, while Technical reports are off: the first look after they are turned on sends the day's snapshot;
//   - every top-level setting the app reads is either a field's source (READS) or named in SKIP with why: test/unit/main/settings-snapshot.test.js fails on a new one;
//   - it never changes or breaks a setting: every read is caught (a field that throws is left out), and the only file written is its own.
// Guard: test/unit/main/settings-snapshot.test.js.
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {NAMES as AI_NAMES} from './ai/index.js';
import {cadence} from './cadence.js';
import {trutoState} from './gmail-truto.js';
import {googleSecrets} from './google-keys.js';
import {read as keychainRead} from './keychain.js';
import {channelsOf} from './notify-channel.js';
import {applyOf, linkedinSignedIn} from '../renderer/apply-settings-model.js';

const FILE = 'settings-snapshot.json', DAY_MS = 24 * 3600_000, SECRETS_MS = 3600_000;
const word = (value, allowed, other = 'other') => (allowed.includes(value) ? value : other);
const count = value => (Number.isFinite(Number(value)) ? Math.max(0, Math.min(999, Math.round(Number(value)))) : 0);

/** The fields by area: name -> {area, read({settings, storage, secrets, now})}. Areas are the Admin page's groups. `from`: the top-level settings this field reads (the guard's list). */
export const FIELDS = {
  // Always on
  always_on: {area: 'always', from: ['cloud', 'hostedSearch'], read: ({settings}) => (settings.cloud?.repo ? 'github' : settings.hostedSearch?.on ? 'servers' : 'off')},
  always_on_gmail: {area: 'always', from: ['alwaysOnGmail'], read: ({settings}) => settings.alwaysOnGmail?.on !== false},
  form_link_telegram: {area: 'inbox', from: ['phoneTelegram'], read: ({settings}) => !!settings.phoneTelegram?.agreed},
  cloud_consent: {area: 'always', from: ['cloudConsent'], read: ({settings}) => !!settings.cloudConsent?.at},
  // Search
  search_every_h: {area: 'search', from: ['schedule'], read: ({settings}) => count(cadence(settings).search)},
  auto_search: {area: 'search', from: ['autoSearch'], read: ({settings}) => settings.autoSearch !== false},
  scout: {area: 'search', from: ['schedule'], read: ({settings}) => word(cadence(settings).scout, ['daily', 'weekly', 'off'])},
  linkedin_jobs: {area: 'search', from: ['linkedinJobs'], read: ({settings}) => settings.linkedinJobs?.on === true},
  linkedin_signed_in: {area: 'search', from: ['linkedinJobs'], read: ({settings}) => linkedinSignedIn(settings)},
  own_boards: {area: 'search', read: ({storage}) => count(Object.keys(JSON.parse(storage.readText('data/added_boards.json') || '{}')).length)},
  share_employers: {area: 'search', from: ['shareEmployers'], read: ({settings}) => settings.shareEmployers !== false},
  min_fit: {area: 'search', from: ['minFit'], read: ({settings}) => count(settings.minFit)},
  daily_target: {area: 'search', from: ['dailyTarget'], read: ({settings}) => count(settings.dailyTarget)},
  // Applying
  apply_mode: {area: 'apply', from: ['apply'], read: ({settings}) => ({check: 'standard', fill: 'background', auto: 'full'})[applyOf(settings).mode] || 'standard'},
  apply_chosen: {area: 'apply', from: ['apply'], read: ({settings}) => !!settings.apply?.chosenAt},
  full_auto_confirmed: {area: 'apply', from: ['apply'], read: ({settings}) => !!applyOf(settings).autoConfirmedAt},
  answers: {area: 'apply', from: ['apply'], read: ({settings}) => applyOf(settings).answers},
  allow_ineligible: {area: 'apply', from: ['apply'], read: ({settings}) => applyOf(settings).allowIneligible},
  easy_apply: {area: 'apply', from: ['easyApply'], read: ({settings}) => settings.easyApply?.on === true},
  ready_per_day: {area: 'apply', from: ['schedule', 'readyToldAt'], read: ({settings}) => (settings.readyToldAt ? count(cadence(settings).ready) : 0)},
  apply_for_me_per_day: {area: 'apply', from: ['schedule'], read: ({settings}) => count(cadence(settings).apply)},
  check_eligibility: {area: 'apply', from: ['checkEligibility'], read: ({settings}) => settings.checkEligibility !== false},
  click_dropdowns: {area: 'apply', from: ['clickDropdowns'], read: ({settings}) => settings.clickDropdowns !== false},
  account_automation: {area: 'apply', from: ['accountAutomation'], read: ({settings}) => word(settings.accountAutomation, ['assist', 'full'], 'default')},
  sessions_in_app: {area: 'apply', from: ['sessionsInApp'], read: ({settings}) => settings.sessionsInApp !== false},
  claude_takeover: {area: 'apply', from: ['claudeAuto', 'claudeConsent'], read: ({settings}) => !!settings.claudeAuto},
  site_accounts: {area: 'apply', from: ['siteAccounts'], read: ({settings}) => count(Object.keys(settings.siteAccounts || {}).length)},
  eligibility_lines_off: {area: 'apply', from: ['eligibilityOff'], read: ({settings}) => count((settings.eligibilityOff || []).length)},
  accept_consents: {area: 'apply', from: ['acceptConsents'], read: ({settings}) => settings.acceptConsents !== false},
  forms_filled: {area: 'apply', from: ['formsFilled'], read: ({settings}) => count(settings.formsFilled)},
  pool_share: {area: 'apply', from: ['poolShareOptOut'], read: ({settings}) => !settings.poolShareOptOut},
  auto_prep: {area: 'apply', from: ['autoPrep'], read: ({settings}) => settings.autoPrep !== false},
  // Inbox & notifications
  notify_email: {area: 'inbox', from: ['notifyBy', 'notifyEmail'], read: ({storage}) => channelsOf(storage).includes('email')},
  notify_app: {area: 'inbox', from: ['notifyBy'], read: ({storage}) => channelsOf(storage).includes('app')},
  notify_telegram: {area: 'inbox', from: ['notifyBy'], read: ({storage}) => channelsOf(storage).includes('telegram')},
  notify_cadence: {area: 'inbox', from: ['notifyCadence'], read: ({settings}) => (/^[a-z]{2,12}$/.test(settings.notifyCadence || 'daily') ? settings.notifyCadence || 'daily' : 'other')},
  telegram: {area: 'inbox', from: ['telegramChatId'], read: ({settings}) => !!settings.telegramChatId},
  telegram_cloud: {area: 'inbox', from: ['telegramCloud'], read: ({settings}) => !!settings.telegramCloud},
  gmail: {area: 'inbox', read: ({secrets}) => secrets.gmail},
  gmail_checks_per_day: {area: 'inbox', from: ['schedule'], read: ({settings}) => count(cadence(settings).mail)},
  calendar: {area: 'inbox', read: ({secrets}) => secrets.calendar},
  linkedin_messages: {area: 'inbox', from: ['linkedinMessages', 'linkedinJobs'], read: ({settings}) => linkedinSignedIn(settings) && settings.linkedinMessages?.on !== false},
  interview_reminders: {area: 'inbox', from: ['interviewReminders'], read: ({settings}) => settings.interviewReminders !== false},
  focus_reminders: {area: 'inbox', from: ['focusReminders'], read: ({settings}) => settings.focusReminders !== false},
  insights: {area: 'inbox', from: ['schedule'], read: ({settings}) => cadence(settings).insights !== 'off'},
  mail_rows_on: {area: 'inbox', from: ['mailRows'], read: ({settings}) => count((settings.mailRows || []).filter(row => row?.choice === 'on').length)},
  email_consent: {area: 'inbox', from: ['emailConsent'], read: ({settings}) => settings.emailConsent?.given === true},
  // AI
  ai: {area: 'ai', from: ['aiFree', 'aiTrial', 'aiEngine'], read: ({settings}) => (settings.aiFree || settings.aiTrial ? 'built-in' : settings.aiEngine ? word(settings.aiEngine, AI_NAMES) : 'none')},
  ai_fallback: {area: 'ai', from: ['aiFallback'], read: ({settings}) => !!settings.aiFallback},
  openrouter_model: {area: 'ai', from: ['openrouterModel'], read: ({settings}) => !!settings.openrouterModel?.id},
  ai_paused: {area: 'ai', from: ['aiPaused'], read: ({settings}) => !!settings.aiPaused},
  desktop_ai: {area: 'ai', from: ['desktopAi'], read: ({settings}) => !!settings.desktopAi?.connectedAt},
  // The app
  store: {area: 'app', from: ['store'], read: ({settings}) => word(settings.store || 'notion', ['notion', 'sqlite', 'server'])},
  language: {area: 'app', from: ['displayLanguage'], read: ({settings}) => (/^[a-z]{2}(?:-[A-Z]{2})?$|^system$/.test(settings.displayLanguage || '') ? settings.displayLanguage : 'default')},
  theme: {area: 'app', from: ['theme'], read: ({settings}) => word(settings.theme || 'dark', ['dark', 'light', 'system'])},
  beta: {area: 'app', from: ['betaChannel'], read: ({settings}) => settings.betaChannel === true},
  tester_logs: {area: 'app', from: ['testerLogs'], read: ({settings}) => settings.testerLogs === true},
  pro: {area: 'app', from: ['plan', 'license'], read: ({settings}) => settings.plan?.status?.plan === 'pro' || !!settings.license?.key},
  open_at_login: {area: 'app', from: ['openAtLogin'], read: ({settings}) => settings.openAtLogin === true},
  text_size: {area: 'app', from: ['zoom'], read: ({settings}) => (typeof settings.zoom === 'number' ? count(settings.zoom * 100) : 0)},
  linkedin_identity: {area: 'app', from: ['linkedin'], read: ({settings}) => !!settings.linkedin},
  pro_waitlist: {area: 'app', from: ['proWaitlist'], read: ({settings}) => !!settings.proWaitlist},
  setup_done: {area: 'app', from: ['setupDone'], read: ({settings}) => !!settings.setupDone},
  days_installed: {area: 'app', from: ['firstRunAt'], read: ({settings, now}) => (settings.firstRunAt ? count((now - Date.parse(settings.firstRunAt)) / DAY_MS) : 0)},
  os_family: {area: 'app', read: () => word(os.platform(), ['darwin', 'win32', 'linux'])},
};
/** Every top-level setting a field reads. */
export const READS = [...new Set(Object.values(FIELDS).flatMap(field => field.from || []))];

/** The settings the app reads that are no switch, by why they are left out. Every other top-level setting must be a field's source (READS): the guard fails on a new one. */
export const SKIP = {
  // Not settings: the scan reads `settings.json` in a comment or a string.
  fileNames: ['js', 'json', 'mjs'],
  // The yes to a copy on our servers: the account's own record on the site says it; kept here only so the app knows without asking.
  storeConsent: ['storeConsent', 'storeId', 'storeStopped', 'storeCopiedAt', 'storeAsked', 'storePhonesMoved', 'sendKeys'],
  // The demo, tests and dev builds only.
  demoAndTests: ['anthropicKeyTest', 'claudeReadyTest', 'demoBrowser', 'demoDetailsReview', 'demoExtensionUpdate', 'demoFacts', 'demoLearnedSources', 'demoLetterSetup', 'demoLinkOff', 'demoLinkSilent', 'demoPaused',
    'demoListMeanings', 'demoNotLearned', 'demoOlder', 'demoSetAside', 'demoTriageMatch', 'demoTriageReads', 'demoWhich', 'test', 'testChannel', 'testMode'],
  // The scores a search cut off by a stopped AI is still owed (lib/ai-owed.js): the app's own bookkeeping, not a choice; ai_paused already says the AI stopped.
  scoresOwed: ['aiOwed'],
  // Technical reports itself: a snapshot is only ever sent while it is on.
  reports: ['firstSearchTracked', 'telemetry', 'telemetryHealthAt', 'telemetryId', 'telemetryLooks', 'telemetryRuns'],
  // A mark of when something ran, was asked, told or offered: no choice of the person's.
  marks: ['accountCheck', 'accountLeft', 'accountMoved', 'afterImport', 'aiEngineOffered', 'ownNumber', 'alwaysOnAsk', 'alwaysOnAsked', 'answerClarityRubric', 'asks', 'autoCheck', 'autoPrepTried', 'boardNewsAt', 'cvAddedAt', 'detailsKindsAt', 'detailsNotesAt', 'detailsTidy', 'deviceProof',
    'eligibilityFold', 'eligibilityOlder', 'emailConsentAsked', 'employersSyncedTo', 'factAsksDay', 'factsMoveFailed', 'factsMovedFor', 'factsWaiting', 'fewJobsNudgedFor', 'fewJobsTelegramAt', 'gapsMovedAt',
    'gapsTidy', 'gmailOffer', 'importedAt', 'insightRetry', 'installSourceAsked', 'installedTwiceAsked', 'intelCoverageAt', 'intelSnapshotDay', 'jobsAskFor', 'lastBackupAt', 'lastBackupFile', 'restoresSeen', 'lastInsightAt',
    'lastMailAt', 'lastMailOkAt', 'mailAfterSend', 'sentJobs', 'owedSends', 'lastRunVersion', 'lastScoutAt', 'lastSearchAt', 'linkedinScheduledAt', 'upkeepAt', 'lastSearchOk', 'lastSearchStartedAt', 'searchRetries', 'lastStartedVersion', 'leaveAsked', 'mailAutomationOnAt',
    'mailSkippedAt', 'mailWasConnected', 'serverMove', 'mailPressesWritten', 'mailRowsAppOff', 'notificationsHintAt', 'mailRowsPressed', 'mailRowsSettled', 'missingFactsOffered', 'nextStep', 'notifyEmailAt', 'notifyOffer', 'onboarding', 'ownKeyHintSeen', 'planWarned',
    'profileMovedAt', 'ready', 'refusedCheckWaiting', 'refusedIncognitoWaiting', 'refusedOffer', 'reminded', 'reportedFailures', 'reportsSent', 'runsSyncedTo', 'scoutDefaultPinned',
    'searchChangedAt', 'setupFurthest', 'setupLeft', 'shareEmployersChosen', 'siteTokenWait', 'storeTextsWin', 'surveyTidy', 'surveyTries', 'tailorOffer', 'unsureMessageAt', 'updateCheckFailedAt', 'updateFoundSent', 'updateTold', 'updateTried',
    'waitingMessageAt', 'windowBackAt', 'windowSeenAt', 'wizardStep', 'workRightsMovedAt', 'workspaceReady'],
  // The person's own data or a credential's place: never sent, not even as a flag.
  personal: ['answeredBefore', 'answeredKey', 'answeredQuestions', 'backupFolder', 'contact', 'contactAsks', 'cvName', 'dailyMessage', 'declarationUses', 'dismissedQuestions', 'factHistory', 'factWording', 'hiddenQuestions', 'installSource', 'keptTypos', 'linkedinImport',
    'listMeanings', 'mailNote', 'notionIds', 'notionKeptFolder', 'notionPage', 'openQuestions', 'originFilled', 'profileId', 'questionWords', 'questionnaire', 'reachedViaFilled', 'salarySeed', 'siteTokens', 'telegramBot'],
  // Working state the app keeps for itself (queues, caches, a run's progress, an engine's last check): told by its own events, not a switch.
  workingState: ['sendWords', 'phoneStarts', 'phoneCalledOff', 'aiKeyRejected', 'aiPrevious', 'answerClarity', 'antigravity', 'claudeCode', 'cloudAuto', 'cloudOne', 'cloudOneLooked', 'cloudOnly', 'cloudRunRefused', 'cloudRuns', 'codex', 'cvChange', 'cvImport', 'cvInNotion', 'cvTemplateTold',
    'cvQueueRead', 'desktopAiChanges', 'draftSections', 'escalation', 'feedbackRepliesClosed', 'importedNotion', 'lastFocusReminder', 'learningCounts', 'learningCountsDay', 'letterInNotion', 'mailPush', 'missingFacts', 'notifyJoin', 'notionMoveIn',
    'profileConflicts', 'profileStuck', 'profileUnsure', 'checkFacts', 'contactLinkRule', 'heldCopy', 'heldSentDay', 'questionFormats', 'questionVerdicts', 'readySizeRefusals', 'refusedNeedsAllow', 'refusedNeedsIncognito', 'refusedOpenSwitch', 'refusedShowCheck', 'reportForm',
    'applyAll', 'scheduledApply', 'scheduledReport', 'searchReport', 'setAside', 'telegramOffset', 'trialServer', 'updateRecovery', 'viewCache', 'zoneSuggestions'],
};

/** The Keychain parts (Gmail through Truto, the Google sign-in's Calendar), read at most once an hour: each read starts a process. */
function keychainFacts(exec = execFileSync) {
  const item = service => keychainRead(service, {exec}) || '';
  const google = googleSecrets(item), scopes = String(google.GOOGLE_SCOPES || '');
  return {gmail: !!trutoState(item).connected, calendar: !!google.GOOGLE_REFRESH_TOKEN && (!scopes || /calendar/.test(scopes))};
}

/** This install's snapshot now: {field: value}; a field whose read throws is left out. */
export function snapshotOf({storage, secrets = {gmail: false, calendar: false}, now = Date.now()}) {
  let settings = {};
  try { settings = storage.settings() || {}; } catch { /* nothing to read: every field falls to its default */ }
  const out = {};
  for (const [name, field] of Object.entries(FIELDS)) {
    try { const value = field.read({settings, storage, secrets, now}); if (['boolean', 'number', 'string'].includes(typeof value)) out[name] = value; } catch { /* left out */ }
  }
  return out;
}

/** The fields whose value changed: [[name, before, after]]. A field new to `before` (an older app's snapshot) is no change. */
export const changesOf = (before = {}, after = {}) => Object.keys(after).filter(name => name in before && before[name] !== after[name]).map(name => [name, before[name], after[name]]);

/** Look now: a setting_changed per changed field, and a settings_snapshot when anything changed or the last one is a day old. `track(name, props)` answers false when nothing was sent
 *  (reports off, no key): then nothing is marked, so the next look tries again. -> 'sent' | 'same' | 'off'. Never throws. */
export function look({storage, track, enabled = () => true, now = Date.now(), facts = keychainFacts, cache = {}}) {
  try {
    if (!track || !enabled()) return 'off';
    if (!Number.isFinite(cache.at) || now - cache.at > SECRETS_MS) { try { cache.secrets = facts(); } catch { cache.secrets = {gmail: false, calendar: false}; } cache.at = now; }
    const current = snapshotOf({storage, secrets: cache.secrets, now});
    let last = {};
    try { last = JSON.parse(storage.readText(FILE) || '{}'); } catch { /* first look */ }
    const changed = changesOf(last.values, current);
    if (!changed.length && Number.isFinite(last.at) && now - last.at < DAY_MS) return 'same';
    for (const [setting, from, to] of changed) track('setting_changed', {setting, from, to});
    if (track('settings_snapshot', current) === false) return 'off';
    storage.writeText(FILE, JSON.stringify({at: now, values: current}));
    return 'sent';
  } catch { return 'off'; }
}

/** Looks at start-up (after a minute) and every 10 minutes: a change is told within 10 minutes. -> stop(). */
export function startSnapshots({storage, track, enabled}, every = 10 * 60_000) {
  const cache = {}, tick = () => look({storage, track, enabled, cache});
  const first = setTimeout(tick, 60_000), timer = setInterval(tick, every);
  first.unref?.(); timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}
