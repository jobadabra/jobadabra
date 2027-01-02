// Owns: where the engine lives (REPO, python()), the model names (MODELS), the first-run config copy, and the environment a pipeline
// process gets (pipelineEnv, a whitelist), plus readable() (Telegram HTML -> text) and the demo-mode switch.
// Guarded by: test/unit/main/pipeline-run.test.js, test/unit/cv/model-override.test.js, test/unit/main/e2e-isolation.test.js, test/unit/main/demo.test.js, test/unit/main/pool-share.test.js.
// Split out of pipeline.js (a pure move); pipeline.js re-exports everything.
import * as claudeCode from './claude-code.js';
import {useFoundBinaries} from './ai/engine-binaries.js';
import {AI_KEYS} from './ai/keys.js';
import * as poolShare from './pool-share.js';
import * as aiFree from './ai-free.js';
import * as notionGate from './notion-gate.js';
import {cacheFolder, TEXT_FILES} from './store/text-files.js';
import * as requestLog from './request-log.js';
import * as sentLog from './sent-log.js';

import * as pageRender from './page-render.js';
import fs from 'node:fs';
import path from 'node:path';

// The engine's variable for each text kept on this Mac (src/stores sqlite adapter).
const LOCAL_TEXTS = {JOBADABRA_PROFILE_FILE: TEXT_FILES.profile, JOBADABRA_ANSWERS_FILE: TEXT_FILES.answers, JOBADABRA_KNOWLEDGE_FILE: TEXT_FILES.knowledge};

import {ROOT} from './root.js';
import {isolatedFile} from './keychain.js';
import {dailyEnv} from './daily-message.js';
import {notifyEnv} from './notify-channel.js';
import {mailOffEnv} from './mail-choices.js';
import {euresOn} from './eures-on.js';
import {guestEnv} from './linkedin-guest-on.js';
import {CONFIG_FILES, cleanConfigFiles, copyWithoutNotes} from './config-text.js';
import {SITE} from './updater.js';

export const REPO = ROOT;
const OVERRIDE = process.env.JOBADABRA_MODEL_OVERRIDE;   // set only by the end-to-end journey (desktop/e2e): every step on one cheap model
// small: the engine's small AI steps (src/ai/models.py), sent as data so a newer model needs no engine release.
export const MODELS = OVERRIDE ? {enrich: OVERRIDE, score: OVERRIDE, kit: OVERRIDE, insight: OVERRIDE, small: OVERRIDE}
  : {enrich: 'claude-haiku-5-5', score: 'claude-sonnet-5-5', kit: 'claude-sonnet-5-5', insight: 'claude-sonnet-5-5', small: 'claude-haiku-5-5'};

export {python} from './engine-python.js';   // moved to its own file (lib/keychain.js starts it too); every importer keeps this name

/** The files the account holds of a moved computer, as last carried (lib/store/carry.js); {} before a move or with no record.
 * Why (2 Jan 2027): an example put where one of these had gone missing was then carried as the person's own change and emptied the account's search settings. The next carry brings the account's file back. */
function accountHeld(storage) {
  if (storage.settings?.().store !== 'server') return {};   // a screen test hands a storage of paths only
  try { return JSON.parse(fs.readFileSync(path.join(cacheFolder(storage, storage.secret('JOBADABRA_DEVICE_ACCOUNT')), 'carried.json'), 'utf8')).files || {}; } catch { return {}; }
}

// First run: the user's config starts as the repo defaults (the wizard then rewrites search/preferences), without the defaults' notes ("_comment":
// "Example search settings ..."): a note is never a setting, and one reached the fill prompt (lib/config-text.js). Every start (main.js) also cleans a copy
// made before, so an existing user's files are repaired by the app itself.
export function ensureConfig(storage) {
  const held = accountHeld(storage);
  for (const name of CONFIG_FILES) {
    const target = storage.path(path.join('config', name));
    if (!fs.existsSync(target) && !held[`config/${name}`]) {
      fs.mkdirSync(path.dirname(target), {recursive: true});
      copyWithoutNotes(path.join(REPO, 'config', name), target);
    }
  }
  return cleanConfigFiles(storage);
}

