// Keep a single Codex label per PR using only the GitHub connector's code-review summary.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compareOwn} from './review-carry.mjs';

const colors = {
  'not reviewed': 'cfd3d7', 'not re-reviewed': 'cfd3d7', reviewing: '0969da',
  'no findings': '238636', findings: 'e36209', resolved: '1f883d', failed: 'b60205', unknown: 'cfd3d7', 'usage limit': 'cfd3d7',
};

/** Our own marker comments, read only from the workflow's account: a clean review carried to a head whose own change is the same, and a reviewed head whose only open notes are low ones. */
export const carriedMark = (head, from) => `<!-- codex-carried: ${head} from=${from} -->`;
/** The marker of a reviewed head whose only open Codex notes are low ones. */
export const laterMark = head => `<!-- codex-later: ${head} -->`;
const said = (comments, mark) => comments.some(c => c.user?.login === 'github-actions[bot]' && (c.body || '').includes(mark));

/** The code review in the newest summary comment: null when there is none, {} when it cannot be read. */
function reviewOf(comments) {
  const summary = [...comments].reverse().find(c => c.user?.login === BOT && c.body.includes('<!-- codex-review-state:'));
  if (!summary) return null;
  try { return JSON.parse(summary.body.match(/<!-- codex-review-state:v1 (.+?) -->/)?.[1]).code_review || null; }
  catch { return {unreadable: true}; }
}

// Why (18 Dec 2026, #4881): the bot edits this marker in place. Reactions and the separate security review carry no code verdict.
// Why (21 Dec 2026, review-carry.mjs): a clean review also stands for a later head with the same own change, as the carried marker says.
function stateOf(comments, head) {
  const review = reviewOf(comments);
  if (review?.unreadable) return 'unknown';
  if (!review?.commit_sha) return 'not reviewed';
  const carried = review.commit_sha !== head && said(comments, carriedMark(head, review.commit_sha));
  if (review.commit_sha !== head && !carried) return 'not re-reviewed';
  if (review.status === 'running') return 'reviewing';
  if (review.status === 'failed') return 'failed';
  if (review.status !== 'completed') return 'unknown';
  const later = carried && said(comments, laterMark(review.commit_sha));
  if (review.has_unresolved_findings === true) return later ? 'resolved' : 'findings';
  if (review.has_any_findings === false) return 'no findings';
  if (review.has_any_findings === true) return review.has_unresolved_findings === false || later ? 'resolved' : 'findings';
  return 'unknown';
}

const LIMIT = /reached your Codex usage limits|Codex usage limits have been reached/i;
/** True when the connector answered with its usage limit for this head: after our ask for it, after a failed review of it (a minute's slack, the two are posted together), or on a PR it never reviewed, after the head was pushed (`pushedAt`). An older notice says nothing. */
function limited(comments, head, pushedAt) {
  const said = list => list.map(c => Date.parse(c.created_at || c.updated_at)).filter(Boolean).sort((a, b) => a - b);
  const notice = said(comments.filter(c => c.user?.login === BOT && LIMIT.test(c.body || ''))).at(-1);
  if (!notice) return false;
  const asked = said(comments.filter(c => c.user?.login !== BOT && (c.body || '').includes(`<!-- codex-ask: ${head} -->`)))[0];
  if (asked) return notice >= asked;
  const summary = [...comments].reverse().find(c => c.user?.login === BOT && (c.body || '').includes('<!-- codex-review-state:'));
  if (!summary) return notice >= Date.parse(pushedAt);   // no push time: NaN, never true
  return reviewOf(comments)?.commit_sha === head && notice >= Date.parse(summary.updated_at || summary.created_at) - 60_000;
}

/** Return the display label for this commit, never an approval or a merge decision.
 * Why (1 Jan 2027, the owner on web #952): the connector's usage limit read as "Codex: failed", which looks like a fault in the PR. */
export function wantedLabel(comments, head, pushedAt) {
  const state = stateOf(comments, head);
  return 'Codex: ' + (['failed', 'unknown', 'not reviewed', 'not re-reviewed'].includes(state) && limited(comments, head, pushedAt) ? 'usage limit' : state);
}

// Ask Codex for a re-review after a push (owner, 18 Dec 2026, asked via AskUserQuestion: "Ask after every push (Recommended)"): its connector reviews a PR by itself only when the PR opens,
// later only when asked, so every push left "Codex: not re-reviewed". Each ask spends the owner's Codex allowance: at most one per head commit, never where Codex reviews by itself.
// Guard: desktop/test/guards/money/codex-review-ask.test.js.
const BOT = 'chatgpt-codex-connector[bot]';
/** The ask, naming its head so a rerun of the same push sees it was made. */
export const ASK = sha => `@codex review\n\n<!-- codex-ask: ${sha} -->`;
/**
 * Whether to ask for `pull`'s head (pushed at `pushedAt`): an open PR not opened by a bot, that Codex reviewed at an OLDER commit (a never-reviewed ready PR is reviewed when it opens; a never-reviewed draft is asked),
 * with no ask for this head yet: neither ours (its marker) nor anyone's "@codex review" since the push. -> boolean. Pure.
 */
