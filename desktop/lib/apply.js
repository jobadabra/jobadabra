// "Apply to N jobs": pick the N best open jobs and start applying.
//   chrome: open them as tabs in the browser with the extension (Chrome, Edge…); the Jobadabra extension fills each, you submit.
//   agents: one Claude session per job in Terminal (tools/apply-batch-claude.sh), driving Chrome with
//     Claude in Chrome; it follows a job board's Apply to the employer's site, signs up there if asked,
//     and fills every page. Recommended when Claude Code is installed; needs Notion kits.
import {spawn} from 'node:child_process';
import {guarded} from './real-world.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as pipeline from './pipeline.js';
import {registryPathDirs} from './win-path.js';
import {chosenFile, knownSignedIn} from './cli-files.js';
import * as session from './claude-session.js';
import * as terminals from './terminals.js';
import {sessionTabUrl} from './session-tab.js';
import {browserCommand, browserOf} from './browser-launch.js';
import * as extensionInstall from './extension-install.js';
import {log as appLog} from './log.js';
import {expectTab} from './tab-expect.js';
import * as review from './review.js';
import {openFormTab} from './form-tab.js';
import {backgroundApplyFor} from './background-apply-controller.js';
import {clearForChrome, refuseMove} from './one-live-form.js';
import {applyOf} from '../renderer/apply-settings-model.js';
import {closedPosting, openToApply, startable} from '../renderer/open-to-apply.js';
import {allLeft, applyingNote} from './apply-left.js';
import {jobAddress, sameJob} from '../renderer/same-job.js';

export const FILL_MARK = 'jobpilotto-fill'; // must match extension/background.js

// Saved jobs first, then by fit.
const best = (a, b) => (b.status === 'saved') - (a.status === 'saved') || (b.fit ?? -1) - (a.fit ?? -1);
const open = job => ['unreviewed', 'saved'].includes(job.status) && job.url && !closedPosting(job);   // a closed posting is never tailored (17 Dec 2026: CVs tailored for closed jobs)
export {startable};   // the schedule asks the same question before it prepares a job (lib/scheduled-apply.js)

// Why (17 Dec 2026, owner: three "Apply to 10" presses left Applying at 12, not 30; 18 Dec 2026, via coordinator 27: asked for 7, got 4, nothing said): a batch takes jobs with no session of their own yet (the same job: renderer/same-job.js).
// A job Applying, or held by the hidden browser (no outcome yet; a background form waiting for the person keeps its earlier stage), keeps its session for its own Apply (applyOne), and
// the batch says how many it left: waiting for the person, or still applying (withEndedRuns). A form open in the person's Chrome is not skipped: the batch refocuses and refills that one
// tab (22 Oct 2026, one-tab rule, test/unit/main/one-tab-per-job.test.js). Test: test/unit/main/batch-new-jobs.test.js.
const sessionOf = job => terminals.list().find(item => sameJob(item.url, job.url) && item.background && !item.outcome) || null;
const fresh = job => job.stage !== 'Applying' && !sessionOf(job);
const waitsForYou = job => sessionOf(job)?.background?.manualOverride === true;
// A job whose preparation failed, by code -> when: the next press drafts the next job instead of failing on the same one again, for an hour (the same wait as lib/ready-auto.js).
const FAILED_PREP_MS = 60 * 60 * 1000, failedPrep = new Map();
const failedLately = (job, now = Date.now()) => now - (failedPrep.get(job.code) ?? -Infinity) < FAILED_PREP_MS;
/** Forgets every failed preparation: a test file's batches start from none (the app keeps them for the hour). */
export const forgetFailedPreps = () => failedPrep.clear();
// The job's own failure is kept; a Stop or the AI's stop (the batch's signal) is not the job's.
const noteFailed = (job, result, signal) => { if ((!result.ok || result.stopped) && !signal?.aborted) failedPrep.set(job.code, Date.now()); };

// Only jobs with a drafted kit (their form is already answered) and no session yet, best first.
export function pick(jobs, n, options = {}) {
  return jobs.filter(job => startable(job, options) && fresh(job) && job.kit).sort(best).slice(0, n);
}

// The best open jobs with no session that still have no kit, and whose preparation did not just fail: what an Apply batch drafts first when fewer than N are ready.
export function pickMissing(jobs, n, options = {}) {
  return jobs.filter(job => startable(job, options) && fresh(job) && job.code && !job.kit && !failedLately(job)).sort(best).slice(0, n);
}

// What to say when "Tailor CVs for top matches" finds nothing to do: every open job has its CV, or there is no open job at all (then no CV is "ready").
export function nothingToTailor(jobs) {
  return jobs.some(job => open(job) && job.code)
    ? 'Every one of your best matches already has a tailored CV.'
    : 'There are no jobs to tailor CVs for yet. Run Find jobs first.';
}

// The best open jobs without a tailored CV (saved first, then by fit): what "Tailor CVs for top matches" works through.
export function pickUntailored(jobs, n) {
  return jobs.filter(job => open(job) && job.code && !job.tailored).sort(best).slice(0, n);
}

