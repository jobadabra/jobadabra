// Marks an open draft ready when it is READY and nobody's watcher did it: the fallback for a session whose tools/ship-watch.sh died.
// Why (24 Dec 2026, owner, asked via coordinator 27: "New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved. So whatever isn't a draft is
//   ready for you to merge" → "Yes, all three (Recommended)"; 27: "A session whose watcher has died: its PR would stay a draft although it is ready, and the owner would never see it"): the label
//   sweep (pr-labels-shared.yml, on a push to main and the ten-minute tick) runs this. It mirrors ship-watch.sh's READY, stricter where a read is missing: "All checks passed" green on the head,
//   no conflict, Claude's newest review approves THIS head with no notes to fix, Codex no findings or resolved (or no Codex label), never the AI fixer's draft or a DONT MERGE title.
// Guard: desktop/test/guards/release/draft-ready.test.js.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const CONTEXT = 'All checks passed';   // tools/pr-verdict.py CONTEXT
const REVIEWERS = ['jobadabra-review', 'github-actions'];
const CLAUDE_OK = /^Claude: approved( · [0-9]+ small notes? later)?$/;

/** The reason a draft stays a draft, or '' when it may be marked ready. `pr`: {draft, title, labels: [names], headRef, head, user, mergeable, verdict, reviews: [{login, body, submittedAt}]}. */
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
  if (codex.length && !(codex.length === 1 && ['Codex: no findings', 'Codex: resolved'].includes(codex[0]))) return `Codex: ${codex.join(', ')}`;
  if (labels.includes('Working on PR comments')) return 'a session is working on its comments';
  return '';
}

const gh = (...args) => execFileSync('python3', [fileURLToPath(new URL('./gh_retry.py', import.meta.url)), ...args], {encoding: 'utf8'});
const json = path => JSON.parse(gh('api', path));

/** Reads one open draft into holdOf's shape. `api`: path -> parsed JSON (the REST answer). "All checks passed" is a commit status that tools/pr-verdict.py writes
 *  (context CONTEXT, since 26 Oct 2026), not a check run; the combined status lists the newest one per context. */
export function readDraft(repo, pull, api = json) {
  const full = api(`repos/${repo}/pulls/${pull.number}`);
  const verdict = (api(`repos/${repo}/commits/${pull.head.sha}/status`).statuses || []).find(s => s.context === CONTEXT);
  const reviews = api(`repos/${repo}/pulls/${pull.number}/reviews?per_page=100`).map(r => ({login: r.user?.login, body: r.body, submittedAt: r.submitted_at}));
  return {draft: pull.draft, title: pull.title, labels: (pull.labels || []).map(l => l.name), headRef: pull.head.ref, head: pull.head.sha, user: pull.user?.type,
    mergeable: full.mergeable_state, verdict: verdict?.state || 'pending', reviews};
}

function sweep(repo = process.env.GITHUB_REPOSITORY) {
  const drafts = json(`repos/${repo}/pulls?state=open&per_page=100`).filter(pull => pull.draft);
  for (const pull of drafts) {
    const hold = holdOf(readDraft(repo, pull));
    if (hold) { console.log(`#${pull.number}: stays a draft (${hold})`); continue; }
    execFileSync('gh', ['pr', 'ready', String(pull.number), '-R', repo], {stdio: 'inherit'});
    console.log(`#${pull.number}: READY on ${pull.head.sha.slice(0, 7)}, marked ready (its watcher did not)`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) sweep();