// Only what a program needs to run, from the parent environment: never the developer's tokens or
// Jobadabra settings exported in the shell the app was started from.
// On Windows, Python can't open a socket without SystemRoot, and finds the user's folders through the rest.
const SYSTEM = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'SSL_CERT_FILE',
  'SystemRoot', 'SYSTEMROOT', 'windir', 'USERPROFILE', 'USERNAME', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'ComSpec', 'PATHEXT',
  'JOBADABRA_FIXTURE_DIR', 'JOBADABRA_LOCATIONS_FILE',   // these two: the end-to-end journey's fixture feeds and fictional candidate (desktop/e2e), never set for a user
  'JOBADABRA_AI_CALL_LOG',   // Why (7 Nov 2026, #2920, Gitar on #3535): the Search check's per-AI-call run-log lines (src/ai/call_log.py); left out, the engine never saw the flag and printed nothing. Never set for a user
  'JOBADABRA_SLOT_LOG',   // Why (sf 2/8, 10 Nov 2026): the measure for the AI slots' order (src/ai/slots.py): one line per slot taken, for a by-hand Mac run. Never set for a user
  'JOBADABRA_STAGE_LOG',   // Why (sf, 10 Nov 2026, sa's plan WP3): the Search check's per-job stage lines (src/sources/job_stage.py), links only, for in = out per source. Never set for a user
  // Claude Code's own headless sign-in (`claude setup-token`): where there is no Keychain sign-in (Linux, a CI runner) it is the only way
  // the user's Claude Code answers. It goes to the engine only to reach the user's own `claude -p` (27 Oct 2026: on a runner every AI step
  // of a search failed as "signed out" because this was left out).
  'CLAUDE_CODE_OAUTH_TOKEN'];

// The persona search check's tape (src/search_tape.py, src/tape_items.py, tools/persona-search), never set for a user.
// Why (#3565 review, 7 Nov 2026): a new tape flag, JOBADABRA_TAPE_ITEMS, was set and dropped by the list above (as JOBADABRA_AI_CALL_LOG was, #3535), so every tape flag passes by its prefix.
const TAPE = /^JOBADABRA_(SEARCH_TAPE|TAPE_)/;
// Why (14 Nov 2026, owner via sa: "let's commit it open a PR and get this merged"; src/same_inputs.py): the by-hand same-inputs pair shares pages and AI answers through JOBADABRA_TAPE_SHARED* and its error text through JOBADABRA_TAPE_SAME_INPUTS_TEXT (Gitar on #4323: the text switch had no TAPE_ name and never reached the engine);
// the installed app never passes them, so no leaked variable can make a search read another run's folder (guard test/unit/main/same-inputs-env.test.js).
const SHARED = /^JOBADABRA_TAPE_(SHARED|SAME_INPUTS_TEXT)/;
/** The tape and same-inputs flags of the parent environment, by prefix; the same-inputs ones not in an installed build. */
const tapeEnv = parent => Object.fromEntries(Object.entries(parent).filter(([name, value]) => TAPE.test(name) && value && !(installedBuild && SHARED.test(name))));

