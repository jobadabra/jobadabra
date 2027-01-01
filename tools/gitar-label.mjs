#!/usr/bin/env node
// Sets the one "Gitar: …" label on a PR from Gitar's verdict, so the PR list shows red / yellow / green without opening the PR.
// Why (owner, 28 Oct 2026): "how can I know from this view if the PR has PR comments, or change requested, or not yet approved? … red 'gitar requested changes', or 'approved with suggestions', or green 'fully approved'".
// Why (28 Oct 2026; measured again 30 Oct 2026): a head often gets no Gitar review (9 of 60 PRs: an unchanged verdict after a push is only a new comment), so only the
// verdict line of its own comment says approved; a verdict older than the head commit is stale and gets no label.
// Design (13 Nov 2026, gl4; owner, asked via AskUserQuestion: "Simplify to one signal (Recommended)": "the label reads only Gitar's check run on the head. Running = 'reviewing'; done = the verdict Gitar wrote
//   after that run started; no run = last verdict + '· not re-reviewed' (or no label). This deletes the merge-walk, the ask-detection and its 15-minute timer instead of adding a case."). The symptom of
//   benchmarks #38 ("reviewing" beside ✅ Approved) came back on #4031 after 10 fix PRs in 10 days (#3191, #3513, #3785, #3790, #3822, #3873, #3890, #4020, #4025, #4032), each adding a second way to decide
//   "did Gitar look at this head": the head's run (reviewing), a walk to the commit before a merge of main (the verdict), a "Gitar review" comment and its timer (reviewing). Two of them disagreed on #4031.
//   One signal: Gitar's check run on the head commit: none | running | completed (startedAt). One owner: wantedLabels(), a pure function of that run, the verdict of Gitar's newest "Code Review" comment (its
//   kind and last edit) and the gray mark. States:
//     run running ......................................... Gitar: reviewing
//     run completed, verdict edited at or after its start .. <verdict> (changes requested | approved with suggestions | approved)
//     no run on the head, or a verdict older than the run .. <last verdict> · not re-reviewed (the same suffix for every verdict; owner, 13 Nov 2026: "Last verdict + not re-reviewed (Recommended)")
//     no verdict on any push ............................... no Gitar label (Gitar has given no answer: its plan may be stopped)
//   A verdict edited AFTER the run completed (Gitar closing a finding when a session replies in a thread, on the same head) stays the head's verdict, shown plain: it is Gitar's judgement of a head it ran on,
//   so the label does not bound the edit by the run's end (Gitar on #4048 offered completedAt + a slack; that would call a genuine "finding closed, now approved" edit "not re-reviewed" and adds a case). The case the
//   owner saw (#4020) is the other one: an edit with NO run on the head.
//   The label only informs: nothing waits for it and nothing asks Gitar (owner, 1 Jan 2027: "Let's add the gitar PR label back"; labels only of #5487, which removed Gitar). No answer from Gitar: no label.
//   "Working on PR comments" is tools/pr-labels.mjs's, and the conflict label tools/conflict-label.mjs's.
//   Trade-off, said plainly: a merge of main into the branch is a new head, so with Gitar's automatic reviews paused it reads "<last verdict> · not re-reviewed" until Gitar runs on it (12 Nov's "keep the
//   verdict" for a merge of main is gone with the walk); sessions rebase instead of merging main in.
//   Moments that run it (the table is in .github/workflows/pr-labels-shared.yml, the one workflow every repo of the org calls; owner, 13 Nov 2026: "One shared workflow"): a push, open or reopen of
//   the PR, Gitar's review or new comment, Gitar's check starting or ending (`head <sha>`: Gitar closes a finding or approves by only EDITING its comment, which starts no event, and its check ends
//   0-2 s after that edit), EVERY push to main (all open PRs), and jobadabra's ten-minute tick (app-core/src/scheduler.js), now only a safety net.
//   Reads are one GraphQL call per PR; a label is written only when it differs (#2516: 151 runs an hour once spent the REST budget).
// Usage (shared workflow .github/workflows/pr-labels-shared.yml): node tools/gitar-label.mjs <pr-number> | all | head <sha>
//   Needs GH_TOKEN and GITHUB_REPOSITORY.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {addLabel} from './pr-labels.mjs';