export function askFor(pull, comments, pushedAt) {
  if (pull?.state !== 'open' || pull.user?.type === 'Bot' || (pull.draft && (pull.head?.ref || '').startsWith('fixer/'))) return false;
  const head = pull.head?.sha;
  // A draft is asked for its first review too: the connector reviews by itself only a PR that opens ready, and every PR opens as a draft now (owner, 24 Dec 2026). The AI fixer's drafts stay unasked.
  const state = head ? stateOf(comments, head) : '';
  if (state !== 'not re-reviewed' && !(pull.draft && state === 'not reviewed')) return false;
  const since = Date.parse(pushedAt) || 0;
  return !comments.some(c => c.user?.login !== BOT && (c.body || '').includes(`<!-- codex-ask: ${head} -->`)) &&
    !comments.some(c => c.user?.login !== BOT && /@codex\s+review\b/i.test(c.body || '') && Date.parse(c.created_at) >= since);
}

const THREADS = `query($owner: String!, $name: String!, $pr: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $pr) {
  reviewThreads(last: 100) { nodes { isResolved path originalLine comments(first: 1) { nodes { author { login } body } } } } } } }`;
const CODEX = 'chatgpt-codex-connector';   // the same account as BOT, as GraphQL names it

/** True for a review thread Codex opened as P3, its low: `thread` as GraphQL lists it. */
export const isCodexLow = thread => thread?.comments?.nodes?.[0]?.author?.login === CODEX && /!\[P3 Badge\]/.test(thread.comments.nodes[0].body || '');
/** A Codex note's text without its badge and markup, on one line. */
export const codexText = body => String(body || '').replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|\*\*/g, '').replace(/\s+/g, ' ').trim();

/**
 * The open Codex threads when every one of them is a P3; else [].
 * Why (owner, 30 Dec 2026: "Can we implement same thing as for claude, resolving the small notes later on ?", then "yes" to every Codex P3): it holds no PR and is fixed later, as a low Claude note is.
 * P2 and up holds (owner, 21 Dec 2026). It replaces the 21 Dec limit to later reviews about unchanged code. Any doubt is [], so it holds.
 */
export function lowNotes(repo, pr, run) {
  try {
    const [owner, name] = repo.split('/');
    const data = JSON.parse(run('api', 'graphql', '-f', `query=${THREADS}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `pr=${pr}`)).data.repository.pullRequest;
    const open = data.reviewThreads.nodes.filter(t => !t.isResolved && t.comments.nodes[0]?.author?.login === CODEX);
    return open.length && open.every(isCodexLow) ? open : [];
  } catch (error) { console.error(`codex-label: low notes not told, so they hold: ${error.message}`); return []; }
}

/** Lists the low notes "For later" once per head. Their threads stay open: tools/review-notes-later.mjs collects them from there; the marker keeps them from holding. */
function setAside(repo, pr, head, threads, comments, run) {
  if (said(comments, laterMark(head))) return;
  const lines = threads.map(t => `- \`${t.path}:${t.originalLine}\` ${codexText(t.comments.nodes[0].body)}`);
  run('api', `repos/${repo}/issues/${pr}/comments`, '-f', `body=**For later** (low Codex notes; nothing to do before the merge):\n\n${lines.join('\n')}\n\n${laterMark(head)}`);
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
    // The push time is read only when a limit notice is there to be dated.
    const pushed = comments.some(c => c.user?.login === BOT && LIMIT.test(c.body || '')) ? pushTimeOf(JSON.parse(run('api', base + '/commits/' + pull.head.sha + '/check-suites?per_page=100')).check_suites,
      JSON.parse(run('api', base + '/commits/' + pull.head.sha)).commit?.committer?.date) : undefined;
    let wanted = wantedLabel(comments, pull.head.sha, pushed);
    const low = wanted === 'Codex: findings' && reviewOf(comments)?.commit_sha === pull.head.sha ? lowNotes(repo, pr, run) : [];
    if (low.length) { setAside(repo, pr, pull.head.sha, low, comments, run); wanted = 'Codex: resolved'; }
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
  // The same own change as a clean reviewed commit: that review carries over, and no allowance is spent.
  const reviewed = reviewOf(comments)?.commit_sha, clean = ['no findings', 'resolved'].includes(stateOf(comments, reviewed)) || said(comments, laterMark(reviewed));
  const diff = clean ? compareOwn(run, repo, pull.base?.ref || 'main', reviewed, sha) : null;
  if (diff && !diff.changed.length) {
    run('api', base + '/issues/' + pr + '/comments', '-f', `body=Codex's review of \`${reviewed.slice(0, 7)}\` carries over to \`${sha.slice(0, 7)}\`: the PR's own change is the same.\n\n${carriedMark(sha, reviewed)}`);
    console.log('#' + pr, 'Codex review carried over from', reviewed.slice(0, 8));
    return false;
  }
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
