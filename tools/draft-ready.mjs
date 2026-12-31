// Marks an open draft ready when it is READY and nobody's watcher did it: the fallback for a session whose tools/ship-watch.sh died.
// Why (24 Dec 2026, owner, asked via coordinator 27: "New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved. So whatever isn't a draft is
//   ready for you to merge" → "Yes, all three (Recommended)"; 27: "A session whose watcher has died: its PR would stay a draft although it is ready, and the owner would never see it"): the label
//   sweep (.github/workflows/ready-sweep.yml: one job on main's code, a push to main and every 5 minutes, for the four repos) runs this; `hold <n>` answers tools/ship-watch.sh. It mirrors ship-watch.sh's READY, stricter where a read is missing: "All checks passed" green on the head,
//   no conflict, Claude's newest review approves THIS head with no notes to fix, no open Codex finding (a Codex review that failed, is missing or runs holds nothing), never the AI fixer's draft or a DONT MERGE title.
// Guard: desktop/test/guards/release/draft-ready.test.js.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const CONTEXT = 'All checks passed';   // tools/pr-verdict.py CONTEXT
const REVIEWERS = ['jobadabra-review', 'github-actions'];
const CLAUDE_OK = /^Claude: approved( · [0-9]+ small notes? later)?$/;

/** The reason a draft stays a draft, or '' when it may be marked ready. `pr`: {draft, title, labels: [names], headRef, head, user, mergeable, verdict, reviews: [{login, body, submittedAt}]}. */
// Why (31 Dec 2026, the owner, told to the coordinating session: the "Ready for review" click has no value and is only an extra manual step): Codex's limit stayed used up past the end date that had excused it, so every
//   green, approved PR stayed a draft. Only a finished Codex review with open findings holds; failed, missing and still running never do. The same rule as tools/ship-watch.sh.
export function holdOf(pr) {
  const labels = pr.labels || [];
  const claude = labels.filter(name => name.startsWith('Claude: '));
  const codex = labels.filter(name => name.startsWith('Codex: '));
  const ours = (pr.reviews || []).filter(r => REVIEWERS.includes(String(r.login || '').replace(/\[bot\]$/, '')) && /<!-- claude-review sha=[0-9a-f]{40}/.test(r.body || ''));
  const newest = ours.sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt))).at(-1);
  if (!pr.draft) return 'not a draft';
  if (/DONT MERGE/.test(pr.title || '') || labels.includes('ai-fixer') || (pr.headRef || '').startsWith('fixer/')) return 'held by a person or the AI fixer';
  if (pr.user === 'Bot') return 'a bot\'s draft (the fixers open normal PRs or the AI fixer\'s own drafts)';
  if (pr.verdict !== 'success') return 'All checks passed is not green on the head';
  if (pr.mergeable !== 'clean' && pr.mergeable !== 'draft' && pr.mergeable !== 'has_hooks') return `merge state ${pr.mergeable || 'unknown'}`;
  if (!(claude.length === 1 && CLAUDE_OK.test(claude[0]))) return 'Claude has not approved';
  if (!newest || !(newest.body || '').includes(`claude-review sha=${pr.head}`) || !/^\*\*Claude review: ✅ Approve\*\*/.test(newest.body || '')) return 'Claude\'s newest review is not an approval of this head';
  if (codex.includes('Codex: findings')) return 'Codex: findings';
  if (labels.includes('Working on PR comments')) return 'a session is working on its comments';
  return '';
}

const gh = (...args) => execFileSync('python3', [fileURLToPath(new URL('./gh_retry.py', import.meta.url)), ...args], {encoding: 'utf8'});
const json = path => JSON.parse(gh('api', path));

/** Reads one open draft into holdOf's shape. `api`: path -> parsed JSON (the REST answer). "All checks passed" is a commit status that tools/pr-verdict.py writes
 *  (context CONTEXT, since 26 Oct 2026); the combined status lists the newest one per context. Where no status says (jobadabra-web), the check run of that name. */
