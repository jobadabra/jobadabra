#!/usr/bin/env node
// Decides whether Claude reviews a PR head on CI (gate) and posts its ONE GitHub review of that head (post); the workflows are .github/workflows/claude-review-shared.yml (reusable) and claude-review.yml (jobadabra's caller).
// Why (owner, 13 Nov 2026, asked via AskUserQuestion: "Trial Claude on jobadabra (Recommended)", after "Let's explore alternatives to Gitar" / "Maybe Claude"): Gitar's automatic reviews are used up until 1 Dec and
//   by-hand asks are refused past ~2 in 10 min, so PRs wait 20-40 min for a review. A Claude review of every pushed head (owner, 14 Nov 2026, asked via AskUserQuestion: "On every push, in parallel with CI"), as a real GitHub review, is the trial; Gitar stays on as backup. It is a reviewer, not a required check.
// Design: states of a head: skipped (draft, "DONT MERGE", a fork, closed, already reviewed, cap) | reviewed (ONE review: APPROVE when no high/medium finding, else REQUEST_CHANGES). The decision is
//   decide() below, a pure function; the model only returns findings (structured output), this script alone turns them into the review, so one head never gets two and the verdict is never a model's mood.
//   Counted from GitHub, not from a counter: our reviews carry `<!-- claude-review sha=<head> -->`; the per-day cap counts them over the 100 most recently updated PRs.
//   The rules are everything Gitar reads from the repository to review (docs.gitar.ai/configuration/repository-config, 14 Dec 2026; owner: "Let Claude review copy instructions from Gitar Review"): `.gitar/review/` and `.gitar/instructions/`
//   with their subfolders, and `.gitar/config/approve.md`; CLAUDE.md and AGENTS.md are named in the prompt. Not read: Gitar's dashboard settings (no known API) and `@file` includes (no rule file uses one). They are read from the checked-out BASE branch at run time (never copied into a workflow, never from the PR): what Gitar reviews by, Claude reviews by (owner, 13 Nov 2026: "A+B+D").
//   A later push is reviewed only where the PR's OWN change differs from the last reviewed head's (review-carry.mjs; owner, 21 Dec 2026): the same = the approval carries over without a run, main's commits are never read,
//   and the earlier threads are handed over with their replies. From the second review on, a low finding about unchanged code is written "For later" and opens no thread (owner, 21 Dec 2026: "Don't hold").
//   A part of a big PR (PATHS: "src/ tests/", only asked by hand): on 60 files a run stopped after 15 of its 40 turns and approved with most of src/ unread (14 Dec 2026, #4715), so the diff and the prompt are limited to those paths and the review names them.
//   A part's approval carries PART, not MARK: the label, READY and our older blocks never take it for an approval of the whole PR. A part that asks for changes carries MARK, so it does block; the next whole review lifts it.
// Usage: node tools/claude-review.mjs gate | post   (env in the workflow; outputs to $GITHUB_OUTPUT and $GITHUB_STEP_SUMMARY). Needs GH_TOKEN, GITHUB_REPOSITORY; gate: PR, MODE (auto | manual), ASKED_BY (manual), SHA (auto), PATHS (manual, optional), CLAUDE_REVIEW_DAILY_CAP.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compareOwn, unchangedSince} from './review-carry.mjs';

export const CAP_DEFAULT = 60;
export const MAX_FINDINGS = 5;
// Why (15 Dec 2026, owner: our own GitHub App posts the review): the logins GraphQL reports for a review of ours: the app's, and Actions' for every review before it and wherever the app's key is missing (REST adds "[bot]"). tools/ship-watch.sh holds the same two.
const BOTS = ['jobadabra-review', 'github-actions'];
const MARK = /<!-- claude-review sha=([0-9a-f]{40})(?: findings=(\S*))?(?: paths=(\S+))? -->/;
const PART = /<!-- claude-review-part sha=[0-9a-f]{40} /;   // an approval of some paths only: counted toward the cap, never read as a verdict on the PR
const CARRIED = /<!-- claude-review-carried from=[0-9a-f]{40} -->/;   // an approval carried over without a model run: a verdict like any other, not counted toward the cap
const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});

/** True for a title that holds the PR (the "DONT MERGE" rule, CLAUDE.md "Shipping and PRs"). */
export const isHold = title => /DONT MERGE/i.test(title || '');

