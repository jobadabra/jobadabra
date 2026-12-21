// Tells the owner on Telegram when a release ends WITHOUT reaching testers or stable: a build failed, the E2E gate went red or did not run, a lane check failed, or a promotion to stable failed.
//   node release-failed-alert.mjs beta <version> [--gate true]     (the beta's last job; NEEDS = toJSON(needs) in the environment, not argv: it can be large; GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID, SELFHEAL_PUBLISH_KEY, CI_ALERTS_TELEGRAM_* from the runner)
//   node release-failed-alert.mjs stable <version> --step "Promote to stable"                       (a promotion or store step that failed)
// Why (5 Nov 2026, owner: "I didn't get any notification. I should have"; beta 0.9.12, run 42056409953): release-alert.mjs only speaks when a lane was OFFERED, so a build that failed in both lanes was silent
// (9 of the last 28 betas failed; a beta started by hand had no alert path at all). This is the other half: the same sender (ci-alert.mjs send, switchboard event `release-failed`, old CI-alerts bot as fallback).
// A lane that WAS offered is not told here: release-alert.mjs names who got the beta and why the other platform did not (missedWhy below). A cancelled run says it was cancelled, plainly (cancelledRun). A failed alert never fails the release.
// Job: report health
import path from 'node:path';
import {card} from './lib/tg-card.mjs';
import {send, failedJobLinks} from './ci-alert.mjs';

const EVENT = 'release-failed';
// Per lane, the stages of the beta in order; the first that is not green is where the lane stopped (the later ones were skipped because of it).
const LANES = [
  {lane: 'Mac', stages: [['build', 'Build'], ['test-mac', 'E2E gate'], ['release-mac', 'Lane check'], ['release-mac-offer', 'Offer']]},
  {lane: 'Windows', stages: [['windows', 'Build'], ['test-windows', 'E2E gate'], ['release-windows', 'Lane check'], ['release-windows-offer', 'Offer']]},
];
// A hot beta (tools/beta-release.sh --hot) has no tests of its own: each platform is built, then offered.
const HOT_LANES = [{lane: 'Mac', stages: [['build', 'Build'], ['hot-mac', 'Offer']]}, {lane: 'Windows', stages: [['windows', 'Build'], ['hot-windows', 'Offer']]}];
const isHot = needs => needs?.changes?.outputs?.hot === 'true';
const resultOf = (needs, job) => needs?.[job]?.result || 'skipped';

/** The lanes of a beta that did not reach testers -> [{lane, step, result}]; `gate` false (a build only) looks at the build alone. */
export function failedLanes(needs, {gate = true} = {}) {
  const out = [];
  for (const {lane, stages} of isHot(needs) ? HOT_LANES : LANES) {
    const stopped = stages.slice(0, gate || isHot(needs) ? stages.length : 1).find(([job]) => resultOf(needs, job) !== 'success');
    if (stopped) out.push({lane, step: stopped[1], result: resultOf(needs, stopped[0])});
  }
  return out;
}

// A stage as the owner reads it in "Windows did not get it: …" (release-alert.mjs).
const STOPPED = {Build: 'its build', 'E2E gate': 'its tests', 'Lane check': 'its release check', Offer: 'the last step, offering it to testers,'};
/** Why one platform missed a beta the other got, in plain words ("its tests failed"); '' when the run's jobs were not handed in. */
export function missedWhy(needs, lane, {gate = true} = {}) {
  if (!Object.keys(needs || {}).length) return '';
  const stop = failedLanes(needs, {gate}).find(one => one.lane === lane);
  return stop ? `${STOPPED[stop.step]} ${said(stop.result)}` : '';
}

/** Only the word `true` means the run had an E2E gate: a build-only run leaves the output EMPTY (its plan step is skipped), and empty must not read as gated (code review of 3/4b). */
export const gateOf = value => String(value ?? '').trim() === 'true';