// Tailor for selected (owner, 4 Dec 2026): the jobs the person ticked in the Jobs list, in the order ticked, even one already tailored (asked again on purpose),
// at most 10 (as Tailor top N). jobs: the store's list; codes: the ticked jobs' codes. -> the jobs found, a code no longer in the list skipped.
export function pickChosen(jobs, codes) {
  const byCode = new Map(jobs.filter(job => job.code).map(job => [job.code, job]));
  return codes.map(code => byCode.get(code)).filter(Boolean).slice(0, 10);
}

// Why (5 Nov 2026, review): a job stopped for its posting stays the best missing one, so without spare tries every batch would stop on it.
const SPARE_TRIES = 3;
// Why (8 Nov 2026): the most kits a batch drafts beyond its N when jobs come back not eligible or stopped; each is about 20 s, spends AI credit and leaves a "Kit ready" row on a job the batch then skips.
const EXTRA_DRAFTS = 6;

// Draft missing kits one after the other (about 20 s each). `prepare(job)` is the app's Apply readiness for that job (its kit, then its form check; lib/apply-readiness.js) and answers the kit: {ok, error?, ineligible?, stopped?}.
// Why (8 Nov 2026, owner: a batch of 3 drafted 3 kits, all marked not eligible, started nothing; "ineligible jobs never fill a slot"): a kit's eligibility is known only once it is drafted, so a job the kit
// marks not eligible (unless the batch may include those) or the engine stopped uses no try, within the spare attempts; the next missing job takes its place.
// Returns the prepared count, the first preparation error, the attempted jobs' codes and one outcome per attempted job.
export async function draftMissing(jobs, shortfall, prepare, report = () => {}, options = {}) {
  let done = 0, why = '', tries = 0;
  const outcomes = [], codes = [];
  const attempts = options.maxAttempts ?? shortfall + SPARE_TRIES;
  const missing = pickMissing(jobs, attempts, options);
  const wanted = Math.min(shortfall, missing.length);
  for (const job of missing) {
    if (tries >= shortfall) break;
    const skipped = (options.skipped || 0) + outcomes.filter(item => item.status === 'ineligible').length;
    if (options.signal?.aborted) break;   // Stop, or the AI said it cannot go on (lib/apply-batch-state.js): no next kit
    report(`Preparing application ${Math.min(tries + 1, wanted)} of ${wanted}: ${job.title} · ${job.company} (about 20 s each${skipped ? `; ${skipped} not eligible so far, replaced` : ''})…`,
      {step: 'kit', at: Math.min(tries + 1, wanted), total: wanted, job: [job.title, job.company].filter(Boolean).join(' · ')});   // the same step as numbers, for the batch's card
    // Why (7 Nov 2026, #3424; R2, 8 Nov 2026): when Apply readiness rejects for one job, that job alone failed; its message stays with its outcome.
    const result = await prepare(job).catch(error => ({ok: false, error: String(error?.message || 'Application kit could not be prepared.')}));
    if (result.ok) done++;
    else why ||= result.error || '';
    noteFailed(job, result, options.signal);
    const refused = result.ok && result.ineligible && !options.allowIneligible;   // with the opt-in on, a not-eligible kit still starts: it is just "prepared"
    // Why (7 Nov 2026, #3424; 8 Nov 2026, owner): drafting can succeed while the kit's eligibility prevents a job from starting; keep that verdict and its reason for the batch summary. With the opt-in on it is not a refusal: the job still starts.
    outcomes.push({url: job.url, title: job.title || '', company: job.company || '', status: refused ? 'ineligible' : result.ok ? 'prepared' : 'failed', reason: String(result.ineligible || '').replace(/^\s*Not eligible:\s*/i, '') || result.error || ''});
    codes.push(job.code);
    if (!result.stopped && !refused) tries++;
  }
  return {done, why, outcomes, codes};
}

const NO_KITS = 'Could not prepare any applications. Press Apply on one job to try again.';
const NO_JOBS = 'No job to apply to yet. Press Find jobs first.';
// Why (8 Nov 2026, owner: "they were not eligible… it should be stated more clearly"): "Press Find jobs first" was said for any list with nothing startable, also when jobs were listed but all marked not eligible.
const nothingStarted = (jobs, options) => {
  if (jobs.some(job => startable(job, options))) return NO_KITS;
  const waiting = jobs.filter(openToApply);
  const held = waiting.filter(job => job.ineligible).length;
  if (held && !options.allowIneligible) return `${held === 1 ? '1 of your open jobs is' : `${held} of your open jobs are`} marked not eligible, so none was started. To apply anyway, turn on Settings → Apply → "Apply to jobs marked not eligible".`;
  if (jobs.length) return 'None of your open jobs can start an application right now: they are already in progress or past that stage. Press Find jobs for new ones.';
  return NO_JOBS;
};