/** Our reviews among `reviews` ({author:{login}, submittedAt, body}), oldest first: {sha, at, findings, verdict, part} (part: true when it asked for changes on some paths only; findings: the compact list the review carried, [] when unreadable; verdict: APPROVE | REQUEST_CHANGES, read from the headline). */
export function ourReviews(reviews) {
  return (reviews || []).filter(Boolean).filter(r => BOTS.includes(r.author?.login) && MARK.test(r.body || '')).map(r => {
    const [, sha, packed, paths] = MARK.exec(r.body);
    let findings = [];
    try { findings = packed ? JSON.parse(decodeURIComponent(packed)) : []; } catch { /* a review whose list cannot be read hands none over */ }
    // Fail closed: a headline that is not exactly "✅ Approve" (a truncated or edited body) reads as changes requested, never as an approval.
    return {sha, at: r.submittedAt, findings, verdict: /^\*\*Claude review: ✅ Approve\*\*/.test(r.body) ? 'APPROVE' : 'REQUEST_CHANGES', part: Boolean(paths)};
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The review threads our reviewer opened that are still unresolved: `threads` is GraphQL's list ({isResolved, comments: the first one, with its review's body}). A person's thread, or another workflow's, is not listed.
 *  An outdated thread counts too: a later review reads only the diff since the last one, so a line that moved does not show the note was dealt with. Whoever fixes or answers a note resolves it. */
export function openThreads(threads) {
  return (threads || []).filter(Boolean).filter(t => {
    const first = t.comments?.nodes?.[0], body = first?.pullRequestReview?.body || '';
    return !t.isResolved && BOTS.includes(first?.author?.login) && (MARK.test(body) || PART.test(body));
  });
}

/** 'high' | 'medium' | 'low' as the thread's first line says it (reviewPayload() writes it), or '' when it cannot be read. */
export const severityOf = thread => /^(?:🔴|🟠|⚪) \*\*(high|medium|low)\*\*/u.exec(thread?.comments?.nodes?.[0]?.body || '')?.[1] || '';

/** How many of our review threads are open, low ones included: `threads` as openThreads() takes it. The label counts these. */
export const openNotes = threads => openThreads(threads).length;

/** The open notes that hold a PR: all but the low ones, so also one whose severity cannot be read.
 * Why (owner, 22 Dec 2026, asked via AskUserQuestion: "Yes, collect them (Recommended)"; "implementing that one low comment, delays the PR merge by 20 mins"): low notes are fixed later, together, in one PR
 * (tools/review-notes-later.mjs lists them); it replaces the 14 and 15 Dec "0 open notes". */
export const heldNotes = threads => openThreads(threads).filter(t => severityOf(t) !== 'low').length;

/** How many of our reviews were submitted since 00:00 UTC of `now`'s day, over the PRs GraphQL listed (`prs`: [{reviews:{nodes}}]). */
export function reviewsToday(prs, now = Date.now()) {
  const start = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z');
  const nodes = (prs || []).filter(Boolean).flatMap(p => p.reviews?.nodes || []).filter(Boolean);
  return nodes.filter(r => BOTS.includes(r.author?.login) && (MARK.test(r.body || '') || PART.test(r.body || '')) && !CARRIED.test(r.body || '') && Date.parse(r.submittedAt) >= start).length;
}

/** The decision for one PR head: {go, reason}. `manual`: the owner's "@claude review" comment (it runs on drafts and held PRs and re-reviews a reviewed head, but never on a fork, a closed PR or over the cap).
 * `pr`: {state, isDraft, title, head, headRef, headRepo}; `repo`; `wantedSha`: the head the dispatcher saw; `reviews`: ourReviews(); `today`, `cap`. */
export function decide({pr, repo, manual = false, wantedSha = '', reviews = [], today = 0, cap = CAP_DEFAULT}) {
  if (pr.state !== 'OPEN') return {go: false, reason: 'the PR is not open'};
  if (pr.headRepo !== repo) return {go: false, reason: 'the PR comes from a fork: its code never meets the plan token'};
  if (!manual) {
    if (pr.isDraft && (pr.headRef || '').startsWith('fixer/')) return {go: false, reason: 'the AI fixer\'s draft'};   // every other draft is reviewed: its approval makes it ready (owner, 24 Dec 2026)
    if (isHold(pr.title)) return {go: false, reason: 'its title says DONT MERGE'};
    if (wantedSha && wantedSha !== pr.head) return {go: false, reason: 'the head moved since this was started'};
    if (reviews.some(r => r.sha === pr.head && !r.part)) return {go: false, reason: 'this head is already reviewed'};
  }
  if (today >= cap) return {go: false, reason: 'cap', cap};
  return {go: true, reason: manual ? 'asked by "@claude review"' : 'a pushed head'};
}

/** What a new head needs after the review of `last` (whole PR), given `diff` = compareOwn()'s answer, `notes` = our open threads that hold (heldNotes()) and `linear` = the new commits are a straight line on top of it:
 * {carry: true} when the PR's own change is the same and that review approved with nothing open; else {from} (only the new commits), {files} (only these files' own change) or {} (the whole PR). Pure. */
export function rereview({last, diff, notes = 0, linear = false}) {
  if (!last || !diff) return {};
  if (!diff.changed.length) return last.verdict === 'APPROVE' && !notes ? {carry: true} : {};
  return linear ? {from: last.sha} : {files: diff.changed};
}

/** The review that carries `from`'s approval to `head`: no model ran, and it says which commit was reviewed. */
export function carriedPayload(head, from) {
  return {event: 'APPROVE', comments: [], body: `**Claude review: ✅ Approve** on \`${head.slice(0, 7)}\`\n\nCarried over from the review of \`${from.slice(0, 7)}\`: the PR's own change is the same (main was merged or the branch rebased), so nothing was reviewed again.\n\n<!-- claude-review-carried from=${from} -->\n<!-- claude-review sha=${head} findings=%5B%5D -->`};
}

/** The earlier findings for the prompt: each of our threads (GraphQL reviewThreads) with whether it is resolved and the replies of the repository's own people, then `findings` of the last review that have no thread. A stranger's reply is left out: it is text for the model to read. */
export function priorLines(threads, findings = []) {
  const clip = text => String(text || '').replace(/\s+/g, ' ').slice(0, 400);
  const ours = (threads || []).filter(t => BOTS.includes(t?.comments?.nodes?.[0]?.author?.login)).slice(-20);
  const lines = ours.map(t => {
    const [first, ...rest] = t.comments.nodes;
    const replies = rest.filter(c => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(c.authorAssociation)).map(c => `  - reply: ${JSON.stringify(clip(c.body))}`);
    return [`- ${t.path || ''}${t.line || t.originalLine ? ':' + (t.line || t.originalLine) : ''} (${t.isResolved ? 'resolved' : 'open'}) ${clip(first.body)}`, ...replies].join('\n');
  });
  const threaded = f => ours.some(t => t.path === f.path && String(t.comments.nodes[0].body).includes(f.title));
  return [...lines, ...findings.filter(f => !threaded(f)).map(f => `- ${f.severity} ${f.path || ''}${f.line ? ':' + f.line : ''} ${f.title || ''}`)].join('\n');
}

/** The paths an ask names: the words of `text` that are a changed file or a folder of one (so "@claude review please" stays a whole review). -> {paths, covered: the changed files under them, unknown: words with a "/" that match nothing}. */
export function pathsFrom(text, files) {
  const words = [...new Set(String(text || '').split(/[\s,]+/).filter(w => /^[\w.@+][\w.@+/-]*$/.test(w)))];
  const under = word => files.filter(f => f === word || f.startsWith(word.replace(/\/*$/, '/')));
  const paths = words.filter(w => under(w).length);
  return {paths, covered: files.filter(f => paths.some(p => under(p).includes(f))), unknown: words.filter(w => w.includes('/') && !paths.includes(w))};
}

/** APPROVE when no finding is high or medium, else REQUEST_CHANGES (owner, 5 Nov 2026: "high or medium is fixed now, low is parked": a low finding is listed, never blocks). */
export function verdictOf(findings) {
  return (findings || []).some(f => ['high', 'medium'].includes(f.severity)) ? 'REQUEST_CHANGES' : 'APPROVE';
}

/** True when `text` (the final error message of a run) says the Claude plan is out: a usage limit, rate limit, quota or credit. Narrow on purpose: it is only ever given the run's LAST result message, never the transcript,
 * so a PR whose diff talks about quotas or 429s cannot turn a real failure into a skip (Gitar's finding on #4119). */
export const planLimitHit = text => /usage limit|rate limit|limit reached|weekly limit|hit your [\w -]{0,20}limit|out of credit|credit balance|too many requests/i.test(String(text || ''));

/** The error text of the run's last `result` message when it is an error ('' otherwise or when unreadable): `messages` is the action's execution file (an array of Claude Code messages). */
export function finalError(messages) {
  const result = [...(Array.isArray(messages) ? messages : [])].reverse().find(m => m?.type === 'result');
  return result && result.is_error ? String(result.result || result.error || '') : '';
}

const ICON = {high: '🔴', medium: '🟠', low: '⚪'};

/** The review to post for `result` ({summary, findings:[{severity,path,line,title,body}]}) of head `sha`: {event, body, comments}. Inline comments only for findings with a path and a line; the body lists every finding
 * so a review that GitHub refuses inline (a line outside the diff) still says all of it. At most MAX_FINDINGS, worst first. `part` ({paths, covered, total}): the review read those paths only, and says so first. */
export function reviewPayload(result, sha, {from = '', approveAllowed = true, part = null, isLater = () => false} = {}) {
  const order = {high: 0, medium: 1, low: 2};
  const findings = [...(result.findings || [])].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3)).slice(0, MAX_FINDINGS);
  const verdict = verdictOf(findings);
  const event = verdict === 'APPROVE' && !approveAllowed ? 'COMMENT' : verdict;
  const only = part ? ` of ${part.paths.map(p => `\`${p}\``).join(', ')} only` : '';
  const lines = [`**Claude review${only}: ${verdict === 'APPROVE' ? '✅ Approve' : '⛔ Request changes'}** on \`${sha.slice(0, 7)}\`${from ? ` (the diff since \`${from.slice(0, 7)}\`)` : ''}`, '', String(result.summary || '').trim()];
  if (part) lines.splice(1, 0, '', `Covers ${part.covered} of the PR's ${part.total} changed files; it is no verdict on the others.`);
  if (verdict === 'APPROVE' && !approveAllowed) lines.push('', '_Posted as a comment: this repository does not let GitHub Actions approve pull requests._');
  const later = findings.filter(f => f.severity === 'low' && isLater(f)), held = findings.filter(f => !later.includes(f));
  const item = f => `- ${ICON[f.severity] || '⚪'} **${f.severity}** ${f.path ? `\`${f.path}${f.line ? `:${f.line}` : ''}\` ` : ''}${f.title || ''}`;
  if (held.length) lines.push('', ...held.map(item));
  // Why (owner, 21 Dec 2026, asked by the coordinator: "Don't hold"): a new low note about code unchanged since the last review opens no thread and holds nothing.
  if (later.length) lines.push('', '**For later** (new low notes about code unchanged since the last review; nothing to do before the merge):', ...later.map(f => `${item(f)}: ${String(f.body || '').replace(/\s+/g, ' ')}`));
  // Why (owner, 22 Dec 2026, "Yes, collect them (Recommended)"; replaces the 14 Dec "fix or answer before the merge"): an approval's findings are all low, and low ones do not hold the merge.
  if (held.length && verdict === 'APPROVE') lines.push('', `${held.length === 1 ? 'The small finding above does' : `The ${held.length} small findings above do`} not hold the merge: fixed later, together with other small notes.`);
  const packed = encodeURIComponent(JSON.stringify(findings.map(f => ({severity: f.severity, path: f.path, line: f.line, title: f.title})))).slice(0, 4000);
  lines.push('', `<!-- claude-review${part && verdict === 'APPROVE' ? '-part' : ''} sha=${sha} findings=${packed}${part ? ` paths=${encodeURIComponent(part.paths.join(' '))}` : ''} -->`);
  const comments = held.filter(f => f.path && f.line).map(f => ({path: f.path, line: Number(f.line), side: 'RIGHT', body: `${ICON[f.severity] || '⚪'} **${f.severity}**: ${f.title || ''}\n\n${f.body || ''}`.trim()}));
  return {event, body: lines.join('\n'), comments};
}

/**
 * Posts the review. GitHub refuses the whole review when an inline line is outside the diff, and an APPROVE from Actions when the repository setting is off. So: the review as it is; then the same
 * verdict with only the inline notes on changed files (`inDiff`: the PR's changed paths), the others said in its body; then with no inline note; only then a COMMENT with the same verdict, with and
 * without its inline notes. `post(payload)` throws on a refusal. -> what was posted: {event, inline}.
 * Why (bug D19, 20 Dec 2026): a low note on a file outside the diff made the approval a COMMENT, which GitHub does not count as APPROVED on the head. Guard: tests/tooling/ci/test_claude_review.py.
 */
export function submitReview(payload, post, {inDiff = null} = {}) {
  const changed = inDiff ? new Set(inDiff) : null;
  const outside = changed ? payload.comments.filter(c => !changed.has(c.path)) : [];
  const said = list => (list.length ? `${payload.body}\n\n_Not inline (outside this diff): ${list.map(c => `\`${c.path}:${c.line}\``).join(', ')}; listed above._` : payload.body);
  const asComment = payload.event === 'APPROVE' ? 'COMMENT' : payload.event;
  const attempts = [payload,
    ...(outside.length ? [{...payload, body: said(outside), comments: payload.comments.filter(c => changed.has(c.path))}] : []),
    {...payload, body: said(payload.comments), comments: []},
    {...payload, event: asComment}, {...payload, event: asComment, body: said(payload.comments), comments: []}];
  let last;
  for (const a of attempts) {
    try { post(a); return {event: a.event, inline: a.comments.length}; } catch (error) { last = error; }
  }
  throw last;
}

/** The ids of our own reviews that still block the PR: `reviews` is GitHub's REST list ({id, user:{login}, state, body}). Ours = posted by one of BOTS AND carrying our marker; a person's review, or another workflow's, is never in it. */
export const blockingReviews = reviews => (Array.isArray(reviews) ? reviews : []).filter(r => r?.state === 'CHANGES_REQUESTED' && BOTS.some(b => r.user?.login === `${b}[bot]`) && MARK.test(r.body || '')).map(r => r.id);

/** After an approval: dismisses our own older "Changes requested". A refusal is only said in the log: the review itself is posted. -> how many were dismissed.
 * Why (14 Dec 2026, #4713): our approvals are posted as comments, which GitHub does not count, so an approved, green PR stayed blocked by our first review. */
export function clearBlocks(repo, number, head, run = gh) {
  let cleared = 0;
  try {
    for (const id of blockingReviews(JSON.parse(run('api', `repos/${repo}/pulls/${number}/reviews?per_page=100`)))) {
      try { run('api', '-X', 'PUT', `repos/${repo}/pulls/${number}/reviews/${id}/dismissals`, '-f', `message=superseded by the approval of ${head.slice(0, 7)}`); cleared += 1; }
      catch (error) { console.error(`claude-review: review ${id} not dismissed: ${error.message}`); }
    }
  } catch (error) { console.error(`claude-review: the older reviews could not be read: ${error.message}`); }
  return cleared;
}

/** Tokens, turns and time of the run from the action's execution file (an array of Claude Code messages; the last "result" message), as one summary line; '' when unreadable. */
export function usageLine(messages) {
  const result = [...(Array.isArray(messages) ? messages : [])].reverse().find(m => m?.type === 'result');
  if (!result) return '';
  const u = result.usage || {};
  return `Claude review run: ${result.num_turns ?? '?'} turns, ${Math.round((result.duration_ms || 0) / 1000)} s, ${u.input_tokens ?? '?'} input + ${u.cache_read_input_tokens ?? 0} cached + ${u.output_tokens ?? '?'} output tokens`;
}

// ---- the gate and the post: gh and files; the decisions above are pure ----
const PR_QUERY = `query($owner: String!, $name: String!, $pr: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $pr) {
  number state isDraft title headRefOid headRefName baseRefName baseRefOid headRepository { nameWithOwner }
  reviews(last: 100) { nodes { author { login } submittedAt body } }
  reviewThreads(last: 100) { nodes { isResolved path line originalLine comments(first: 8) { nodes { author { login } authorAssociation body pullRequestReview { body } } } } }
  comments(last: 30) { nodes { body } }
  labels(first: 50) { nodes { name } }
} } }`;
const CAP_QUERY = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { pullRequests(first: 100, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { reviews(last: 10) { nodes { author { login } submittedAt body } } } } } }`;
const graphql = (query, vars, run = gh) => JSON.parse(run('api', 'graphql', '-f', `query=${query}`, ...Object.entries(vars).flatMap(([k, v]) => ['-F', `${k}=${v}`]))).data.repository;

