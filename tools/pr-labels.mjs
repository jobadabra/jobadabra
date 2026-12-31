#!/usr/bin/env node
// The "Working on PR comments" mark on a PR (READY waits while it is there, tools/ship-watch.sh) and adding any PR label. Kept from the removed Gitar label script (31 Dec 2026, Gitar cancelled).
// Usage, with GH_TOKEN and GITHUB_REPOSITORY:
//   node tools/pr-labels.mjs working <pr>        a session says it has started handling the review comments
//   node tools/pr-labels.mjs pushed <pr> | all   a push ends the mark: removes it from a PR whose head is newer than the mark (.github/workflows/pr-labels-shared.yml)
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const WORKING = {name: 'Working on PR comments', color: '6b7280', description: 'A session is applying the review feedback; a push clears it'};

// Why (3 Nov 2026, owner chose "One retry on GitHub errors"): every gh call goes through tools/gh_retry.py: GitHub's own 500/502/503/504 gets one more try; anything else stays a red run (#2516).
const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8'});
const pages = (run, path) => JSON.parse(run('api', path, '--paginate', '--slurp')).flat();

/** Adds one label; creates it (a REST call) only when GitHub says the repo has no such label yet, then adds it again.
 * Why (30 Oct 2026, #2516): the create ran before every add and was the REST call that met the exhausted budget. Why (run 40981811862): gh says "'<name>' not found" for a label the repo lacks. */
export function addLabel(repo, pr, l, run = gh) {
  const add = () => run('pr', 'edit', String(pr), '--add-label', l.name, '-R', repo);
  try { add(); } catch (error) {
    if (!String(error.message).includes(`'${l.name}' not found`)) throw error;
    run('label', 'create', l.name, '--color', l.color, '--description', l.description, '--force', '-R', repo);
    add();
  }
}

const remove = (repo, pr, run) => run('pr', 'edit', String(pr), '--remove-label', WORKING.name, '-R', repo);

/** The open PR's mark: {open, marked, current}. `current` = the mark was set after the head arrived: the later of its commit date and the first check suite made for it (#2386: a commit made at 10:00 and pushed at 11:00 counts as 11:00). */
export function markOf(repo, pr, run = gh) {
  const info = JSON.parse(run('api', `repos/${repo}/pulls/${pr}`));
  const marked = info.labels.some(l => l.name === WORKING.name);
  if (info.state !== 'open' || !marked) return {open: info.state === 'open', marked, current: false};
  const committed = JSON.parse(run('api', `repos/${repo}/commits/${info.head.sha}`)).commit.committer.date;
  const suite = JSON.parse(run('api', `repos/${repo}/commits/${info.head.sha}/check-suites`)).check_suites.map(c => c.created_at).sort()[0];
  const head = [committed, suite].filter(Boolean).sort().at(-1);
  const since = pages(run, `repos/${repo}/issues/${pr}/events`).filter(e => e.event === 'labeled' && e.label.name === WORKING.name).map(e => e.created_at).sort().at(-1);
  return {open: true, marked, current: !!since && Date.parse(since) >= Date.parse(head)};
}

/** Marks the PR; a mark of an earlier push is set again, so it has a time after this one. */
export function markWorking(repo, pr, run = gh) {
  const mark = markOf(repo, pr, run);
  if (!mark.open || mark.current) return;
  if (mark.marked) remove(repo, pr, run);
  addLabel(repo, pr, WORKING, run);
}

/** Removes a mark that is older than the head; -> true when it did. */
export function clearPushed(repo, pr, run = gh) {
  const mark = markOf(repo, pr, run);
  if (!mark.open || !mark.marked || mark.current) return false;
  remove(repo, pr, run);
  return true;
}

function cli([what, pr]) {
  const repo = process.env.GITHUB_REPOSITORY;
  if (what === 'working' && pr) return markWorking(repo, pr);
  if (what !== 'pushed' || !pr) throw new Error('usage: GITHUB_REPOSITORY=o/r node tools/pr-labels.mjs working <pr> | pushed <pr|all>');
  const prs = pr !== 'all' ? [pr] : JSON.parse(gh('pr', 'list', '--state', 'open', '--label', WORKING.name, '--limit', '100', '--json', 'number', '-R', repo)).map(each => each.number);
  for (const each of prs) {
    try { clearPushed(repo, each); } catch (error) { console.error(`pr-labels: #${each}: ${error.message}`); process.exitCode = 1; }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { cli(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
