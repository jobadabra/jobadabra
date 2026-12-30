#!/usr/bin/env node
// Lists the low Claude and Codex (P3) review notes still open on merged PRs, for the one PR that fixes them all. Usage: GITHUB_REPOSITORY=o/r node tools/review-notes-later.mjs [since PR, default 5207]
// Why (owner, 22 Dec 2026, "Yes, collect them (Recommended)"): low notes no longer hold a PR; GitHub is the only list, no second store. A low finding with no inline thread (outside the diff, or "For later":
//   5 of 29 in the 40 PRs before this) is read from the review's text; once fixed, comment `<!-- notes-later-done -->` with the fixing PR on its PR, and it is no longer listed.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openThreads, ourReviews, severityOf} from './claude-review.mjs';
import {codexText, isCodexLow} from './codex-label.mjs';

const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
const QUERY = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 20, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest {
  number url reviewThreads(last: 100) { nodes { id isResolved path line originalLine comments(first: 1) { nodes { url body author { login } pullRequestReview { body } } } } }
  reviews(last: 30) { nodes { author { login } submittedAt body } } comments(last: 50) { nodes { authorAssociation author { login } body } } } } } }`;

/** The open low notes of `pr`: its open threads, then the reviews' low findings that never got a thread. Each: {id, pr, path, line, title, body, url, thread ('' without one)}. */
export function notesOf(pr) {
  const threads = pr.reviewThreads?.nodes || [];
  const open = openThreads(threads).filter(t => severityOf(t) === 'low').map(t => {
    const first = t.comments.nodes[0];
    return {id: first.url, pr: pr.number, path: t.path, line: t.line ?? t.originalLine ?? null, title: first.body.split('\n')[0].replace(/^⚪ \*\*low\*\*: /u, ''), body: first.body, url: first.url, thread: t.id || ''};
  });
  // Codex's P3 threads are collected the same way (owner, 30 Dec 2026).
  open.push(...threads.filter(t => t && !t.isResolved && isCodexLow(t)).map(t => {
    const first = t.comments.nodes[0], text = codexText(first.body);
    return {id: first.url, pr: pr.number, path: t.path, line: t.line ?? t.originalLine ?? null, title: text.slice(0, 120), body: text, url: first.url, thread: t.id || ''};
  }));
  // Only the repository's own people and its own workflow can mark them done: the repository is public.
  const done = c => (['OWNER', 'MEMBER', 'COLLABORATOR'].includes(c.authorAssociation) || c.author?.login === 'github-actions') && c.body.includes('<!-- notes-later-done -->');
  if ((pr.comments?.nodes || []).some(done)) return open;
  const threaded = f => threads.some(t => t.path === f.path && (t.comments?.nodes?.[0]?.body || '').includes(f.title));
  const loose = ourReviews(pr.reviews?.nodes).flatMap(r => r.findings).filter(f => f.severity === 'low' && !threaded(f))
    .map(f => ({id: `${pr.number}:${f.path}:${f.title}`, pr: pr.number, path: f.path || '', line: f.line ?? null, title: f.title, body: f.body || f.title, url: pr.url, thread: ''}));
  return [...open, ...new Map(loose.map(n => [n.id, n])).values()];
}

/** One line per open low note of `pr`: where, what, and the link. */
export const linesOf = pr => notesOf(pr).map(n => `#${n.pr} ${n.path || '?'}:${n.line ?? '?'} ${n.title} ${n.url}${n.thread || n.url !== pr.url ? '' : ' (no thread)'}`);

/** Every open low note on the PRs of `repo` merged since PR `from` was. `gh` runs one gh command. */
export function openLowNotes(repo, from = '5207', run = gh) {
  const since = JSON.parse(run('pr', 'view', String(from), '--json', 'mergedAt', '-R', repo)).mergedAt;
  const found = [];
  for (let after = '', more = true; more;) {
    const page = JSON.parse(run('api', 'graphql', '-f', `query=${QUERY}`, '-f', `q=repo:${repo} is:pr is:merged merged:>=${since}`, ...(after ? ['-f', `after=${after}`] : []))).data.search;
    found.push(...page.nodes);
    ({hasNextPage: more, endCursor: after} = page.pageInfo);
  }
  return {since, prs: found};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {since, prs} = openLowNotes(process.env.GITHUB_REPOSITORY, process.argv[2]);
  const lines = prs.flatMap(linesOf);
  console.log(lines.join('\n') || 'no open low note');
  console.log(`${lines.length} open low notes on PRs merged since ${since}`);
}