/** Reads the PR for decide() and the label: -> {pr: {…, labels}, reviews, notes: openNotes(), held: heldNotes(), comments}. */
export function readPr(repo, number, run = gh) {
  const [owner, name] = repo.split('/');
  const p = graphql(PR_QUERY, {owner, name, pr: number}, run).pullRequest;
  return {pr: {number: p.number, state: p.state, isDraft: p.isDraft, title: p.title, head: p.headRefOid, headRef: p.headRefName || '', base: p.baseRefName, headRepo: p.headRepository?.nameWithOwner || '',
    labels: p.labels.nodes.map(l => l.name)}, reviews: ourReviews(p.reviews.nodes), notes: openNotes(p.reviewThreads?.nodes), held: heldNotes(p.reviewThreads?.nodes), threads: p.reviewThreads?.nodes || [], comments: p.comments.nodes.filter(Boolean).map(c => c.body)};
}

/** The reviews of ours submitted today across the 100 most recently updated PRs. */
export function readToday(repo, now = Date.now(), run = gh) {
  const [owner, name] = repo.split('/');
  return reviewsToday(graphql(CAP_QUERY, {owner, name}, run).pullRequests.nodes, now);
}

const out = (key, value) => {
  const text = String(value);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, text.includes('\n') ? `${key}<<CR_EOF\n${text}\nCR_EOF\n` : `${key}=${text}\n`);
  console.log(`claude-review: ${key}=${text.split('\n')[0]}`);
};
const summary = text => { if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n'); console.log(text); };

/** What Gitar reviews by in the repository at `root` (its base branch): {rules: one section per file of `.gitar/review/` and `.gitar/instructions/`, approval: the text of `.gitar/config/approve.md`, files: the paths read}; '' and [] when there is none. */
export function gitarRules(root) {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8').trim();
  const under = dir => {
    try { return fs.readdirSync(path.join(root, dir), {recursive: true}).map(f => `${dir}/${String(f).replaceAll('\\', '/')}`).filter(f => /\.(md|markdown)$/.test(f)).sort(); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }   // a repository without the folder; any other failure is red, never a review without its rules
  };
  const files = [...under('.gitar/review'), ...under('.gitar/instructions')];
  const approve = '.gitar/config/approve.md', has = fs.existsSync(path.join(root, approve));
  return {rules: files.map(f => `#### ${f}\n\n${read(f)}`).join('\n\n'), approval: has ? read(approve) : '', files: has ? [...files, approve] : files};
}

/** Builds the prompt from tools/claude-review-prompt.md, the facts of this review and the repository's rules; `part` ({paths, covered}) limits it to those paths and lists their files. */
export function promptFor({number, head, base, from, prior, rules = '', approval = '', part = null, files = null, last = ''}, template) {
  const range = part ? `\`git diff origin/${base}...${head} -- ${part.paths.join(' ')}\` (a part of a big PR: the owner asked for these paths only). Read the diff of every one of these ${part.covered.length} files, and name in \`summary\` any you did not read: ${part.covered.join(', ')}` : from ? `\`git diff ${from} ${head}\` (only what changed since the last reviewed head ${from.slice(0, 7)})` : files ? `\`git diff origin/${base}...${head} -- ${files.map(f => JSON.stringify(f)).join(' ')}\`: the PR's own change in the files where it differs from the reviewed head ${last.slice(0, 7)}; its other files were reviewed then, and main's commits are not the PR's to review` : `\`git diff origin/${base}...${head}\` (the whole PR)`;
  const previous = (typeof prior === 'string' ? prior : priorLines([], prior)) || 'none';
  return template.replace('{{pr}}', () => number).replace('{{head}}', () => head).replace('{{range}}', () => range).replace('{{prior}}', () => previous).replace('{{rules}}', () => rules || '(this repository has no Gitar review rules: review by CLAUDE.md and AGENTS.md)').replace('{{approval}}', () => approval || '(this repository has no `.gitar/config/approve.md`)');
}

/** Says whether this head gets a model run (outputs for the workflow), or carries the last approval to it when the PR's own change is the same. */
export function gate(env = process.env, run = gh) {
  const repo = env.GITHUB_REPOSITORY, manual = env.MODE === 'manual', number = env.PR;
  // Why (13 Nov 2026, cr): fail closed: an ask is the owner's or a member's, or a dispatcher's (who has write access); anything else, including an empty value, is refused.
  if (manual && !['OWNER', 'MEMBER', 'DISPATCH'].includes(env.ASKED_BY)) { out('go', 'false'); return summary('Claude review skipped: only the repository owner or a member can ask for it.'); }
  const {pr, reviews, comments, held, threads} = readPr(repo, number, run);
  const cap = Number(env.CLAUDE_REVIEW_DAILY_CAP) > 0 ? Number(env.CLAUDE_REVIEW_DAILY_CAP) : CAP_DEFAULT;
  const today = readToday(repo, Date.now(), run);
  const verdict = decide({pr, repo, manual, wantedSha: env.SHA || '', reviews, today, cap});
  // The review of another head: what this head still needs. Only a whole review counts, and an ask by hand reviews as asked.
  const last = (env.PATHS || '').trim() ? null : [...reviews].reverse().find(r => r.sha !== pr.head && !r.part);
  const diff = last && (verdict.go || verdict.reason === 'cap') ? compareOwn(run, repo, pr.base, last.sha, pr.head) : null;
  const between = diff ? JSON.parse(run('api', `repos/${repo}/compare/${last.sha}...${pr.head}`)) : null;
  const linear = between?.status === 'ahead' && between.commits?.length === between.total_commits && between.commits.every(c => c.parents.length === 1);
  const again = rereview({last, diff, notes: held, linear});
  if (again.carry && !manual) {   // an ask by hand is a request for a review, never answered by a carried one
    const file = path.join(os.tmpdir(), `claude-carried-${process.pid}.json`);
    submitReview(carriedPayload(pr.head, last.sha), p => { fs.writeFileSync(file, JSON.stringify({commit_id: pr.head, ...p})); run('api', '-X', 'POST', `repos/${repo}/pulls/${number}/reviews`, '--input', file); });
    clearBlocks(repo, number, pr.head, run);
    out('go', 'false'); out('carried', 'true'); out('pr', number);
    return summary(`Claude review of #${number}: not run: the PR's own change is the same as at ${last.sha.slice(0, 7)}, so its approval carries over to ${pr.head.slice(0, 7)}.`);
  }
  out('go', verdict.go);
  out('reason', verdict.reason);
  if (!verdict.go) {
    summary(`Claude review of #${number}: not run: ${verdict.reason === 'cap' ? `the daily cap of ${cap} reviews is reached` : verdict.reason}.`);
    if (verdict.reason === 'cap') out('pr', number);   // the label step says "limit reached" (tools/claude-label.mjs)
    const mark = `<!-- claude-review-cap ${new Date().toISOString().slice(0, 10)} -->`;
    if (verdict.reason === 'cap' && !comments.some(c => (c || '').includes(mark))) run('pr', 'comment', String(number), '-R', repo, '--body', `Claude review cap reached today (${cap} reviews); no review of this head.\n\n${mark}`);
    return;
  }
  const files = (env.PATHS || '').trim() ? run('api', '--paginate', `repos/${repo}/pulls/${number}/files?per_page=100`, '--jq', '.[].filename').split('\n').filter(Boolean) : [];
  const {paths, covered, unknown} = pathsFrom(env.PATHS, files);
  if (unknown.length) {
    out('go', 'false');
    run('pr', 'comment', String(number), '-R', repo, '--body', `Claude review not started: this PR changes nothing under ${unknown.map(p => `\`${p}\``).join(', ')}.`);
    return summary(`Claude review of #${number}: not run: no changed file under ${unknown.join(', ')}.`);
  }
  const part = paths.length ? {paths, covered} : null;
  const from = again.from || '', only = again.files || null;
  const template = fs.readFileSync(fileURLToPath(new URL('./claude-review-prompt.md', import.meta.url)), 'utf8');
  out('pr', number); out('head', pr.head); out('base', pr.base); out('from', from); out('reviewed', last?.sha || '');
  // A part asks about its own paths' older findings; a whole review also re-checks what a part found since the last whole one.
  const prior = part ? priorLines(threads.filter(t => covered.includes(t.path)), (reviews.at(-1)?.findings || []).filter(f => covered.includes(f.path)))
    : priorLines(threads, reviews.filter(r => r === last || (r.part && (!last || Date.parse(r.at) >= Date.parse(last.at)))).flatMap(r => r.findings));
  out('part', part ? JSON.stringify({paths, covered: covered.length, total: files.length}) : '');
  const {rules, approval, files: ruleFiles} = gitarRules('.');
  out('prompt', promptFor({number, head: pr.head, base: pr.base, from, prior, rules, approval, part, files: only, last: last?.sha}, template));
  summary(`Claude review of #${number} on ${pr.head.slice(0, 7)}: ${verdict.reason}; review ${today + 1} of ${cap} today${from ? `; diff since ${from.slice(0, 7)}` : ''}${only ? `; only ${only.length} files whose own change differs since ${last.sha.slice(0, 7)}` : ''}${part ? `; only ${paths.join(', ')} (${covered.length} of ${files.length} files)` : ''}; rules: ${ruleFiles.join(', ') || 'none in this repository'}.`);
}

