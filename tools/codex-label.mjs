// Keep a single Codex label per PR using only the GitHub connector's code-review summary.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const colors = {
  'not reviewed': 'cfd3d7', 'not re-reviewed': 'cfd3d7', reviewing: '0969da',
  'no findings': '238636', findings: 'e36209', resolved: '1f883d', failed: 'b60205', unknown: 'cfd3d7',
};

// Why (18 Dec 2026, #4881): the bot edits this marker in place. Reactions and the separate security review carry no code verdict.
function stateOf(comments, head) {
  const summary = [...comments].reverse().find(c => c.user?.login === 'chatgpt-codex-connector[bot]' && c.body.includes('<!-- codex-review-state:'));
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

const retry = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [retry, ...args], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});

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
    for (const label of have) if (label !== wanted) run('api', '-X', 'DELETE', issue + '/labels/' + encodeURIComponent(label));
  }
  throw new Error('Codex labels still changing on #' + pr);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY, target = process.argv[2];
  const numbers = target === 'all' ? JSON.parse(gh('api', 'repos/' + repo + '/pulls?state=open&per_page=100', '--paginate', '--slurp')).flat().map(p => p.number) : [target];
  for (const n of numbers) {
    if (!/^\d+$/.test(n)) throw new Error('Expected PR number or all');
    sync(repo, n);
  }
}