// Crash reports from the engine: the app sets this (main.js) only for an installed build with Technical reports on; the engine reports
// unhandled errors to it (src/crash_reporting.py). The install id and version ride along as tags.
let crashReports = null;
export const setCrashReports = value => { crashReports = value; };
// An installed build (Electron's app.isPackaged), set once at start (lib/telemetry-handlers.js): EURES is one of its sources (lib/eures-on.js). Unset in node tools and tests.
let installedBuild = false;
/** Tells this module whether the app is an installed build: Electron's app.isPackaged, and not demo mode; called once at start (lib/telemetry-handlers.js). Returns nothing; never called = false (node tools, tests). */
export const setInstalledBuild = (packaged, demo = false) => { installedBuild = !!packaged && !demo; };
/** Whether EURES is one of this app's sources now (lib/eures-on.js): the app's own runs (pipelineEnv) and Always on's variable (lib/github.js) read the same answer. */
export const euresIsOn = (env = process.env) => euresOn(env, {packaged: installedBuild});
/** The engine's EURES switch for one run, `{JOBADABRA_EURES: '1'}` or nothing: kept out of pipelineEnv, whose complexity may not grow (clean-code gate). */
const euresEnv = parent => (euresIsOn(parent) ? {JOBADABRA_EURES: '1'} : {});
/** The app's log files the engine appends to, when the app set them: Notion requests (lib/request-log.js) and Telegram messages sent (lib/sent-log.js). */
const logFiles = () => ({
  ...(requestLog.logPath() ? {JOBADABRA_NOTION_LOG: requestLog.logPath()} : {}),
  ...(sentLog.logPath() ? {JOBADABRA_SENT_LOG: sentLog.logPath()} : {}),
});
/** The account's database (lib/store/device.js): the engine opens it with this computer's own token, into the cache of the signed-in account. */
function accountEnv(storage, settings) {
  if (settings.store !== 'server') return {};
  const pairs = [['JOBADABRA_DEVICE_TOKEN', 'JOBADABRA_DEVICE_TOKEN'], ['JOBADABRA_ACCOUNT_ID', 'JOBADABRA_DEVICE_ACCOUNT']];
  // The engine reaches the same site as the app: a run pointed at another one (a test's stand-in) must not send to ours.
  return {JOBADABRA_SITE: SITE, ...Object.fromEntries(pairs.map(([variable, name]) => [variable, storage.secret(name)]).filter(([, value]) => value))};
}

/** The Profile and answers in the app's folder, for the engine: none where they live elsewhere. On our servers they are the account's, and a file here would win over them (src/store_access.py). */
function folderTexts(storage, settings) {
  if ((notionGate.notionInUse(storage) || settings.store === 'server') && !demoMode) return {};
  const texts = [['JOBADABRA_PROFILE_FILE', 'profile.md'], ['JOBADABRA_ANSWERS_FILE', 'answers.md']];
  return Object.fromEntries(texts.map(([variable, name]) => [variable, storage.path(name)]).filter(([, file]) => fs.existsSync(file)));
}
/** The ids of the person's Notion pages; none once the data is on our servers. */
const notionPages = settings => (settings.store === 'server' ? {} : Object.fromEntries(Object.entries(settings.notionIds || {}).filter(([, value]) => value)));

