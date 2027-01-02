// What of this folder belongs to the person and goes to their account on our servers, and what never does: every file and every setting, sorted once (Coordinator, 1 Jan 2027: a new Mac is whole after
// signing in, and the server can prepare; owner, 1 Jan 2027: "Let's keep the data in one place", private answers and recorded calls too). One of three:
//   GOES      the person's own work and choices. The texts, jobs, applications and runs go as records (src/stores/move.py); these are the files and settings beside them.
//   SECRET    a key or a sign-in: the keychain, or sealed for this computer; asked for again on another one.
//   COMPUTER  a cache, a log, a queue, a mark of when something ran, a yes given on this computer: made again, or asked again.
// Invariant: a name nobody sorted never goes, and is told (`unsorted`): test/unit/main/data-sorted.test.js fails on a new file or setting until it is sorted here.
import fs from 'node:fs';
import path from 'node:path';
import {BROWSERS, LEFT_OUT} from './reset.js';

export const GOES = 'goes', SECRET = 'secret', COMPUTER = 'computer', RECORD = 'record';   // RECORD: goes, but as rows and texts, not as this file

const any = (...names) => new RegExp(`^(?:${names.join('|')})(?:/|$)`);
const json = (...names) => any(...names.map(name => `${name}\\.json`));
// When what goes is deleted on one computer, what the others do with their copy (owner, 1 Jan 2027). Only four things are deleted for good there, even if changed there: a recorded call, its transcript,
// its notes and a private answer (a private answer is a row of the store, not a file). Every other file is set aside. Each GOES line below names its group; a test fails on one that names none.
export const FOR_GOOD = 'for good', SET_ASIDE = 'set aside';

