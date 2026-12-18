// Keep a single Codex label per PR using only the GitHub connector's code-review summary.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const colors = {
  'not reviewed': 'cfd3d7', 'not re-reviewed': 'cfd3d7', reviewing: '0969da',
  'no findings': '238636', findings: 'e36209', resolved: '1f883d', failed: 'b60205', unknown: 'cfd3d7',
};

// Why (18 Dec 2026, #4881): the bot edits this marker in place. Reactions and the separate security review carry no code verdict.
function stateOf(comments, head) {
  const summary = [...comments].reverse().find(c => c.user?.login === BOT && c.body.includes('<!-- codex-review-state:'));
  if (!summary) return 'not reviewed';
  let review;
  try { review = JSON.parse(summary.body.match(/<!-- codex-review-state:v1 (.+?) -->/)?.[1]).code_review; }
  catch { return 'unknown'; }
  if (!review?.commit_sha) return 'not reviewed';
  if (review.commit_sha !== head) return 'not re-reviewed';
  if (review.status === 'running') return 'reviewing';
  if (review.status === 'failed') return 'failed';
  if (review.status !== 'completed') return 'unknown';
  if (review.has_unresolved_findings === true) return 'findings';
  if (review.has_any_findings === false) return 'no findings';
  if (review.has_any_findings === true) return review.has_unresolved_findings === false ? 'resolved' : 'findings';
  return 'unknown';
}

/** Return the display label for this commit, never an approval or a merge decision. */
export function wantedLabel(comments, head) {
  return 'Codex: ' + stateOf(comments, head);
}

// Ask Codex for a re-review after a push (owner, 18 Dec 2026, asked via AskUserQuestion: "Ask after every push (Recommended)"): its connector reviews a PR by itself only when the PR opens,
// later only when asked, so every push left "Codex: not re-reviewed". Each ask spends the owner's Codex allowance: at most one per head commit, never where Codex reviews by itself.
// Guard: desktop/test/guards/money/codex-review-ask.test.js.
const BOT = 'chatgpt-codex-connector[bot]';
/** The ask, naming its head so a rerun of the same push sees it was made. */
export const ASK = sha => `@codex review\n\n<!-- codex-ask: ${sha} -->`;
/**
 * Whether to ask for `pull`'s head (pushed at `pushedAt`): an open, ready PR not opened by a bot, that Codex reviewed at an OLDER commit (a never-reviewed PR is reviewed when it opens),
 * with no ask for this head yet: neither ours (its marker) nor anyone's "@codex review" since the push. -> boolean. Pure.
 */
export function askFor(pull, comments, pushedAt) {
  if (pull?.state !== 'open' || pull.draft || pull.user?.type === 'Bot') return false;
  const head = pull.head?.sha;
  if (!head || stateOf(comments, head) !== 'not re-reviewed') return false;
  const since = Date.parse(pushedAt) || 0;
  return !comments.some(c => c.user?.login !== BOT && (c.body || '').includes(`<!-- codex-ask: ${head} -->`)) &&
    !comments.some(c => c.user?.login !== BOT && /@codex\s+review\b/i.test(c.body || '') && Date.parse(c.created_at) >= since);
}

const retry = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [retry, ...args], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});

// A label already gone is removed: a parallel label run took it first (#4926, #4927: "Label does not exist (HTTP 404)" failed the job). Any other error still fails.
const unlabel = (run, path) => {
  try { run('api', '-X', 'DELETE', path); } catch (error) { if (!/HTTP 404|Label does not exist/.test(String(error?.message || '') + String(error?.stderr || ''))) throw error; }
};

/** Re-read after writes so overlapping push and comment events converge on the latest commit. */
export function sync(repo, pr, run = gh) {
  const base = 'repos/' + repo;
  const issue = base + '/issues/' + pr;
  for (let round = 0; round < 4; round++) {
    const pull = JSON.parse(run('api', base + '/pulls/' + pr));
    if (pull.state !== 'open') return;
    const comments = JSON.parse(run('api', issue + '/comments?per_page=100', '--paginate', '--slurp')).flat();
    const wanted = wantedLabel(comments, pull.head.sha);
    const have = pull.labels.map(l => l.name).filter(n => n.startsWith('Codex: '));
    console.log('#' + pr, wanted);
    if (have.length === 1 && have[0] === wanted) return;
    if (!have.includes(wanted)) {
      run('label', 'create', wanted, '--color', colors[wanted.slice(7)], '--force', '-R', repo);
      run('api', issue + '/labels', '-f', 'labels[]=' + wanted);
    }
    for (const label of have) if (label !== wanted) unlabel(run, issue + '/labels/' + encodeURIComponent(label));
  }
  throw new Error('Codex labels still changing on #' + pr);
}

/** When the head was pushed: its first check suite's start (a commit made at 10:00 and pushed at 11:00 is 11:00; Claude review on #4906), else the commit's own date. Pure. */
export function pushTimeOf(suites, commitDate) {
  const first = (suites || []).map(c => c.created_at).filter(Boolean).sort()[0];
  return first || commitDate;
}

/**
 * After a push to PR `pr` whose head is `pushed` (the event's own head): one "@codex review" for it when askFor says so. -> true when it asked.
 * Only while `pushed` is still the PR's head (Codex review on #4906): two quick pushes start two runs at once, and only the newer one asks, so they never both ask for one head.
 */
export function ask(repo, pr, run = gh, pushed = '') {
  const base = 'repos/' + repo, pull = JSON.parse(run('api', base + '/pulls/' + pr));
  if (pushed && pull.head?.sha !== pushed) { console.log('#' + pr, 'no Codex ask: a newer push is the head'); return false; }
  const comments = JSON.parse(run('api', base + '/issues/' + pr + '/comments?per_page=100', '--paginate', '--slurp')).flat();
  const sha = pull.head?.sha, suites = JSON.parse(run('api', base + '/commits/' + sha + '/check-suites?per_page=100')).check_suites;
  const pushedAt = pushTimeOf(suites, JSON.parse(run('api', base + '/commits/' + sha)).commit?.committer?.date);
  if (!askFor(pull, comments, pushedAt)) { console.log('#' + pr, 'no Codex ask'); return false; }
  run('api', base + '/issues/' + pr + '/comments', '-f', 'body=' + ASK(pull.head.sha));
  console.log('#' + pr, 'asked Codex to review', pull.head.sha.slice(0, 8));
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY, target = process.argv[2];
  if (target === 'ask') { if (!/^\d+$/.test(process.argv[3] || '')) throw new Error('Expected: ask <PR number> [head sha]'); ask(repo, process.argv[3], gh, process.argv[4] || ''); process.exit(0); }
  const numbers = target === 'all' ? JSON.parse(gh('api', 'repos/' + repo + '/pulls?state=open&per_page=100', '--paginate', '--slurp')).flat().map(p => p.number) : [target];
  for (const n of numbers) {
    if (!/^\d+$/.test(n)) throw new Error('Expected PR number or all');
    sync(repo, n);
  }
}