// Why (8 Nov 2026, owner screenshot): a drafted job the re-read list cannot start must say why on its row; "prepared" is only true while the job is startable. The store is the truth, not the prepare call's answer.
// A row is found by its code too: the re-read list may spell a job's link differently (a slash, tracking parameters; src/desktop_jobs.py url_key), and the outcome then takes the re-read link so the queue's rows replace it.
function settleDrafted(outcomes, codes, jobs, chosen, options) {
  const codeOf = url => codes.get(url) || '';
  const same = (job, item) => job.url === item.url || (!!job.code && job.code === codeOf(item.url));
  return outcomes.map(item => {
    const row = jobs.find(job => same(job, item));
    if (row && chosen.some(job => job.url === row.url)) return {...item, url: row.url};
    if (item.status !== 'prepared' && item.status !== 'ineligible') return item;
    if (item.status === 'ineligible') return row ? {...item, url: row.url} : item;   // the engine's own verdict and reason stand, also when the re-read row is missing or not flagged yet
    if (!row) return {...item, status: 'not-started', reason: 'This job is no longer in your list.'};
    const base = {...item, url: row.url};
    if (row.ineligible && !options.allowIneligible) return {...base, status: 'ineligible', reason: row.ineligible};
    if (!row.kit) return {...base, status: 'not-started', reason: 'Its application is not ready yet. Open the job and press Apply to try again.'};
    if (closedPosting(row)) return {...base, status: 'not-started', reason: 'Not open any more: its check found the posting closed.'};
    if (!startable(row, options)) return {...base, status: 'not-started', reason: `Already moved on${row.stage ? ` (${row.stage})` : ''}, so there is nothing to start.`};
    return {...base, status: 'prepared'};   // startable but beyond the N best: stays ready
  });
}
import {tailorFirst} from './apply-tailor.js';
import {formUrl, isFormOf} from './form-address.js';
import {browserData} from './browser-profile.js';
import {readsChanged} from './shared-read.js';
export {formUrl, isFormOf};

// Claude takes a job over in its own tab (claude-in-chrome acts only in its own tab group, so it can't use the extension's tab):
// the job's form session tab closes when nothing was filled in it (a sign-in page, a posting the extension couldn't get past),
// so the application keeps one tab (owner, 8 Oct 2026: Coop's sign-in tab stayed open beside Claude's). A tab with filled
// answers is never closed. `filled(id)`: how many fields the form's reports saw filled.
export function formTabsAtHandOver(sessions, url, filled = () => 0) {
  return sessions.filter(session => session.kind === 'form' && !session.outcome && sameJob(session.url, url))
    .map(session => ({id: session.id, close: !(filled(session.id) > 0), why: filled(session.id) > 0 ? 'answers filled there' : 'nothing filled'}));
}

// A job keeps one tab (22 Oct 2026: a second press opened a second tab with the same mark, the two flipped as the session's tab and the fill stalled).
// When the session's tab is open (the extension's tab reports), bring it to the front and have it reload: its mark starts the fill again. True when reused.
function reuseOpenTab(session, focus, log) {
  if (review.tabOpen(session) !== true) return false;
  review.queueReload(session);
  Promise.resolve(focus({id: session, boundTab: review.tabOf(session)})).catch(() => {});
  log('apply', 'the job\'s tab is open: focused it and asked it to fill again, no second tab', {session});
  return true;
}

/** The default launcher of a form tab (`open -a Chrome` …): under `node --test` it throws, so a test that reaches it unfaked fails instead of opening the owner's Chrome (lib/real-world.js). */
export const openBrowser = guarded(spawn, 'open a form tab');