/** Posts the review of the head, unless it moved meanwhile; an approval of the whole PR also lifts our own older blocks. */
export function post(env = process.env, run = gh) {
  const repo = env.GITHUB_REPOSITORY, number = env.PR, head = env.HEAD;
  let result;
  try { result = JSON.parse(env.STRUCTURED || ''); } catch { throw new Error('claude-review: the run returned no structured review (its output is not JSON)'); }
  const pull = JSON.parse(run('api', `repos/${repo}/pulls/${number}`)), live = pull.head.sha;
  if (live !== head) return summary(`Claude review of #${number}: not posted, the head moved from ${head.slice(0, 7)} to ${live.slice(0, 7)} while it ran.`);
  const part = env.PART ? JSON.parse(env.PART) : null;
  const since = !part && env.REVIEWED ? compareOwn(run, repo, pull.base.ref, env.REVIEWED, head) : null;   // null (a first review, or no comparison): every note holds
  const payload = reviewPayload(result, head, {from: env.FROM || '', part, isLater: f => unchangedSince(since, f.path, Number(f.line))});
  const file = path.join(os.tmpdir(), `claude-review-${process.pid}.json`);
  let inDiff = null;   // the PR's changed paths: an inline note elsewhere is refused by GitHub (D19); unknown, the fallbacks still post the review
  try { inDiff = run('api', '--paginate', `repos/${repo}/pulls/${number}/files?per_page=100`, '--jq', '.[].filename').split('\n').filter(Boolean); } catch { /* the fallbacks below */ }
  const posted = submitReview(payload, p => { fs.writeFileSync(file, JSON.stringify({commit_id: head, ...p})); run('api', '-X', 'POST', `repos/${repo}/pulls/${number}/reviews`, '--input', file); }, {inDiff});
  summary(`Claude review of #${number} posted on ${head.slice(0, 7)}: ${posted.event}, ${posted.inline} inline comment(s), ${(result.findings || []).length} finding(s).`);
  if (!part && verdictOf(result.findings) === 'APPROVE') { const cleared = clearBlocks(repo, number, head, run); if (cleared) summary(`Claude review of #${number}: ${cleared} older "Changes requested" of ours dismissed.`); }
  try { const line = usageLine(JSON.parse(fs.readFileSync(env.EXECUTION_FILE, 'utf8'))); if (line) summary(line); } catch { /* no execution file: no usage line */ }
}

