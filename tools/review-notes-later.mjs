#!/usr/bin/env node
// Lists the low Claude review notes still open on merged PRs, for the one PR that fixes them all. Usage: GITHUB_REPOSITORY=o/r node tools/review-notes-later.mjs [since PR, default 5205]
// Why (owner, 22 Dec 2026, "Yes, collect them (Recommended)"): low notes no longer hold a PR; their open threads on GitHub are the only list, no second store.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openThreads, severityOf} from './claude-review.mjs';

const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024});
const QUERY = `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 40, after: $after) { pageInfo { hasNextPage endCursor } nodes { ... on PullRequest {
  number reviewThreads(last: 100) { nodes { isResolved path line originalLine comments(first: 1) { nodes { url body author { login } pullRequestReview { body } } } } } } } } }`;

/** One line per open low note of `pr`: where, what, and the thread's link. */
export const linesOf = pr => openThreads(pr.reviewThreads?.nodes).filter(t => severityOf(t) === 'low').map(t => {
  const first = t.comments.nodes[0];
  return `#${pr.number} ${t.path}:${t.line ?? t.originalLine ?? '?'} ${first.body.split('\n')[0].replace(/^⚪ \*\*low\*\*: /u, '')} ${first.url}`;
});

const repo = process.env.GITHUB_REPOSITORY;
const since = JSON.parse(gh('pr', 'view', process.argv[2] || '5205', '--json', 'mergedAt', '-R', repo)).mergedAt;
const found = [];
for (let after = '', more = true; more;) {
  const page = JSON.parse(gh('api', 'graphql', '-f', `query=${QUERY}`, '-f', `q=repo:${repo} is:pr is:merged merged:>=${since}`, ...(after ? ['-f', `after=${after}`] : []))).data.search;
  found.push(...page.nodes.flatMap(linesOf));
  ({hasNextPage: more, endCursor: after} = page.pageInfo);
}
console.log(found.join('\n') || 'no open low note');
console.log(`${found.length} open low notes on PRs merged since ${since}`);