export const LABELS = {
  changes: {name: 'Gitar: changes requested', color: 'd73a4a', description: 'Gitar blocks this PR until its findings are fixed'},
  suggestions: {name: 'Gitar: approved with suggestions', color: 'fbca04', description: 'Gitar approved; a minor finding is still open'},
  approved: {name: 'Gitar: approved', color: '0e8a16', description: 'Gitar fully approved the current head'},
};
// Gray: Gitar's check run on the head is running (wantedLabels).
export const WAITING = {name: 'Gitar: reviewing', color: '9ca3af', description: 'Gitar is reviewing the newest push: its check is running on it'};
// Why (11 Nov 2026): "reviewing" is true only while Gitar's check RUN on the head is running (an empty check suite exists on every push, so it proves nothing). No "not started" label (owner, 1 Jan 2027: the plan may stop again).
// Why (13 Nov 2026, owner: "Last verdict + not re-reviewed (Recommended)"; web #635 red hidden by "not started", #4026 "approved with suggestions" hidden the same way; Gitar had locked those PRs after the sessions' thread replies, so no re-review could be asked): the last verdict stays visible, with this suffix, until Gitar judges the new push. It replaces 28 Oct's "an old approval never stays green": the suffix says the verdict is old.
export const NOT_RE_REVIEWED = ' · not re-reviewed';
// The same hue as the verdict, lighter, so the PR list still reads red / yellow / green (owner, 28 Oct 2026) and a glance tells current from old.
const LIGHTER = {changes: 'f0a1a8', suggestions: 'fde68a', approved: '86d98d'};
export const OLD_LABELS = Object.fromEntries(Object.entries(LABELS).map(([kind, l]) => [kind, {name: l.name + NOT_RE_REVIEWED, color: LIGHTER[kind], description: `${l.description.replace(/\.$/, '')}; on an earlier push, the newest has no review yet`}]));

/** The verdict kind in Gitar's comment body, or null when it holds no verdict line (e.g. a review in progress). Order matters: "Approved with suggestions" contains "Approved". */
export function verdictKind(body) {
  const line = /<summary><b>Code Review<\/b>\s*<kbd>([^<]*)<\/kbd>/.exec(body || '');
  if (!line) return null;
  const text = line[1];
  if (/changes requested/i.test(text)) return 'changes';
  if (/approved with suggestions/i.test(text)) return 'suggestions';
  if (/approved/i.test(text)) return 'approved';
  return 'changes';   // Why (28 Oct 2026): an unknown Code Review state is not an approval; red is the safe side
}

// Why (3 Nov 2026, owner chose "One retry on GitHub errors"): every gh call goes through tools/gh_retry.py, shared with the release checks: GitHub's own
// 500/502/503/504 gets one more try after ~10 s; a second failure and any other error still throw, so a failure stays red (#2516).
const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8'});

/** Gitar's newest check RUN on the head, `{running, startedAt}`, or null when it has none (REST path: the head's suites, Gitar's by app slug, then its runs). Why (11 Nov 2026, owner: "why the label is not
 * right?"): GitHub queues an empty check SUITE for every installed app on each push, so a Gitar suite exists even when Gitar never starts; only a run proves it started. Matched by the app slug only, as the
 * GraphQL read does (Gitar, #3790); read per suite, so a head with 90 other runs has no 100-run cap. */
export function gitarRunOnHead(repo, sha, run = gh) {
  const suites = JSON.parse(run('api', `repos/${repo}/commits/${sha}/check-suites?per_page=100`)).check_suites.filter(c => /gitar/i.test(c.app?.slug || '') && (c.latest_check_runs_count ?? 0) > 0);
  return newestRun(suites.flatMap(c => JSON.parse(run('api', `repos/${repo}/check-suites/${c.id}/check-runs?per_page=100`)).check_runs.map(r => ({status: r.status.toUpperCase(), startedAt: r.started_at}))));
}

/** The newest of Gitar's check runs on a head, `{running, startedAt}`, or null when there is none. `running` is the NEWEST run's state (a run with no start yet is the newest): an older run left
 * queued or in progress by a superseded ask must not hold the label on "reviewing" beside a completed newer run (Gitar's finding on #4084). */
export function newestRun(runs) {
  const some = runs.filter(Boolean);
  if (!some.length) return null;
  const key = r => r.startedAt || '~';   // no start yet sorts after every date; code units, as localeCompare puts '~' before digits
  const newest = [...some].sort((a, b) => (key(a) > key(b)) - (key(a) < key(b))).at(-1);
  return {running: newest.status !== 'COMPLETED', startedAt: some.map(r => r.startedAt).filter(Boolean).sort().at(-1) || null};
}