/** True when the run's last result says, in words, that the Claude plan is out (planLimitHit). Only the words decide: a bad or expired token also ends in 1 turn at 0 cost, and must stay red.
 * Why (15 Dec 2026, #4772-#4774): the plan's weekly limit answered every review in 3 s in words the check did not know ("weekly limit"); they are added. Any other failure is labelled
 * "Claude: review failed" (failed() leaves the note the label reads), so a red job is never "not reviewed" (coordinator 27; Claude review on #4775). */
export const planLimitOf = messages => planLimitHit(finalError(messages));

/** After the first plan's failed Review step: writes `second=true` only when that plan is at its limit and a second plan's token is set (SECOND). Any other failure would fail the same way there, and hide its cause. */
export function second(env = process.env) {
  let messages = null;
  try { messages = JSON.parse(fs.readFileSync(env.EXECUTION_FILE, 'utf8')); } catch { /* no execution file: nothing says it was a plan limit */ }
  const limit = planLimitOf(messages), go = limit && env.SECOND === 'true';
  if (limit) summary(go ? 'The first Claude plan is at its limit: the review runs on the second plan.' : 'The first Claude plan is at its limit and no second plan is set (CLAUDE_CODE_OAUTH_TOKEN_2).');
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `second=${go}\n`);
  return go;
}