// One job, from its row: open it in Chrome with the fill marker, so the extension fills the form by itself.
// `reuse`: the job's own form (not another address, like a confirmation link) goes to its open tab instead of a second one.
export function openOne(url, {session = '', open = openBrowser, log = appLog, reuse = false, focus = openFormTab} = {}) {
  if (!/^https?:\/\//.test(url || '')) return {ok: false, error: 'This job has no link to open.'};
  if (!session) return {ok: false, error: 'A form tab is opened for a session; none was given.'};   // every tab the app opens is owned from its first page (spec 2026-10-12-tab-owned.md)
  if (reuse && reuseOpenTab(session, focus, log)) return {ok: true, reused: true};
  const chrome = chromeCommand([sessionTabUrl(formUrl(url), session)], process.platform, process.env, fs.existsSync, extensionBrowser());
  if (!chrome) { log('apply', 'no browser found to open the form tab', {platform: process.platform}); return {ok: false, error: NO_CHROME}; }
  const child = open(...chrome, {detached: true, stdio: 'ignore'});
  let host = ''; try { host = new URL(url).hostname; } catch { /* no host */ }
  log('apply', 'opened the form tab', {session, host, mark: true, browser: browserOf(chrome) || String(chrome[0]).split(/[\\/]/).pop()});
  child?.on?.('error', error => log('apply', 'opening the form tab failed', {session, error: String(error?.message || error).slice(0, 200)}));   // a bad browser path would otherwise crash or vanish
  child?.unref?.();
  expectTab(session);   // the extension must bind this tab to the session soon (lib/tab-expect.js)
  return {ok: true};
}

/** Before a Chrome session starts for each job: its ended hidden-browser run leaves the list, a live one is moved out (one-live-form.js). -> Map(url -> the refusal) of the jobs Chrome must not open. */
const clearRuns = async (urls, way) => new Map((await Promise.all(urls.map(async job => [job, await clearForChrome(jobAddress(job), way)]))).filter(([, refused]) => refused));

// The Apply button: the form tab, and a form session for it in the Applying page (the job goes to Applying in Notion, like an
// Apply with Claude session). The session shows what is left in the form from the extension's reports and moves to Applied
// when the extension sees the submit. Pressing Apply on a job that already has an open form session reopens only the tab.
export async function applyOne(storage, url, details = {}, {open = openBrowser, term = terminals, run = pipeline.run, id = () => crypto.randomUUID().slice(0, 8), focus = openFormTab, release = job => backgroundApplyFor(storage).releaseEnded(job), move = refuseMove, hidden = null} = {}) {
  if (!/^https?:\/\//.test(url || '')) return {ok: false, error: 'This job has no link to open.'};
  // Why (7 Nov 2026, owner: Apply on one job opened a visible Chrome tab in Background automation; "Follow the saved mode"): a saved hidden-browser mode queues this very job (its whole address) as the batch does
  // (`start` → `enqueue`), never a visible tab. `hidden` = {applyMode, enqueue}, handed in by the handler only for such a mode.
  if (hidden) return hidden.enqueue([{url: jobAddress(url), title: details?.title || '', company: details?.company || '', location: details?.location || '', workMode: details?.workMode || ''}], hidden.applyMode);
  const held = (await clearRuns([url], {term, release, move})).get(url);   // an earlier hidden-browser run that ended without an answer leaves the list first: this press is a session of its own (7 Nov 2026, owner's HYPE session)
  if (held) return held;
  const fresh = !term.list().some(s => sameJob(s.url, url) && s.kind === 'form' && !s.outcome);
  // The session first (an open one on this job is reused), then its tab, which carries the session's id.
  const session = term.startForm({id: id(), url: jobAddress(url), title: details?.title || '', company: details?.company || '',
    location: details?.location || '', workMode: details?.workMode || ''});
  const opened = openOne(url, {session: session.id, open, focus, reuse: true});
  if (!opened.ok) { if (fresh) term.remove(session.id); return opened; }
  // A stage write, done before Apply answers: the window then reads the list again and counts the job as Applying (#1737); reads after it start their own.
  if (fresh) await run(storage, ['src.ai.apply_batch', '--mark-applying', jobAddress(url)]).then(readsChanged).catch(() => {});
  return {ok: true, session};
}
export const NO_CHROME = 'No supported browser was found. Install Chrome or Edge (with the Jobadabra extension) to fill applications.';

// How to open URLs in the browser that has the extension (Chrome, Edge, Brave, Vivaldi): see browser-launch.js.
// `prefer` is that browser's app name. null when none is installed.
export const chromeCommand = browserCommand;

// The browser a form would open in now (the extension's, else Chrome, else Edge…), as an app name, for the wording of the install steps.
export function launchBrowser(find = extensionInstall.installed, command = browserCommand) {
  return extensionBrowser(find) || browserOf(command(['x'], process.platform, process.env, fs.existsSync)) || 'Google Chrome';
}

// The browser the Jobadabra extension is installed in, enabled, for a form to open in: the copy loaded from the app's own
// folder first. '' when none is found (Chrome, then Edge, is tried).
export function extensionBrowser(find = extensionInstall.installed) {
  try {
    const found = find({folder: path.join(pipeline.REPO, 'extension')}).filter(copy => copy.enabled);
    return (found.find(copy => copy.current) || found[0])?.app || '';
  } catch { return ''; }
}

// Where the Claude Code installer and Homebrew put `claude`: an app opened from the Finder has no shell PATH.
// On Windows: claude.exe (native installer, ~/.local/bin) or claude.cmd (npm, %APPDATA%\npm).
export function claudeSearchDirs(env = process.env, platform = process.platform, registry = registryPathDirs) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const home = platform === 'win32' ? env.USERPROFILE || os.homedir() : env.HOME || os.homedir();   // HOME from env so a test can give a computer its own home
  // The registry's PATH too (lib/win-path.js): a Claude Code installed after this app started is on it, not on process.env.PATH.
  return [...String(env.PATH || '').split(platform === 'win32' ? ';' : ':').filter(Boolean), ...(env === process.env ? registry({env, platform}) : []),
    p.join(home, '.local', 'bin'), p.join(home, '.claude', 'local'),
    ...(platform === 'win32' ? [env.APPDATA && p.join(env.APPDATA, 'npm')].filter(Boolean) : ['/opt/homebrew/bin', '/usr/local/bin'])];
}
// The Claude app's own folders (Windows): a claude.exe there is the chat app, not Claude Code (it would open a window); never taken for it.
const CHAT_APP = /[\\/](?:AnthropicClaude|WindowsApps)[\\/]/i;
// The file the person chose comes first (lib/cli-files.js), then PATH and the installers' folders. '' when none exists.
export function claudeBinary(env = process.env, exists = fs.existsSync, platform = process.platform, registry = registryPathDirs, chosen = chosenFile('claude')) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const names = platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  if (chosen && exists(chosen)) return chosen;
  // names outer: a real .exe in any folder before an npm .cmd (Why, 3 Dec 2026: a reinstall with the official line must win over an older npm shim earlier on PATH).
  const dirs = claudeSearchDirs(env, platform, registry);
  return names.flatMap(name => dirs.map(dir => p.join(dir, name))).find(file => exists(file) && !CHAT_APP.test(file)) || '';
}