/** The env protocol number the app sends; src/paths.py ENV_VERSION is the engine's minimum. Bump both together (test/unit/main/env-version.test.js). */
export const ENV_VERSION = 1;
export function pipelineEnv(storage, parent = process.env) {
  const settings = storage.settings();
  const env = {
    ...Object.fromEntries(SYSTEM.filter(name => parent[name]).map(name => [name, parent[name]])),
    ...tapeEnv(parent),
    PYTHONUNBUFFERED: '1',
    PYTHONUTF8: '1',  // files and pipes in UTF-8 on Windows too (its default is the ANSI code page)
    JOBADABRA_NO_DOTENV: '1',
    JOBADABRA_ENV_VERSION: String(ENV_VERSION),   // the app's side of the env protocol: an engine that needs a newer one refuses the run and Jobs says "Restart" (src/paths.py)
    ...(parent.JOBADABRA_E2E ? {JOBADABRA_E2E: '1'} : {}),
    ...(parent.JOBADABRA_TWIN ? {JOBADABRA_TWIN: '1'} : {}),
    ...(isolatedFile(parent) ? {JOBADABRA_ISOLATED_SECRETS: isolatedFile(parent)} : {}),   // their secrets: the run's own file, never the Keychain (lib/keychain.js)  // a live-test twin (lib/twin.js): the engine sees no Keychain either  // the end-to-end journey: the engine ignores this Mac's Keychain (src/secret_store.py)
    ...(/^profile-[0-9a-f]{12}$/.test(settings.profileId || '') ? {JOBADABRA_PROFILE_ID: settings.profileId} : {}),   // the engine names a site's account item after the profile (src/ai/passwords.py)
    JOBADABRA_SOURCE: 'Jobadabra app',  // the Source of Applications rows the app creates
    JOBADABRA_TZ: process.env.JOBADABRA_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,  // the user's own time zone (dates, interview times)
    JOBADABRA_CONFIG_DIR: storage.path('config'),
    JOBADABRA_DATA_DIR: storage.path('data'),
    JOBADABRA_CV_PATH: storage.path('cv.pdf'),
    JOBADABRA_LETTER_STYLE_FILE: storage.path('cover-letter/style.json'),   // the cover letter style (lib/letter-style.js): a kit's letter follows it
    ...logFiles(),  // the logs the engine appends to, the same files as the app's
    // Pages that only exist after their scripts run, rendered in the app's own Chromium (lib/page-render.js, src/sources/render.py).
    ...(pageRender.address() ? {JOBADABRA_RENDER_URL: pageRender.address(), JOBADABRA_RENDER_TOKEN: pageRender.TOKEN} : {}),
    ...euresEnv(parent),   // EURES only in an installed beta or stable build, never from source or on CI (lib/eures-on.js)
    ...guestEnv(storage, parent, {packaged: installedBuild}),   // LinkedIn's public search: an installed build, the signed-in switch off, not paused (lib/linkedin-guest-on.js)
    ...(crashReports?.enabled() ? {JOBADABRA_SENTRY_DSN: crashReports.dsn, JOBADABRA_APP_VERSION: crashReports.version, JOBADABRA_INSTALL_ID: crashReports.installId} : {}),
  };
  // The Profile and standard answers are read from Notion; before it is connected (Trying) from this Mac's files
  // (src/paths.py local_text). Never set when connected: the local file would win over Notion.
  for (const name of [...AI_KEYS, 'NOTION_TOKEN', 'TELEGRAM_BOT_TOKEN', 'SERPAPI_API_KEY', 'BRAVE_SEARCH_API_KEY']) {
    const value = storage.secret(name);
    if (value) env[name] = value;
  }
  // Demo mode too: its "connected" Notion is fictional, and the Strategy page's goals come from the demo's own profile.md (desktop/demo/).
  Object.assign(env, folderTexts(storage, settings));
  // The store the person chose (lib/store/index.js): the engine opens the same one (src/stores chosen()); unset, it decides as before.
  // On this Mac the texts are the app's own files, read and written by the app and the engine alike (one copy).
  // Notion chosen but not connected: the engine runs as while trying (#410: else the search crashed on "needs NOTION_TOKEN").
  if (settings.store && notionGate.tracking(storage)) env.JOBADABRA_STORE = settings.store;
  if (settings.store === 'sqlite') {
    for (const [variable, name] of Object.entries(LOCAL_TEXTS)) env[variable] = storage.path(name);
  }
  Object.assign(env, accountEnv(storage, settings));
  // Free AI (lib/ai-free.js): the Python SDK follows ANTHROPIC_BASE_URL like the app's.
  if (aiFree.isOn(settings)) env.ANTHROPIC_BASE_URL = aiFree.FREE_BASE; else delete env.ANTHROPIC_BASE_URL;
  // The end-to-end journey (desktop/e2e) sends the engine's AI calls through its own slow proxy to reproduce a slow AI; never set for a user.
  if (parent.JOBADABRA_E2E && parent.JOBADABRA_E2E_AI_BASE_URL) env.ANTHROPIC_BASE_URL = parent.JOBADABRA_E2E_AI_BASE_URL;
  if (parent.JOBADABRA_E2E && parent.JOBADABRA_E2E_OPENAI_BASE_URL) env.OPENAI_BASE_URL = parent.JOBADABRA_E2E_OPENAI_BASE_URL;   // the Python OpenAI SDK too
  // The end-to-end journey's stand-ins for Notion, Telegram and Google (desktop/e2e/lib/*-proxy|fake.mjs), and the fake Google sign-in that goes with its fake Gmail.
  // Only in a test run: the engine's env is a whitelist, so without this the engine's own calls went straight to the real services (5 Oct 2026).
  if (parent.JOBADABRA_E2E) {
    for (const name of ['JOBADABRA_E2E_NOTION_BASE_URL', 'JOBADABRA_E2E_NOTION_STANDIN', 'JOBADABRA_E2E_TELEGRAM_BASE_URL', 'JOBADABRA_E2E_GOOGLE_BASE_URL']) if (parent[name]) env[name] = parent[name];
    if (parent.JOBADABRA_E2E_GOOGLE_BASE_URL) for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN']) if (parent[name]) env[name] = parent[name];
    // A fictional candidate's Profile (the quality suite's personas, desktop/e2e/fixtures/golden-*): a file the engine scores against instead of the test page's Profile. Test runs only.
    if (parent.JOBADABRA_E2E_PROFILE_FILE) env.JOBADABRA_PROFILE_FILE = parent.JOBADABRA_E2E_PROFILE_FILE;
    // The e2e Python step map (desktop/e2e/lib/pycov, main's coverage runs): the recorder rides in on PYTHONPATH. A user's own PYTHONPATH never gets through.
    if (parent.E2E_PY_COVERAGE_DIR && parent.PYTHONPATH) Object.assign(env, {E2E_PY_COVERAGE_DIR: parent.E2E_PY_COVERAGE_DIR, PYTHONPATH: parent.PYTHONPATH});
  }
  // The AI engine the user chose (lib/claude-code.js): their own Claude Code or Codex on this Mac, or an API key (Anthropic or OpenAI).
  Object.assign(env, claudeCode.pipelineVariables(settings, !!env.ANTHROPIC_API_KEY, !!env.OPENAI_API_KEY, env));
  useFoundBinaries(env, parent);
  if (claudeCode.aiReadyWith(settings, env)) {
    env.JOBADABRA_ENRICH_MODEL = MODELS.enrich;
    env.JOBADABRA_SCORE_MODEL = MODELS.score;
    env.JOBADABRA_KIT_MODEL = MODELS.kit;
    env.JOBADABRA_INSIGHT_MODEL = MODELS.insight;
    env.JOBADABRA_MAIL_MODEL = MODELS.enrich;
    env.JOBADABRA_SMALL_MODEL = MODELS.small;
  }
  // The end-to-end journey: every other AI step the engine has (interview review, prep, rejection review) on the same cheap model, so a step added to
  // the journey later can never quietly run on Opus or Sonnet.
  // The engine's main and big tiers too (src/ai/models.py: the job-boards proposal ran Sonnet under the override, 27 Oct 2026).
  if (OVERRIDE) Object.assign(env, {JOBADABRA_INTERVIEW_MODEL: OVERRIDE, JOBADABRA_PREP_MODEL: OVERRIDE, JOBADABRA_REJECTION_MODEL: OVERRIDE,
    JOBADABRA_MAIN_MODEL: OVERRIDE, JOBADABRA_BIG_MODEL: OVERRIDE});
  Object.assign(env, poolShare.variables(storage) || {});  // "Help the pool grow": only when the user turned it on
  if (settings.telegramChatId) env.TELEGRAM_CHAT_ID = String(settings.telegramChatId);
  Object.assign(env, notifyEnv(storage));   // how the person wants to be told (Settings → Notifications): src/notify.py
  Object.assign(env, dailyEnv(storage));   // where new matches are in the one daily message (src/notify.py daily)
  Object.assign(env, mailOffEnv(storage));   // the rows the person switched off: the engine sends none of them (src/notify.py mail_off)
  Object.assign(env, notionPages(settings));
  return env;
}

// Telegram HTML (the pipeline formats its messages for Telegram) as readable text, for every place the app shows
// output: the live and saved logs, Recent activity, the Actions answer. Only Telegram's tags are removed (a log's
// own "<" stays), a link keeps its address ("text (url)"), and entities such as &#x27; become their character.
const TELEGRAM_TAG = /<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre|blockquote|tg-spoiler|span)(?:\s[^>]*)?>/gi;
const NAMED = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
export function readable(text) {
  return String(text ?? '')
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, (_, url, label) => (label && label !== url ? `${label} (${url})` : url))
    .replace(TELEGRAM_TAG, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => code[0] === '#'
      ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10))
      : NAMED[code.toLowerCase()] ?? match);
}

// Demo mode (lib/demo.js): only jobs that read the demo folder run; the rest end at once, nothing sent.
let demoMode = false;
export const setDemo = on => { demoMode = !!on; };
export const isDemo = () => demoMode;