export function readDraft(repo, pull, api = json) {
  const full = api(`repos/${repo}/pulls/${pull.number}`);
  const status = (api(`repos/${repo}/commits/${pull.head.sha}/status?per_page=100`).statuses || []).find(s => s.context === CONTEXT);
  // jobadabra-web's verdict is a check run of that name, not a status: read it there when no status says (owner via 27, 24 Dec 2026: "read both shapes").
  const run = status ? null : (api(`repos/${repo}/commits/${pull.head.sha}/check-runs?check_name=${encodeURIComponent(CONTEXT)}`).check_runs || [])[0];
  const verdict = status || (run && {state: run.status === 'completed' ? run.conclusion : 'pending'});
  const reviews = api(`repos/${repo}/pulls/${pull.number}/reviews?per_page=100`).map(r => ({login: r.user?.login, body: r.body, submittedAt: r.submitted_at}));
  return {draft: pull.draft, title: pull.title, labels: (pull.labels || []).map(l => l.name), headRef: pull.head.ref, head: pull.head.sha, user: pull.user?.type,
    mergeable: full.mergeable_state, verdict: verdict?.state || 'pending', reviews};
}

/** One flip. A refused one is a warning that names the PR, never a red sweep: the PR stays a draft and the next tick tries again. `run`: execFileSync, or a test's stand-in. */
export function markReady(repo, pull, env, run = execFileSync, out = console.log) {
  try {
    run('gh', ['pr', 'ready', String(pull.number), '-R', repo], {stdio: 'inherit', env});
    out(`${repo} #${pull.number}: READY on ${pull.head.sha.slice(0, 7)}, marked ready (its watcher did not)`);
  } catch (error) { out(`::warning::${repo} #${pull.number}: ready by the rule, but GitHub refused to mark it ready: ${String(error.message || error).split('\n')[0]}`); }
}

/** Marks every READY draft ready in each repo of `repos`. Reads use GH_TOKEN (the repos are public); the flip uses GH_FLIP_TOKEN, the CI app's token, since GitHub refuses
 *  markPullRequestReadyForReview to the Actions token ("Resource not accessible by integration", run 51588698334, 24 Dec 2026). A refused read is listed with its repo, the others still go and the
 *  exit code is then 1, so the sweep's job turns red. A refused flip only warns (markReady). */
function sweep(repos = (process.env.SWEEP_REPOS || process.env.GITHUB_REPOSITORY || '').split(/[\s,]+/).filter(Boolean)) {
  let failed = 0;
  const flip = process.env.GH_FLIP_TOKEN ? {...process.env, GH_TOKEN: process.env.GH_FLIP_TOKEN} : process.env;
  for (const repo of repos) {
    let drafts = [];
    try { drafts = json(`repos/${repo}/pulls?state=open&per_page=100`).filter(pull => pull.draft); } catch (error) { failed += 1; console.log(`::error::${repo}: the open PRs were not read: ${String(error.message || error).split('\n')[0]}`); }
    for (const pull of drafts) {
      try {
        const hold = holdOf(readDraft(repo, pull));
        if (hold) { console.log(`${repo} #${pull.number}: stays a draft (${hold})`); continue; }
        markReady(repo, pull, flip);
      } catch (error) { failed += 1; console.log(`::error::${repo} #${pull.number}: the sweep failed: ${String(error.message || error).split('\n')[0]}`); }
    }
  }
  if (failed) process.exitCode = 1;
}

/** `hold <n>`: the READY rule for one PR, draft or not: "ready", or why it is held. tools/ship-watch.sh asks origin/main's copy, so a rule change reaches running watchers. */
function holdOne(repo, number) {
  const pull = json(`repos/${repo}/pulls/${number}`);
  const hold = holdOf({...readDraft(repo, pull), draft: true});
  console.log(hold || 'ready');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'hold') holdOne(process.env.GITHUB_REPOSITORY, process.argv[3]);
  else sweep();
}