/** The labels a PR should hold: at most one Gitar label. `kind`: the verdict of Gitar's newest Code Review comment (or null), `verdictTime` its last edit; `run`: Gitar's check run on the head (`{running, startedAt}` or null). */
export function wantedLabels({kind = null, verdictTime = null, run = null}) {
  const current = !!run && !run.running && !!kind && (run.startedAt == null || Date.parse(verdictTime) >= Date.parse(run.startedAt));   // the verdict Gitar wrote at or after the head's run started
  return [run?.running ? WAITING.name : current ? LABELS[kind].name : kind ? OLD_LABELS[kind].name : null].filter(Boolean);
}

export const ALL = [...Object.values(LABELS), ...Object.values(OLD_LABELS), WAITING];
/** Adds and removes labels until the PR holds exactly `wanted`; -> how many it changed. `run` is the gh call (a test passes a fake). */
export function setLabels(repo, pr, wanted, have, run = gh) {
  let changed = 0;
  for (const l of ALL) {
    if (wanted.includes(l.name) && !have.includes(l.name)) { addLabel(repo, pr, l, run); changed++; }
    else if (!wanted.includes(l.name) && have.includes(l.name)) { run('pr', 'edit', String(pr), '--remove-label', l.name, '-R', repo); changed++; }
  }
  return changed;
}

/** Runs `once` until a fresh read wants no change (at most `max` rounds); -> the rounds run.
 * Why (#2404, Gitar): label runs overlap since no run is cancelled; a run that read a stale verdict and wrote last would leave a stale label. Re-reading
 * after each write makes the last run to finish write the current state. */
export function converge(once, max = 3) {
  let rounds = 0;
  while (rounds < max) { rounds++; if (!once()) break; }
  return rounds;
}

function main(pr) {
  converge(() => syncOnce(pr));
}

/** The open PRs whose head IS `sha` (one REST call, up to 100 PRs a commit belongs to; a failed read stays a red run, as everywhere here, #2516). Why (13 Nov 2026, gl): a Gitar check names its commit; its payload's own PR list is empty on most checks (3 of 40, 5 Nov 2026). */
export function prsOfHead(repo, sha, run = gh) {
  return JSON.parse(run('api', `repos/${repo}/commits/${sha}/pulls?per_page=100`)).filter(p => p.state === 'open' && p.head?.sha === sha).map(p => p.number);
}

/** Labels the PRs a Gitar check ran on; -> their numbers. The label follows the verdict the moment Gitar's check ends, even when the verdict only edited its comment (owner, 13 Nov 2026: jobadabra-benchmarks #38). */
export function syncHead(repo, sha, run = gh) {
  const prs = prsOfHead(repo, sha, run);
  for (const pr of prs) converge(() => syncOnce(pr, repo, run));
  return prs;
}

const PR_QUERY = `query($owner: String!, $name: String!, $pr: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $pr) {
  state headRefOid
  comments(last: 100) { pageInfo { hasPreviousPage } nodes { author { login } body createdAt updatedAt } }
  labels(first: 30) { nodes { name } }
  commits(last: 1) { nodes { commit { checkSuites(first: 100) { nodes { app { slug } checkRuns(last: 100) { nodes { status startedAt } } } } } } }
} } }`;

/** The PR's state, Gitar's newest Code Review comment, Gitar's check run on the head and the labels, from one GraphQL answer; null when Gitar's comment may sit
 * before the 100 newest comments (the caller then reads page by page). Why (29 Oct 2026, api-quota): six REST calls per label run, ~125 runs an hour, were over half
 * of Actions' 1,000-an-hour GITHUB_TOKEN quota; GraphQL is its own bucket and one call. */
