// Guard: release — the fallback that marks a draft ready (tools/draft-ready.mjs) never marks a PR the owner must not merge: red, conflicting, not approved on this head, with findings, held or the AI fixer's.
// Why (24 Dec 2026, owner via coordinator 27: "whatever isn't a draft is ready for you to merge"): a wrong flip shows the owner a PR as mergeable.
import test from 'node:test';
import assert from 'node:assert/strict';
import {holdOf, markReady, readDraft} from '../../../../tools/draft-ready.mjs';

const head = 'a'.repeat(40);
const approval = {login: 'jobadabra-review[bot]', body: `**Claude review: ✅ Approve**\n<!-- claude-review sha=${head} -->`, submittedAt: '2026-12-24T10:00:00Z'};
const ready = {draft: true, title: '[ae] Something', labels: ['Claude: approved'], headRef: 'topic', head, user: 'User', mergeable: 'draft', verdict: 'success', reviews: [approval]};

test('a READY draft whose watcher died is marked ready', () => {
  assert.equal(holdOf(ready), '');
  assert.equal(holdOf({...ready, labels: ['Claude: approved · 2 small notes later', 'Codex: resolved']}), '', 'low notes later and resolved Codex do not hold');
});

test('anything short of READY stays a draft', () => {
  const holds = {
    'not green': {verdict: 'failure'}, 'checks running': {verdict: 'pending'}, 'a conflict': {mergeable: 'dirty'}, 'behind main, unknown': {mergeable: 'unknown'},
    'no Claude label': {labels: []}, 'notes to fix': {labels: ['Claude: 2 notes to fix']}, 'Codex findings': {labels: ['Claude: approved', 'Codex: findings']}, 'approval of an older head': {head: 'b'.repeat(40)},
    'newest review asks for changes': {reviews: [approval, {...approval, body: `**Claude review: ❌ Changes requested**\n<!-- claude-review sha=${head} -->`, submittedAt: '2026-12-24T11:00:00Z'}]},
    'a review by someone else': {reviews: [{...approval, login: 'stranger'}]}, 'DONT MERGE': {title: '[ae] DONT MERGE try'},
    "the AI fixer's draft": {headRef: 'fixer/x'}, 'ai-fixer label': {labels: ['Claude: approved', 'ai-fixer']}, "a bot's draft": {user: 'Bot'},
    'a session works on it': {labels: ['Claude: approved', 'Working on PR comments']}, 'already ready': {draft: false},
  };
  for (const [why, change] of Object.entries(holds)) assert.notEqual(holdOf({...ready, ...change}), '', why);
});

test('the reader takes "All checks passed" from the commit status pr-verdict.py writes, as the REST API answers it', () => {
  const pull = {number: 7, draft: true, title: '[ae] Something', labels: [{name: 'Claude: approved'}], head: {sha: head, ref: 'topic'}, user: {type: 'User'}};
  const answers = status => ({
    'repos/o/r/pulls/7': {mergeable_state: 'draft'},
    [`repos/o/r/commits/${head}/status?per_page=100`]: {state: 'failure', statuses: [{context: 'pure checks', state: 'failure'}, {context: 'All checks passed', state: status}]},
    'repos/o/r/pulls/7/reviews?per_page=100': [{user: {login: 'jobadabra-review[bot]'}, body: approval.body, submitted_at: approval.submittedAt}],
  });
  const read = status => readDraft('o/r', pull, path => answers(status)[path]);
  assert.equal(holdOf(read('success')), '', 'green verdict status: marked ready');
  assert.notEqual(holdOf(read('pending')), '');
  const noStatus = runs => path => ({...answers('success'), [`repos/o/r/commits/${head}/status?per_page=100`]: {statuses: []},
    [`repos/o/r/commits/${head}/check-runs?check_name=All%20checks%20passed`]: {check_runs: runs}})[path];
  assert.notEqual(holdOf(readDraft('o/r', pull, noStatus([]))), '', 'no verdict yet: stays a draft');
  assert.equal(holdOf(readDraft('o/r', pull, noStatus([{status: 'completed', conclusion: 'success'}]))), '', "jobadabra-web's verdict is a check run: read there");
  assert.notEqual(holdOf(readDraft('o/r', pull, noStatus([{status: 'in_progress', conclusion: null}]))), '', 'a running check run: stays a draft');
});

for (const [state, label] of [['failed', 'Codex: failed'], ['never ran', 'Codex: not reviewed'], ['is of an older head', 'Codex: not re-reviewed'], ['is still running', 'Codex: reviewing']]) {
  test(`a Codex review that ${state} never holds a draft`, () => assert.equal(holdOf({...ready, labels: ['Claude: approved', label]}), ''));
}

test('a finished Codex review with open findings holds a draft', () => {
  assert.equal(holdOf({...ready, labels: ['Claude: approved', 'Codex: findings']}), 'Codex: findings');
});

test('the label and sweep workflows check out every script they run (the sweep failed on "Cannot find module" from its first run, 24 Dec 2026)', async () => {
  const {readFileSync} = await import('node:fs');
  for (const [name, least] of [['pr-labels-shared.yml', 3], ['ready-sweep.yml', 1]]) {
    const flow = readFileSync(new URL(`../../../../.github/workflows/${name}`, import.meta.url), 'utf8');
    const sparse = new Set([...flow.matchAll(/^ {12}(tools\/[\w.-]+)/gm)].map(found => found[1]));
    const runs = [...new Set([...flow.matchAll(/(?:node|python3) (tools\/[\w.-]+)/g)].map(found => found[1]))];
    assert.ok(runs.length >= least, `${name}: the steps were read`);
    for (const script of runs) assert.ok(sparse.has(script), `${name}: ${script} runs but is not in the sparse checkout`);
  }
});

test('the one sweep flips with the CI app\'s token for exactly the four repos, pull requests and contents only, never on a PR\'s code', async () => {
  const {readFileSync} = await import('node:fs');
  const flow = readFileSync(new URL('../../../../.github/workflows/ready-sweep.yml', import.meta.url), 'utf8');
  assert.ok(!/pull_request/.test(flow.split('\npermissions:')[0]), 'no PR trigger: only main\'s own code holds the key');
  assert.match(flow, /repositories: jobadabra,jobadabra-web,jobadabra-phone,jobadabra-lab\n/);
  assert.deepEqual([...flow.matchAll(/permission-([\w-]+):/g)].map(found => found[1]), ['pull-requests', 'contents']);
  assert.match(flow, /GH_FLIP_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/);
});

test('a refused flip warns with the PR\'s name and does not throw, so the sweep goes on', () => {
  const said = [];
  markReady('o/r', {number: 7, head: {sha: head}}, {}, () => { throw new Error('Resource not accessible by integration\nmore'); }, line => said.push(line));
  assert.deepEqual(said, ['::warning::o/r #7: ready by the rule, but GitHub refused to mark it ready: Resource not accessible by integration']);
});