/** After a failed Review step: a plan limit is a green job with one clear line and ONE note on the PR per head (the review is skipped, nothing is blocked, the owner sees why); any other failure stays red. */
export function failed(env = process.env, run = gh) {
  let messages = [];
  try { messages = JSON.parse(fs.readFileSync(env.EXECUTION_FILE, 'utf8')); } catch { /* no execution file: nothing says it was a plan limit */ }
  const limit = planLimitOf(messages), head = env.HEAD || '';
  if (limit) summary(`Claude review of #${env.PR} skipped: the Claude plan limit is reached (it resets by itself); no review of this head, nothing is blocked.`);
  if (head && env.GITHUB_REPOSITORY) {   // ONE note per head and kind; the label reads it (tools/claude-label.mjs)
    const mark = `<!-- claude-review-${limit ? 'skipped' : 'failed'} sha=${head} -->`;
    if (!readPr(env.GITHUB_REPOSITORY, env.PR, run).comments.some(c => (c || '').includes(mark))) {
      run('pr', 'comment', String(env.PR), '-R', env.GITHUB_REPOSITORY, '--body', limit
        ? `Claude review skipped on \`${head.slice(0, 7)}\`: the Claude plan limit is reached; it resets by itself. Comment "@claude review" later to review this head.\n\n${mark}`
        : `Claude review failed on \`${head.slice(0, 7)}\` (not a plan limit): see the "Review" step of the run's log. Comment "@claude review" to try again.\n\n${mark}`);
    }
  }
  if (!limit) throw new Error('claude-review: the Review step failed (not a plan limit): see its log');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'gate') gate();
    else if (process.argv[2] === 'post') post();
    else if (process.argv[2] === 'failed') failed();
    else if (process.argv[2] === 'second') second();
    else throw new Error('usage: claude-review.mjs gate | post | second | failed');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