const said = result => (result === 'failure' ? 'failed' : result === 'cancelled' ? 'was cancelled' : 'did not run');

// Why (10 Dec 2026, ea; Engineering channel, betas 0.9.46-0.9.50): a lane names the STAGE it stopped at, so one red Mac + Linux suite read "Windows: Lane check failed" and a red unit test
// read "Mac: E2E gate failed"; the owner could not tell what was red. The run's own failed jobs are named too. A lane job ("Release · …") is a consequence, named only when nothing else is red.
// Only a job that FAILED is red (coordinator 27, 18 Dec 2026, beta 0.9.69, run 50326669295: a run cancelled after its builds listed 18 cancelled jobs as "Red"). A cancelled main's-CI
// job is only the beta's WAITER: "a newer merge replaced it" is said only when main's own build.yml run on that commit was cancelled and a newer one started (Codex review on #4908).
const MAIN_CI = /^Main's CI on (\S+)/;
/** Whether main's own CI on `sha` was cancelled because a newer merge started its CI: true | false (unreadable = false, the reason is then left out). */
export async function replacedOnMain(sha, env = process.env, fetcher = fetch) {
  try {
    const answer = await fetcher(`${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/build.yml/runs?branch=main&per_page=30`,
      {headers: {Authorization: `Bearer ${env.GH_TOKEN || ''}`, Accept: 'application/vnd.github+json'}, signal: AbortSignal.timeout(15000)});
    const runs = (await answer.json())?.workflow_runs;
    if (!answer.ok || !Array.isArray(runs)) return false;
    const own = runs.find(run => String(run.head_sha || '').startsWith(sha));
    return own?.conclusion === 'cancelled' && runs.some(run => run !== own && run.created_at > own.created_at);
  } catch { return false; }
}
/** The run's red jobs, the cause first, its cancelled main's-CI job, and whether the jobs were read: {red: [name], mainCi: {sha, replaced} | null, read}; unreadable = none, read false. */
export async function redJobs(env = process.env, fetcher = fetch) {
  if (!env.GITHUB_RUN_ID || !env.GITHUB_REPOSITORY) return {red: [], mainCi: null, read: false};
  try {
    const jobs = await failedJobLinks(env.GITHUB_RUN_ID, env, fetcher);
    const names = [...new Set(jobs.filter(job => job.conclusion !== 'cancelled').map(job => job.name))];
    const causes = names.filter(name => !/^Release · /.test(name));
    const waiter = jobs.find(job => job.conclusion === 'cancelled' && MAIN_CI.test(job.name));
    const sha = waiter ? waiter.name.match(MAIN_CI)[1] : '';
    return {red: causes.length ? causes : names, mainCi: sha ? {sha, replaced: await replacedOnMain(sha, env, fetcher)} : null, read: true};
  } catch { return {red: [], mainCi: null, read: false}; }
}
const mainCiLine = mainCi => (mainCi ? [`Main's CI on ${mainCi.sha}: cancelled${mainCi.replaced ? ' (a newer merge replaced it)' : ''}`] : []);