/** [what it matches, its sort, why, and for what goes its group]; the first that matches counts. Paths are relative to the data folder, with "/". */
export const FILES = [
  [/(\.before-account$|^account-removed(\/|$)|^account-forgotten\.json$|^account-removals\.json$)/, COMPUTER, 'what carrying kept aside here, and what was deleted here'],
  [/(^|\/)(\.DS_Store|[^/]*\.(lock|private-tmp|log|sock|mark)|[^/]*-(wal|shm|journal)|[^/]*\.bak[^/]*|[^/]*\.previous|install_id)$/, COMPUTER, 'locks, logs, half-written files and older copies'],   // words-ok: file names on this computer
  [any('secrets\\.json', 'secrets\\.[a-z]+-keychain-move\\.json', 'keychain-move-tries\\.json', 'isolated-secrets\\.json', 'keys\\.json', 'accounts\\.json', 'notion\\.json', 'kept-forms', 'phone-link\\.sealed', 'own-install\\.json', 'pending-license\\.txt',
    'data/site_tokens\\.json', 'twin-secrets\\.env', 'twin-mcp\\.json', 'token\\.dpapi', ...BROWSERS), SECRET, 'keys, sealed sign-ins and the browsers that hold them'],

  [any('profile\\.md', 'answers\\.md', 'knowledge\\.md', 'data/tracker\\.sqlite', 'data/texts', 'data/files'), RECORD, 'the store on this computer: moved as records, with the private answers left out'],
  [/^(cv\/tailored|cover-letter\/jobs)\/.*\.(png|html)$/, COMPUTER, 'pictures of a PDF\'s pages and its web version: a third of a used folder (1 Jan 2027), and the PDF goes'],
  [any('cv\\.pdf', 'cv/cv\\.json', 'cv/import\\.json', 'cv/cv\\.docx', 'cv/docx\\.json', 'cv/style\\.css', 'cv/assets', 'cv/base\\.pdf', 'cv/added\\.json', 'cv/sources', 'cv/tailored'), GOES, 'the CV: the file, its data, pictures and design, other versions, and the one made for each job', SET_ASIDE],
  [any('cover-letter'), GOES, 'the cover letter, its style, and the one made for each job', SET_ASIDE],
  [any('portrait\\.md'), GOES, 'the portrait', SET_ASIDE],
  [json('config/search', 'config/preferences', 'config/sources', 'config/scout_seeds'), GOES, 'what to search for and where', SET_ASIDE],
  [json('person-changes'), GOES, 'when the person themselves changed a job: their later choice wins', SET_ASIDE],
  [json('data/linkedin-messages'), GOES, 'which LinkedIn messages were already read into the applications: read twice, they would be added twice', SET_ASIDE],

  [any('interviews', 'recordings'), GOES, 'recorded conversations and their words', FOR_GOOD],
  [any('answer-chains', 'apply-runs', 'answer-schema\\.json', 'asks\\.jsonl', 'sessions\\.json', 'review-states\\.json'), GOES, 'what a form run asked and was told: answers as they were typed', SET_ASIDE],
  [any('data/pasted-page\\.txt', 'data/shared-log\\.json', 'data/reports'), COMPUTER, 'what was last pasted or reported'],
  [json('waiting-answers', 'learned-words', 'option-picks', 'menu-choices', 'misses'), GOES, 'answers in the person\'s own words', SET_ASIDE],
  [any('before-your-details', 'backup', 'data/account', 'data/moving-home', 'data/moving-ahead'), COMPUTER, 'older copies of the texts, and the account\'s cache'],

  [json('config/work-rights', 'config/profile-copy', 'profile/preferences-parse', 'cv/contact-proposals', 'cv/fact-proposals', 'cv/check'), COMPUTER, 'worked out from the Profile, the answers or the CV'],
  [any('cv/match', 'cv/pdf-probe\\.html', 'cv\\.previous\\.pdf', 'draft\\.json', 'draft\\.[a-z-]+\\.json', 'profile', 'cv/[^/]+\\.html'), COMPUTER, 'a check or a draft, made again'],
  [any('data/jobs\\.sqlite', 'data/jobs-db\\.zip', 'data/cache', 'data/discovery-cache', 'view-cache', 'logs', 'bin', 'office', 'office-profile', 'fonts', 'form-windows', 'twin-no-files', 'background-browser-runtime', 'tester-findings', 'test-backups', 'cloud-test'),
    COMPUTER, 'the jobs as they were found (the matches are records) and what is downloaded or built again'],
  [json('aliases-cache', 'recipes-cache', 'contact-label-keys', 'cookie-buttons', 'popup-picks', 'upload-picks', 'page-kinds', 'salary-market-places', 'discovery', 'fill-repairs', 'ladder-[a-z]+', 'escalation', 'feature-hints', 'feature-steps'),
    COMPUTER, 'what was learned about forms and pages, asked again or sent by our site'],
  [json('runs', 'queue', 'ready', 'ready-top', 'notices', 'opened-rows', 'problems-told', 'reliability', 'flow-open', 'apply-batch-open', 'telemetry-queue', 'settings-snapshot', 'backups-made', 'reset-pending', 'manifest', 'store-push', 'notion-dropout',
    'hosted-gmail-in', 'linkedin-messages-in', 'ai-calls', 'analytics'), COMPUTER, 'queues, and what this computer ran, told or showed'],
  [any('running'), COMPUTER, 'which engine processes are alive on this computer'],
  [any('install-source\\.txt'), COMPUTER, 'where this copy of the app came from'],
  [json('data/[a-z_-]+_refused', 'data/(added|found)_boards', 'data/board_[a-z]+', 'data/board-asks', 'data/benchmarks', 'data/contribution_sent', 'data/coverage', 'data/discovery-config', 'data/employer_index', 'data/employers_left', 'data/eures_regions', 'data/facts',
    'data/field_stamp', 'data/focus-last-sent', 'data/geo', 'data/hints', 'data/host_pace', 'data/ladder-[a-z-]+', 'data/late_reads', 'data/learning-queue', 'data/linkedin_guest', 'data/mail-state', 'data/notion-at-the-move\\.json', 'data/meanings', 'data/meanings_outbox', 'data/move-[a-z-]+',
    'data/notion-outage', 'data/nuts_names', 'data/place_[a-z]+', 'data/places', 'data/places_later', 'data/pool_served', 'data/press_[a-z]+', 'data/read_[a-z]+', 'data/refused_hosts', 'data/repairs-sent', 'data/role_ideas', 'data/step_pace', 'data/title_triage',
    'data/visits', 'data/web_raw'), COMPUTER, 'the search\'s own caches, paces and counts; the jobs they led to are records'],
  [any('data/late_reads', 'data/press_left', 'data/press_plan'), COMPUTER, 'where the last search stopped'],
];