// Git for Windows: Claude Code on Windows runs its commands in its bash. Where the installer puts it, or
// where CLAUDE_CODE_GIT_BASH_PATH says.
export function gitBash(env = process.env, exists = fs.existsSync) {
  return [env.CLAUDE_CODE_GIT_BASH_PATH, env.ProgramFiles && path.win32.join(env.ProgramFiles, 'Git', 'bin', 'bash.exe'),
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')].filter(Boolean).find(file => exists(file)) || '';
}

// Signed in to Claude Code: the CLI's own last answer (lib/plan-login.js, kept by lib/cli-files.js) when it was asked; else its settings file names the Claude account after `claude` → /login.
export function claudeSignedIn(home = os.homedir(), read = fs.readFileSync, known = knownSignedIn('claude')) {
  if (known !== null && known !== undefined) return known;
  try { return !!JSON.parse(read(path.join(home, '.claude.json'), 'utf8')).oauthAccount; } catch { return false; }
}

// The Claude in Chrome extension (Chrome Web Store id), found in any Chrome profile's Extensions folder. Whether it's
// signed in can't be seen from here; installed is what we can check.
export const CLAUDE_IN_CHROME = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
export function chromeProfiles(platform = process.platform, home = os.homedir(), env = process.env) {
  if (env.JOBADABRA_BROWSER_DATA) return path.join(browserData(platform, env), 'Google', 'Chrome');   // the e2e harness's own folder, never the owner's
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data');
  return path.join(home, '.config', 'google-chrome');
}
export function claudeInChrome(root = chromeProfiles(), list = dir => fs.readdirSync(dir)) {
  try {
    return list(root).some(profile => { try { return list(path.join(root, profile, 'Extensions')).includes(CLAUDE_IN_CHROME); } catch { return false; } });
  } catch { return false; }
}

// What Apply with Claude needs that only the user can set up, for the wizard's checklist.
export function claudePrereqs(platform = process.platform, {binary = claudeBinary, signedIn = claudeSignedIn, bash = gitBash, chrome = claudeInChrome} = {}) {
  return {claude: !!binary(), signedIn: signedIn(), git: platform === 'win32' ? !!bash() : null, windows: platform === 'win32', chrome: chrome()};
}

// Apply with Claude works when Claude Code is installed (with Git for Windows there) and Notion holds the kits.
// Sessions start from lib/claude-session.js: Terminal on the Mac, a console window on Windows.
export function claudeReady(storage, binary = claudeBinary, platform = process.platform, bash = gitBash) {
  if (!binary()) return {ok: false, error: 'Apply with Claude needs Claude Code: install it from claude.com/claude-code, or use Fill in Chrome.'};
  if (platform === 'win32' && !bash()) return {ok: false, error: 'Apply with Claude on Windows needs Git for Windows (git-scm.com), which Claude Code uses. Or use Fill in Chrome.'};
  if (!storage.secret('NOTION_TOKEN')) return {ok: false, error: 'Apply with Claude reads your application from Notion. Connect Notion in Settings first, or use Fill in Chrome.'};
  return {ok: true};
}

// The job's kit in Notion (answers and cover letter): a Claude session has nothing to fill from without it.
export async function hasKit(storage, url, run = pipeline.run) {
  const lines = [];
  const {code} = await run(storage, ['src.ai.apply_batch', '--has-kit', url], line => lines.push(line));
  return code === 0 ? {ok: true} : {ok: false, error: 'Could not prepare this application. Press Apply to try again.'};
}

// The N best jobs with a kit that aren't started yet (Kit ready, or Saved with a kit), from Notion.
// The best n jobs with a kit: their URLs, with the title and company of each (details) for its session card.
export async function nextWithKits(storage, n, run = pipeline.run, eligibility = applyOf(storage.settings?.())) {
  const allowIneligible = eligibility.allowIneligible === true;
  // Why (2026-11-07, owner): the Claude batch uses the same saved opt-in as the JS pickers; Python receives it explicitly.
  const {code, stdout} = await run(storage, ['src.ai.apply_batch', '--next', String(n), '--details', ...(allowIneligible ? ['--allow-ineligible'] : [])]);
  // One JSON line per job (--details); a plain link line (an older pipeline) is read as a job without details.
  const jobs = code === 0 ? stdout.split(/\r?\n/).map(line => line.trim()).map(line => { try { return JSON.parse(line); } catch { return {url: line}; } })
    .filter(job => /^https?:\/\//.test(job?.url || '')) : [];
  const urls = jobs.map(job => job.url);
  urls.details = Object.fromEntries(jobs.map(({url, ...rest}) => [url, rest]));
  return urls;
}

// One job, from its row: a Claude session in its own window takes it from the posting to a filled form.
// Sessions run inside the app unless Settings says Terminal windows, or the terminal module can't load.
export async function inApp(storage, available = terminals.available) {
  return storage.settings().sessionsInApp !== false && await available();
}

// The app opens no tab for an Apply with Claude session. claude-in-chrome acts only on tabs in its own group and
// cannot see one the app opened (tabs_context_mcp: "No tab group exists for this session"), so Claude made a second
// tab, without the mark, beside the app's (1 Oct 2026). The session opens the one tab itself, with #jobpilotto-fill.
const openForm = () => {};

export async function claudeOne(storage, url, launch = session.launch, binary = claudeBinary, kit = hasKit, details = null) {
  if (!/^https?:\/\//.test(url || '')) return {ok: false, error: 'This job has no link to open.'};
  const ready = claudeReady(storage, binary);
  if (!ready.ok) return ready;
  const drafted = await kit(storage, url);
  if (!drafted.ok) return drafted;
  // A launcher passed in (tests, the Terminal fallback) is used as given; the app's default is the in-app terminal.
  if (launch === session.launch && await inApp(storage)) {
    const [started] = await session.launchInApp(storage, [jobAddress(url)], {claude: binary(), open: openForm, details: details ? {[jobAddress(url)]: details} : {}});
    return {ok: true, session: started};
  }
  await launch(storage, [jobAddress(url)], {claude: binary(), open: openForm});
  return {ok: true};
}

// A session that isn't running (the app was closed and reopened): Claude again, in its conversation.
export async function resumeSession(storage, id, binary = claudeBinary) {
  const ready = claudeReady(storage, binary);
  if (!ready.ok) return ready;
  return session.resumeInApp(storage, id, {claude: binary()});
}

// The list read sends the best rows only (pipeline.jobs, 200 by default); a job ticked after "Show more" lies past them (Gitar on #4517).
const WIDE_READ = 5000;

/** list: reads the jobs ({jobs}); jobCodes: the codes ticked in the Jobs list (owner, 7 Dec 2026), or nothing for the best matches.
 * -> a reader of only those jobs (one wider read when a ticked job is past the first rows; refused in words when none is left), or `list` itself. */
export function onlyThese(list, jobCodes) {
  if (!Array.isArray(jobCodes) || !jobCodes.length) return list;
  const wanted = new Set(jobCodes.map(String));
  const keep = read => ({...read, jobs: read.jobs.filter(job => wanted.has(String(job.code)))});
  return async (storage, limit, ...rest) => {
    let found = keep(await list(storage, limit, ...rest));
    if (found.jobs.length < wanted.size) found = keep(await list(storage, WIDE_READ, ...rest));
    if (!found.jobs.length) throw new Error('The jobs you picked are no longer in your list.');
    return found;
  };
}

/** The batch's answer when no job can start: why, with each job's outcome when some were tried; with none tried and jobs already applying, says so. */
function noneChosen(outcomes, why, jobs, eligibility, applying = 0, waiting = 0) {
  if (!outcomes.length && (applying || waiting)) return allLeft(applying, waiting);
  if (!outcomes.length) return {ok: false, error: why || nothingStarted(jobs, eligibility)};
  return {ok: false, error: why || 'No applications were started. Review the outcomes for each job.', outcomes};
}

/**
 * Fewer new jobs than asked: jobs already Applying whose hidden-browser run ended with no answer are released, best first and only as many as needed, and start afresh
 * (review of #4824: before, such a job was picked and released; with Applying left out it would stay there for good). -> {chosen, applying: the jobs left still applying, waiting: those waiting for the person}.
 */
async function withEndedRuns(chosen, jobs, n, release, eligibility, signal) {
  const waiting = jobs.filter(job => startable(job, eligibility) && !fresh(job) && job.kit).sort(best), more = [];
  for (const job of waiting) {
    if (chosen.length + more.length >= n || signal?.aborted) break;   // a stopped batch releases nothing: it queues and opens nothing (review of #4824)
    if (await release(jobAddress(job.url)).catch(() => false)) more.push(job);
  }
  const all = [...chosen, ...more];
  const left = all.length < n ? jobs.filter(job => startable(job, eligibility) && !fresh(job) && !more.includes(job)) : [];
  const held = left.filter(waitsForYou).length;
  return {chosen: all, applying: left.length - held, waiting: held};
}

// `prepare` gets a missing kit ready through Apply readiness (the app's step, one job at a time): with it, a batch with fewer than N ready jobs drafts the rest first.
// mode 'background' (Background or Full automation, applyMode 'fill'/'auto'): the chosen jobs go to `enqueue` (the hidden browser's queue, lib/background-apply-controller.js).
export async function start(storage, {n, mode, applyMode, jobCodes}, open = openBrowser, list = pipeline.jobs, launch = session.launch, next = nextWithKits, prepare = null, report = () => {}, {signal = null, focus = openFormTab, enqueue = null, tailor = null, admit = null, release = job => backgroundApplyFor(storage).releaseEnded(job), move = refuseMove, shown = null} = {}) {
  n = Math.max(1, Math.min(10, Number(n) || 1));
  list = onlyThese(list, jobCodes);   // Apply to jobs… from the Jobs list's selection: only the ticked jobs (every read of the list, the redraft loop's too)
  // Why (2026-11-07, owner): one batch uses one saved eligibility choice across selection, drafting, and the reread after drafting.
  const eligibility = {allowIneligible: applyOf(storage.settings?.()).allowIneligible};
  if (mode === 'agents') return startAgents(storage, n, {list, launch, next, prepare, report, eligibility});
  let jobs = shown?.({jobCodes, n, pick: read => pick(read, n, eligibility)}) || (await list(storage)).jobs;   // the list on screen when it holds every job asked for (lib/shown-list.js), else the store's
  let chosen = pick(jobs, n, eligibility);
  // Why (18 Dec 2026, QA #03): check real candidates for room before drafting kits or tailoring CVs; enqueue checks again with those actually going to the browser.
  const admission = await admit?.([...chosen, ...(prepare ? pickMissing(jobs, n - chosen.length, eligibility) : [])]);
  if (admission?.ok === false) return admission;
  let drafted = 0, why = '', outcomes = [];
  const codes = new Map(jobs.map(job => [job.url, job.code]));
  const tried = new Set(), refused = new Set();   // refused: jobs whose kit the engine marked not eligible; the re-read may not show it yet, so it never decides the pick (Gitar, #3595)
  // Why (8 Nov 2026, owner: 3 jobs drafted, all marked not eligible, nothing started): a kit's eligibility shows only after it is drafted, so the batch keeps drafting the next missing jobs until N can start, none are left, the extra-attempt cap is reached, or the batch was stopped (by the person or by the AI, 16 Dec 2026).
  while (prepare && !signal?.aborted && chosen.length < n && outcomes.length < n + EXTRA_DRAFTS) {
    const result = await draftMissing(jobs.filter(job => !tried.has(job.code)), n - chosen.length, prepare, report, {...eligibility, signal, maxAttempts: n + EXTRA_DRAFTS - outcomes.length, skipped: outcomes.filter(item => item.status === 'ineligible').length});
    if (!result.outcomes.length) break;
    result.codes.forEach(code => tried.add(code));
    result.outcomes.forEach((item, at) => { if (item.status === 'ineligible') refused.add(result.codes[at]); });
    drafted += result.done;
    why ||= result.why;
    outcomes.push(...result.outcomes);
    if (!result.done) break;   // nothing drafted: asking again would only repeat the failure
    readsChanged();   // the kit was written by the engine, not an app write: a list read already running may not hold it
    ({jobs} = await list(storage));
    jobs.forEach(job => codes.set(job.url, job.code));
    chosen = pick(jobs.filter(job => !refused.has(job.code)), n, eligibility);
  }
  if (outcomes.length) outcomes = settleDrafted(outcomes, codes, jobs, chosen, eligibility);
  let applying, waiting;
  ({chosen, applying, waiting} = await withEndedRuns(chosen, jobs, n, release, eligibility, signal));   // fewer new jobs than asked: ended runs start afresh; the rest is said
  if (!chosen.length) return noneChosen(outcomes, why, jobs, eligibility, applying, waiting);
  ({chosen, outcomes} = await tailorFirst({chosen, outcomes}, tailor, report));
  // Why (16 Dec 2026, owner: the batch in the background, with Stop): a stopped batch queues and opens nothing; what was prepared stays prepared.
  if (signal?.aborted) return {ok: false, stopped: true, error: 'Stopped', outcomes};
  if (!chosen.length) return {ok: false, error: outcomes.at(-1).reason, outcomes};
  // Why (2026-10-28, Background apply B; 7 Nov 2026, #3424): hidden-browser mode never falls through to visible Chrome; its queue carries this batch’s captured eligibility choice and its outcomes join kit-preparation results for the dialog.
  if (mode === 'background') {
    const result = enqueue ? await enqueue(chosen, applyMode, eligibility) : {ok: false, error: 'Background applying is not available in this version.'};
    const queued = result.outcomes || [], queuedUrls = new Set(queued.map(item => item.url));
    const combined = [...queued, ...outcomes.filter(item => !queuedUrls.has(item.url))];
    return {...result, ...applyingNote(chosen, applying, waiting), ...(combined.length ? {outcomes: combined} : {})};
  }
  const result = await openBatchInChrome(chosen, drafted, {open, focus, release, move});
  // Why (#3617, 12 Nov 2026): with a drafted job the dialog counts only outcomes, so a job that already had a kit and got a tab needs its row too (the background branch lists every chosen job the same way); with none drafted the batch closes to its toast as before.
  const opened = new Set(chosen.map(job => job.url));
  if (outcomes.length) {
    const listed = new Set(outcomes.map(item => item.url));
    outcomes = [...outcomes.map(item => item.status === 'prepared' && opened.has(item.url) ? {...item, ...chromeStatus(result, item.url)} : item), ...chosen.filter(job => !listed.has(job.url)).map(job => chromeRow(job, result))];
  }
  return outcomes.length ? {...result, outcomes} : result;
}

/**
 * Opens the "In Chrome · you submit" jobs of a checked Full automation batch (spec 2026-11-07-full-automation-check-first) through the same opener as a Standard batch: a form session and a tab per job, the person submits.
 * Takes the store and the jobs ({url, title, company, ...}); returns the Chrome answer with one outcome per job ('started', or 'not-started' with the reason). Nothing opens for an empty list.
 */
export async function openInChrome(storage, jobs, {open = openBrowser, focus = openFormTab, release = job => backgroundApplyFor(storage).releaseEnded(job), move = refuseMove} = {}) {
  if (!jobs.length) return {ok: true, outcomes: []};
  const result = await openBatchInChrome(jobs, 0, {open, focus, release, move});
  return {...result, outcomes: jobs.map(job => chromeRow(job, result))};
}

/** A Chrome open's answer as one job's status: 'started', or 'not-started' with the reason Chrome could not open. */
const chromeStatus = (result, url) => result.refused?.has(url) ? {status: 'not-started', reason: result.refused.get(url).error} : result.ok ? {status: 'started', reason: '', session: result.sessionsByUrl[url]} : {status: 'not-started', reason: result.error};
const chromeRow = (job, result) => ({url: job.url, title: job.title || '', company: job.company || '', ...chromeStatus(result, job.url)});

/** The Apply-to-N batch in Chrome: a form session per job, then one launch with a tab for each job whose tab is not open yet. -> the start() answer. */
async function openBatchInChrome(all, drafted, {open, focus, release, move}) {
  const refused = await clearRuns(all.map(job => job.url), {term: terminals, release, move}), chosen = all.filter(job => !refused.has(job.url));
  if (!chosen.length) return {ok: false, error: [...refused.values()][0].error, refused};
  // The marker tells the extension to fill each tab by itself as it loads, all tabs in parallel. Each job gets its own form session first, so each tab carries its id.
  const owners = chosen.map(job => terminals.startForm({id: crypto.randomUUID().slice(0, 8), url: jobAddress(job.url), title: job.title || '', company: job.company || '',
    location: job.location || '', workMode: job.workMode || ''}));
  const toOpen = chosen.map((job, index) => [job, owners[index]]).filter(([, owner]) => !reuseOpenTab(owner.id, focus, appLog));   // a job whose tab is open keeps it
  const chrome = toOpen.length ? chromeCommand(toOpen.map(([job, owner]) => sessionTabUrl(job.url, owner.id)), process.platform, process.env, fs.existsSync, extensionBrowser()) : [];
  if (!chrome) { toOpen.forEach(([, owner]) => terminals.remove(owner.id)); return {ok: false, error: NO_CHROME}; }   // no tab will carry these sessions' ids (applyOne does the same); a reused tab keeps its session
  if (toOpen.length) open(...chrome, {detached: true, stdio: 'ignore'}).unref();
  return {ok: true, ...(refused.size ? {refused} : {}), jobs: chosen.map(job => `${job.title} · ${job.company}`), sessionsByUrl: Object.fromEntries(chosen.map((job, index) => [job.url, owners[index].id])),
    message: `${drafted ? `Prepared ${drafted} application${drafted === 1 ? '' : 's'} first. ` : ''}Opened ${chosen.length} job(s) in Chrome; each fills itself in a few seconds. Review every tab and submit yourself. ` +
      '(If a form sits behind an "Apply" button, open it and click ✈️ → Fill with AI.)'};
}

/** The Apply-to-N batch with Claude sessions: drafts missing kits first, then starts one session per job in the app or a window. -> the start() answer. */
async function startAgents(storage, n, {list, launch, next, prepare, report, eligibility}) {
  const ready = claudeReady(storage);
  if (!ready.ok) return ready;
  let urls = await next(storage, n, undefined, eligibility);
  let drafted = 0, why = '';
  if (urls.length < n && prepare) {
    const result = await draftMissing((await list(storage)).jobs, n - urls.length, prepare, report, eligibility);
    drafted = result.done;
    why = result.why;
    if (drafted) urls = await next(storage, n, undefined, eligibility);
  }
  if (!urls.length) return {ok: false, error: why || nothingStarted((await list(storage)).jobs, eligibility)};
  const here = launch === session.launch && await inApp(storage);
  (here ? session.launchInApp(storage, urls, {claude: claudeBinary(), open: openForm, details: urls.details || {}}) : launch(storage, urls, {claude: claudeBinary(), open: openForm})).catch(() => {});
  n = urls.length;
  const first = drafted ? `Prepared ${drafted} application${drafted === 1 ? '' : 's'} first. ` : '';
  return {ok: true, inApp: here, sessions: n, message: first + (here
    ? `Starting ${n} Claude session(s) in the app, a few seconds apart. Each shows in Application sessions at the bottom; you're notified when one needs you. It stops before Submit for your review.`
    : `Starting ${n} Claude session(s), one window per job. Each reads sign-up emails itself, asks you in its window for a CAPTCHA, and stops before Submit for your review.`)};
}