/** The Telegram message: what did not ship, where each lane stopped, which jobs were red, the run. */
export function failedMessage({kind, version, lanes, red = [], mainCi = null, env = process.env}) {
  const server = env.GITHUB_SERVER_URL || 'https://github.com', repo = env.GITHUB_REPOSITORY || '';
  const run = env.GITHUB_RUN_ID && repo ? `${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : '';
  const word = kind === 'stable' ? 'Stable' : 'Beta';
  return card({level: 'red', headline: `${word} ${version} did not ship`, why: lanes.map(({lane, step, result}) => ({icon: '✗', text: `${lane}: ${step} ${said(result)}`})), whyTitle: 'Where it stopped',
    facts: [...(red.length ? [`🔴 Red: ${red.slice(0, 3).join(', ')}${red.length > 3 ? ` and ${red.length - 3} more` : ''}`] : []), ...mainCiLine(mainCi)], verdict: {ok: false, text: kind === 'stable' ? 'It was not promoted to stable.' : 'No lane was offered to beta testers.'}, link: run ? {text: 'Open the run', url: run} : null});
}

/**
 * Whether the RUN was cancelled (by hand, or replaced by a newer run), not a job that failed: its first job ("Anything new?", `changes`) was cancelled and no job failed.
 * Why (coordinator 27, 18 Dec 2026, run 50284693090): the clean-up job of a cancelled beta still ran the alert step (`!cancelled()` held there), and the cancelled jobs read as red.
 * A single job that timed out leaves `changes` green, so a hang is still told as "was cancelled" where it stopped.
 */
export const cancelledRun = needs => resultOf(needs, 'changes') === 'cancelled' && !Object.values(needs || {}).some(job => job?.result === 'failure');

/** The plain message of a cancelled run: no red, no list; the run link. */
export function cancelledMessage({kind, version, mainCi = null, env = process.env}) {
  const server = env.GITHUB_SERVER_URL || 'https://github.com', repo = env.GITHUB_REPOSITORY || '';
  const run = env.GITHUB_RUN_ID && repo ? `${server}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : '';
  return card({level: 'grey', headline: `${kind === 'stable' ? 'Stable' : 'Beta'} ${version} was cancelled`, facts: mainCiLine(mainCi), verdict: {ok: true, text: 'Cancelled before it finished: nothing failed, nothing was offered.'},
    link: run ? {text: 'Open the run', url: run} : null});
}

/** Decides and sends; returns the line to print. Never throws, never prints a token. */
export async function alertReleaseFailed({kind = 'beta', version, needs = {}, lanes = null, gate = true, env = process.env, fetcher = fetch}) {
  try {
    const stopped = lanes || failedLanes(needs, {gate});
    const offered = !lanes && (isHot(needs) ? HOT_LANES : LANES).some(({stages}) => resultOf(needs, stages.at(-1)[0]) === 'success');
    // A cancelled RUN can still get here (its clean-up job runs this step): it is said plainly (cancelledRun). A job that timed out may read `cancelled` and is told as "was cancelled" where it stopped (code review of 3/4b: a hang must not be silent).
    if (!version || !stopped.length || offered) return 'release-failed-alert: nothing to tell (a lane was offered, or nothing failed)';
    if (!lanes && cancelledRun(needs)) return await send(cancelledMessage({kind, version, env}), env, fetcher, {event: EVENT, state: `${kind}:${version}`});
    const {red, mainCi, read} = lanes ? {red: [], mainCi: null, read: false} : await redJobs(env, fetcher);
    // A run cancelled after its first job (the next beta replaced it): every unfinished job reads cancelled, none failed. Said plainly, as cancelledRun is; only when the jobs were READ
    // (Claude review on #4908: an unreadable list proves no job failed, so it stays "did not ship").
    const quiet = !lanes && read && !red.length && !Object.values(needs || {}).some(job => job?.result === 'failure') && stopped.every(({result}) => result === 'cancelled');
    const message = quiet ? cancelledMessage({kind, version, mainCi, env}) : failedMessage({kind, version, lanes: stopped, red, mainCi, env});
    return await send(message, env, fetcher, {event: EVENT, state: `${kind}:${version}`});
  } catch (error) { return `release-failed-alert: not sent (${String(error?.name || 'error')})`; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [kind, version, ...rest] = process.argv.slice(2);
  const flag = name => { const at = rest.indexOf(name); return at >= 0 ? rest[at + 1] : undefined; };
  const needs = JSON.parse(flag('--needs') || process.env.NEEDS || '{}');
  const step = flag('--step');
  console.log(await alertReleaseFailed({kind, version: String(version || '').replace(/^desktop-v/, ''), needs, gate: gateOf(flag('--gate') ?? process.env.GATE),
    lanes: step ? [{lane: 'Stable', step, result: 'failure'}] : null}));
}