/** settings.json, by its top-level keys. A yes to send data somewhere is asked again on another computer, never carried. */
export const SETTINGS = {
  [GOES]: ['accountAutomation', 'apply', 'autoPrep', 'autoSearch', 'acceptConsents', 'checkEligibility', 'clickDropdowns', 'cvName', 'dailyTarget', 'displayLanguage', 'easyApply', 'eligibilityOff', 'focusReminders', 'insightRetry', 'interviewReminders',
    'keptTypos', 'mailRows', 'minFit', 'notifyBy', 'notifyCadence', 'notifyEmail', 'poolShareOptOut', 'questionnaire', 'salarySeed', 'schedule', 'sentJobs', 'shareEmployers', 'theme', 'zoom',
    // Quote an answer or name a question.
    'answeredBefore', 'answeredLines', 'answeredQuestions', 'asks', 'checkFacts', 'contact', 'contactAsks', 'declarationUses', 'dismissedQuestions', 'factHistory', 'factWording', 'factsWaiting', 'heldCopy', 'hiddenQuestions', 'missingFacts', 'openQuestions', 'profileConflicts',
    'profileStuck', 'profileUnsure', 'questionFormats', 'questionVerdicts', 'questionWords', 'questionWordsRun', 'pendingMatches', 'locationsConflicts', 'setAside'],
  [SECRET]: ['license', 'siteTokens', 'recipesToken', 'telegramBot', 'telegramChatId', 'answeredKey', 'deviceProof', 'siteAccounts'],
  [COMPUTER]: [
    // Yes given on this computer, and what it is connected to.
    'alwaysOnGmail', 'applyAll', 'backupFolder', 'betaChannel', 'claudeAuto', 'claudeConsent', 'cloud', 'cloudConsent', 'desktopAi', 'emailConsent', 'hostedSearch', 'linkedin', 'linkedinImport', 'linkedinJobs', 'linkedinMessages', 'openAtLogin', 'phoneTelegram',
    'sendKeys', 'sessionsInApp', 'store', 'serverMove', 'storeAsked', 'storeConsent', 'storeCopiedAt', 'storeId', 'storePhonesMoved', 'storeStopped', 'storeTextsWin', 'telegramCloud', 'telemetry', 'testerLogs', 'accountLeft', 'accountMoved', 'ownNumber',
    'notionIds', 'notionKeptFolder', 'notionMoveIn', 'notionPage', 'importedNotion', 'cvInNotion', 'letterInNotion', 'profileId',
    // Which AI, and how it does.
    'aiEngine', 'aiEngineOffered', 'aiFallback', 'aiFree', 'aiKeyRejected', 'aiOwed', 'aiPaused', 'aiPrevious', 'aiTrial', 'antigravity', 'claudeCode', 'codex', 'desktopAiChanges', 'openrouterModel', 'ownKeyHintSeen', 'trialServer',
    // Worked out again.
    'answerClarity', 'answerClarityRubric', 'contactLinkRule', 'cvChange', 'cvImport', 'cvQueueRead', 'cvTemplateTold', 'draftSections', 'escalation', 'jobsAskFor', 'learningCounts', 'learningCountsDay', 'listMeanings', 'viewCache', 'zoneSuggestions',
    // Kept by older versions, read by none now or once only.
    'claudeCodeNotice', 'draftChars', 'eventsTidied', 'formKnowledgeStats', 'formKnowledgeStudied', 'formKnowledgeVersion', 'interviewLinksFilled', 'locationsMovedAt', 'notionIdsBeforeMigration', 'poolShareDefaultPinned', 'shareFillReports',
    'skipCanary', 'surveyMovedFor', 'testBuilds', 'versionSince',
    // When something ran, was told, asked or offered; queues and counts.
    'accountCheck', 'afterImport', 'alwaysOnAsk', 'alwaysOnAsked', 'autoCheck', 'autoPrepTried', 'boardNewsAt', 'chromeSends', 'cloudAuto', 'cloudOne', 'cloudOneLooked', 'cloudOnly', 'cloudRunRefused', 'cloudRuns', 'cvAddedAt', 'dailyMessage', 'detailsKindsAt', 'detailsNotesAt', 'detailsTidy',
    'eligibilityFold', 'eligibilityOlder', 'emailConsentAsked', 'employersSyncedTo', 'factAsksDay', 'factsMoveFailed', 'factsMovedFor', 'feedbackRepliesClosed', 'fewJobsNudgedFor', 'fewJobsTelegramAt', 'firstRunAt', 'firstSearchTracked', 'formsFilled', 'gapsMovedAt', 'gapsTidy', 'gmailOffer',
    'heldSentDay', 'importedAt', 'installSource', 'installSourceAsked', 'installedTwiceAsked', 'intelCoverageAt', 'intelSnapshotDay', 'lastBackupAt', 'lastBackupFile', 'lastFocusReminder', 'lastInsightAt', 'lastMailAt', 'lastMailOkAt', 'lastRunVersion', 'lastScoutAt',
    'lastSearchAt', 'lastSearchOk', 'lastSearchStartedAt', 'linkedinScheduledAt', 'upkeepAt', 'lastStartedVersion', 'leaveAsked', 'mailAfterSend', 'mailAutomationOnAt', 'mailNote', 'mailPressesWritten', 'mailPush', 'mailRowsAppOff', 'mailRowsPressed', 'mailRowsSettled', 'mailSkippedAt', 'mailWasConnected',
    'missingFactsOffered', 'nextStep', 'notificationsHintAt', 'notifyEmailAt', 'notifyJoin', 'notifyOffer', 'onboarding', 'originFilled', 'owedSends', 'plan', 'planWarned', 'proWaitlist', 'profileMovedAt', 'profileUnsureAt', 'reachedViaFilled', 'ready', 'readySizeRefusals', 'readyToldAt',
    'refusedCheckWaiting', 'refusedIncognitoWaiting', 'refusedNeedsAllow', 'refusedNeedsIncognito', 'refusedOffer', 'refusedOpenSwitch', 'refusedShowCheck', 'reminded', 'reportForm', 'reportedFailures', 'reportsSent', 'restoresSeen', 'runsSyncedTo', 'scheduledApply', 'scheduledReport',
    'scoutDefaultPinned', 'searchChangedAt', 'phoneStarts', 'phoneCalledOff', 'searchReport', 'searchRetries', 'sendWords', 'setupDone', 'setupFurthest', 'setupLeft', 'shareEmployersChosen', 'siteTokenWait', 'surveyMovedAt', 'surveyTidy', 'surveyTries', 'tailorOffer', 'telegramOffset', 'telemetryHealthAt', 'telemetryId',
    'telemetryLooks', 'telemetryRuns', 'unsureMessageAt', 'updateCheckFailedAt', 'updateFoundSent', 'updateRecovery', 'updateTold', 'updateTried', 'waitingMessageAt', 'windowBackAt', 'windowSeenAt', 'wizardStep', 'workRightsMovedAt', 'workspaceReady',
  ],
};