export function fromGraphql(data) {
  const pr = data.repository.pullRequest;
  const reviews = pr.comments.nodes.filter(c => c?.author?.login === 'gitar-bot' && /Code Review/.test(c.body));
  if (!reviews.length && pr.comments.pageInfo.hasPreviousPage) return null;
  const commit = pr.commits.nodes.find(Boolean)?.commit;
  // Why (11 Nov 2026, #3817 run 43026926353): GitHub can answer a null node in a list (a suite or event this token may not see); one crashed the label run red. Every list here skips them, and an answer with no commit node reads as no run.
  const suites = (commit?.checkSuites?.nodes || []).filter(Boolean);
  const latest = reviews.sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt)).at(-1);
  const labels = pr.labels.nodes.filter(Boolean).map(l => l.name);
  return {
    state: pr.state.toLowerCase(),
    headSha: pr.headRefOid,
    review: latest ? {body: latest.body, updated_at: latest.updatedAt} : null,
    labels,
    run: newestRun(suites.filter(c => /gitar/i.test(c.app?.slug || '')).flatMap(c => c.checkRuns?.nodes || [])),
  };
}

/** One GraphQL call for everything a label run reads; null when the thread is too long for it. `run` is the gh call (a test passes a fake). */
export function readPr(repo, pr, run = gh) {
  const [owner, name] = repo.split('/');
  return fromGraphql(JSON.parse(run('api', 'graphql', '-f', `query=${PR_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${pr}`)).data);
}

/** The same read page by page over REST: for a thread whose Gitar comment is older than the 100 newest. */
function readPrByRest(repo, pr, info, run) {
  const pages = path => JSON.parse(run('api', path, '--paginate', '--slurp')).flat();
  const comments = pages(`repos/${repo}/issues/${pr}/comments`);
  const reviews = comments.filter(c => c.user?.login === 'gitar-bot[bot]' && /Code Review/.test(c.body));
  const latest = reviews.sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at)).at(-1);
  const labels = pages(`repos/${repo}/issues/${pr}/labels`).map(l => l.name);
  return {state: info.state, headSha: info.head.sha, run: gitarRunOnHead(repo, info.head.sha, run), review: latest ? {body: latest.body, updated_at: latest.updated_at} : null, labels, viaRest: true};
}

const readLive = (repo, pr, run = gh) => readPr(repo, pr, run) || readPrByRest(repo, pr, JSON.parse(run('api', `repos/${repo}/pulls/${pr}`)), run);

/** The read and the labels the PR should hold (exported: the cases play it with a fake gh): from Gitar's check run on the head and the verdict of its newest comment; nothing else. */
export function wantedFor(repo, pr, run = gh) {
  const read = readLive(repo, pr, run);
  if (read.state !== 'open') return {read, wanted: null};
  const kind = read.review ? verdictKind(read.review.body) : null;
  return {read, wanted: wantedLabels({kind, verdictTime: read.review?.updated_at, run: read.run})};
}

/** One read of the verdict, head and labels, then the writes it needs; -> true when it changed a label. */
function syncOnce(pr, repo = process.env.GITHUB_REPOSITORY, run = gh) {
  const {read, wanted} = wantedFor(repo, pr, run);
  if (!wanted) { console.log(`gitar-label: #${pr} is ${read.state}, left as it is`); return false; }
  const changed = setLabels(repo, pr, wanted, read.labels, run);
  console.log(`gitar-label: #${pr} → ${wanted.join(' + ')}`);
  return changed > 0;
}

/** Every open PR, each read and labelled on its own: one that fails does not stop the others, and the run is red at the end (a failure stays visible, #2516). */
function syncAll() {
  const repo = process.env.GITHUB_REPOSITORY;
  const open = JSON.parse(gh('pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number', '-R', repo)).map(pr => pr.number);
  console.log(`gitar-label: ${open.length} open PR(s)`);
  if (open.length === 100) console.log('::warning::gitar-label: 100 open PRs, the list stops there and older ones are not labelled');
  for (const pr of open) {
    try { main(pr); } catch (error) { console.error(`gitar-label: #${pr}: ${error.message}`); process.exitCode = 1; }
  }
}

/** A failure stays red, rate limit or not: a label left wrong in silence is what this design removes (#2516). */
function cli() {
  try {
    if (process.argv[2] === 'all') return syncAll();
    // head <sha>: the PRs a Gitar check ran on (the shared workflow's check_run event).
    if (process.argv[2] === 'head') return console.log(`gitar-label: head ${process.argv[3]} → ${syncHead(process.env.GITHUB_REPOSITORY, process.argv[3]).map(n => `#${n}`).join(' ') || 'no open PR'}`);
    if (!process.argv[2]) throw new Error('gitar-label: no PR number given (usage: <pr-number> | all | head <sha>)');
    main(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) cli();
