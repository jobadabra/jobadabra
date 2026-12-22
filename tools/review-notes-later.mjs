#!/usr/bin/env node
// Lists the low Claude review notes still open on merged PRs, for the one PR that fixes them all. Usage: GITHUB_REPOSITORY=o/r node tools/review-notes-later.mjs [since PR, default 5207]
// Why (owner, 22 Dec 2026, "Yes, collect them (Recommended)"): low notes no longer hold a PR; GitHub is the only list, no second store. A low finding with no inline thread (outside the diff, or "For later":
//   5 of 29 in the 40 PRs before this) is read from the review's text; once fixed, comment `<!-- notes-later-done -->` with the fixing PR on its PR, and it is no longer listed.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openThreads, ourReviews, severityOf} from './claude-review.mjs';

const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
const QUERY = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 20, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest {
  number url reviewThreads(last: 100) { nodes { isResolved path line originalLine comments(first: 1) { nodes { url body author { login } pullRequestReview { body } } } } }
  reviews(last: 30) { nodes { author { login } submittedAt body } } comments(last: 50) { nodes { authorAssociation body } } } } } }`;

/** One line per open low note of `pr`: where, what, and the link: its open threads, then the reviews' low findings that never got a thread. */
export function linesOf(pr) {
  const threads = pr.reviewThreads?.nodes || [];
  const open = openThreads(threads).filter(t => severityOf(t) === 'low').map(t => {
    const first = t.comments.nodes[0];
    return `#${pr.number} ${t.path}:${t.line ?? t.originalLine ?? '?'} ${first.body.split('\n')[0].replace(/^⚪ \*\*low\*\*: /u, '')} ${first.url}`;
  });
  // Only the repository's own people can mark them done: the repository is public.
  if ((pr.comments?.nodes || []).some(c => ['OWNER', 'MEMBER', 'COLLABORATOR'].includes(c.authorAssociation) && c.body.includes('<!-- notes-later-done -->'))) return open;
  const threaded = f => threads.some(t => t.path === f.path && (t.comments?.nodes?.[0]?.body || '').includes(f.title));
  const loose = ourReviews(pr.reviews?.nodes).flatMap(r => r.findings).filter(f => f.severity === 'low' && !threaded(f));
  return [...open, ...new Set(loose.map(f => `#${pr.number} ${f.path || '?'}:${f.line ?? '?'} ${f.title} ${pr.url} (no thread)`))];
}

const repo = process.env.GITHUB_REPOSITORY;
const since = JSON.parse(gh('pr', 'view', process.argv[2] || '5207', '--json', 'mergedAt', '-R', repo)).mergedAt;
const found = [];
for (let after = '', more = true; more;) {
  const page = JSON.parse(gh('api', 'graphql', '-f', `query=${QUERY}`, '-f', `q=repo:${repo} is:pr is:merged merged:>=${since}`, ...(after ? ['-f', `after=${after}`] : []))).data.search;
  found.push(...page.nodes.flatMap(linesOf));
  ({hasNextPage: more, endCursor: after} = page.pageInfo);
}
console.log(found.join('\n') || 'no open low note');
console.log(`${found.length} open low notes on PRs merged since ${since}`);