/** -> whether a deleted file's other copies are deleted for good; any name that is not says no. */
export const forGood = name => FILES.find(([rule]) => rule.test(name))?.[3] === FOR_GOOD;

/** A file's sort, or '' when nobody sorted it. settings.json is sorted key by key (settingsThatGo). */
export function sortOf(name) {
  if (name === 'settings.json') return GOES;
  return FILES.find(([rule]) => rule.test(name))?.[1] || (LEFT_OUT.some(rule => rule.test(name.split('/')[0])) ? COMPUTER : '');
}

/** The folder's files that go: {files: [{name, size}], unsorted: [name], unread: [name] (there, but it would not be read)}. A link is never followed. */
export function filesThatGo(dir) {
  const files = [], unsorted = [], unread = [];
  const or = (name, work) => { try { return work(); } catch (error) { if (error.code !== 'ENOENT') unread.push(name); return null; } };
  const look = (folder, under) => {
    for (const entry of or(under.slice(0, -1), () => fs.readdirSync(folder, {withFileTypes: true})) || []) {
      const name = under + entry.name, sort = name === 'settings.json' ? RECORD : sortOf(name);
      if (entry.isDirectory() && (sort === GOES || (!sort && ['config', 'cv', 'data'].includes(name)))) look(path.join(folder, entry.name), `${name}/`);
      else if (!sort) unsorted.push(name);
      else if (sort === GOES && entry.isFile()) { const found = or(name, () => fs.statSync(path.join(folder, entry.name))); if (found) files.push({name, size: found.size}); }
    }
  };
  look(dir, '');
  return {files, unsorted, unread};
}

/** The choices that go, out of settings.json. */
export const settingsThatGo = settings => Object.fromEntries(SETTINGS[GOES].filter(key => settings[key] !== undefined).map(key => [key, settings[key]]));
