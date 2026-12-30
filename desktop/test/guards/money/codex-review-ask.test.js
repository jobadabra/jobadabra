// Guard: money — each "@codex review" spends the owner's Codex allowance, so the PR-labels workflow asks for a re-review at most once per new head commit, and never where Codex reviews by itself.
// Why (18 Dec 2026, owner: "Ask after every push (Recommended)"): Codex's connector reviews a PR by itself only when it is opened; after a push it reviews only when asked, so every push left
// "Codex: not re-reviewed" (#4896, #4899, #4903 got no re-review; #4891 got one after each of its 4 asks). Pure: tools/codex-label.mjs askFor.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ASK, askFor} from '../../../../tools/codex-label.mjs';

const OLD = 'a'.repeat(40), HEAD = 'b'.repeat(40), PUSHED = '2026-12-18T10:00:00Z';
const summary = sha => ({user: {login: 'chatgpt-codex-connector[bot]'}, created_at: '2026-12-18T09:00:00Z',
  body: `Review <!-- codex-review-state:v1 ${JSON.stringify({code_review: {commit_sha: sha, status: 'completed', has_any_findings: false}})} -->`});
const pull = (over = {}) => ({state: 'open', draft: false, user: {type: 'User', login: 'GarryOne'}, head: {sha: HEAD}, ...over});
const ask = (sha, at = '2026-12-18T10:05:00Z', login = 'github-actions[bot]') => ({user: {login}, created_at: at, body: `@codex review\n\n<!-- codex-ask: ${sha} -->`});

test('the owner\'s case: a push past a reviewed commit asks once for the new head', () => {
  assert.equal(askFor(pull(), [summary(OLD)], PUSHED), true);
  assert.ok(ASK(HEAD).startsWith('@codex review') && ASK(HEAD).includes(HEAD), 'the ask names its head, so a rerun can see it');
});

test('never twice for the same head: our own ask, or anyone\'s "@codex review" after the push, is enough', () => {
  assert.equal(askFor(pull(), [summary(OLD), ask(HEAD)], PUSHED), false, 'a rerun of the same push');
  assert.equal(askFor(pull(), [summary(OLD), {user: {login: 'GarryOne'}, created_at: '2026-12-18T10:01:00Z', body: '@codex review please'}], PUSHED), false, 'the person asked already');
  assert.equal(askFor(pull(), [summary(OLD), {user: {login: 'GarryOne'}, created_at: '2026-12-18T09:30:00Z', body: '@codex review'}], PUSHED), true, 'an ask before this push was for an older head');
  assert.equal(askFor(pull(), [summary(OLD), ask(OLD, '2026-12-18T09:10:00Z')], PUSHED), true, 'our ask for the older head does not cover this one');
});

test('no ask where Codex reviews by itself, already reviewed this head, or should not be asked at all', () => {
  assert.equal(askFor(pull(), [], PUSHED), false, 'never reviewed: the connector reviews a PR when it opens');
  assert.equal(askFor(pull(), [summary(HEAD)], PUSHED), false, 'this head is reviewed');
  assert.equal(askFor(pull({draft: true, head: {sha: HEAD, ref: 'fixer/feedback-abc'}}), [summary(OLD)], PUSHED), false, "the AI fixer's draft");
  assert.equal(askFor(pull({state: 'closed'}), [summary(OLD)], PUSHED), false, 'a closed PR');
  assert.equal(askFor(pull({user: {type: 'Bot', login: 'dependabot[bot]'}}), [summary(OLD)], PUSHED), false, 'a bot\'s PR');
});

test('a draft is asked for its first review and after each push, once a head (owner, 24 Dec 2026: every PR opens as a draft)', () => {
  assert.equal(askFor(pull({draft: true}), [], PUSHED), true, 'a new draft: the connector does not review it by itself');
  assert.equal(askFor(pull({draft: true}), [summary(OLD)], PUSHED), true, 'a push to a draft');
  assert.equal(askFor(pull({draft: true}), [ask(HEAD)], PUSHED), false, 'asked already for this head');
  assert.equal(askFor(pull({draft: true}), [summary(HEAD)], PUSHED), false, 'this head is reviewed');
});

// Claude review on #4906: the commit's own time stood for the push, so an ask made after the commit but before its push (about the older head) hid the new head's re-review.
test('the push time is the head\'s first check suite, not the commit\'s own time', async () => {
  const {pushTimeOf} = await import('../../../../tools/codex-label.mjs');
  assert.equal(pushTimeOf([{created_at: '2026-12-18T10:02:00Z'}, {created_at: '2026-12-18T10:00:30Z'}], '2026-12-18T09:00:00Z'), '2026-12-18T10:00:30Z');
  assert.equal(pushTimeOf([], '2026-12-18T09:00:00Z'), '2026-12-18T09:00:00Z', 'no check suite yet: the commit\'s time');
  const early = {user: {login: 'GarryOne'}, created_at: '2026-12-18T09:30:00Z', body: '@codex review'};   // after the commit (09:00), before the push (10:00:30)
  assert.equal(askFor(pull(), [summary(OLD), early], pushTimeOf([{created_at: '2026-12-18T10:00:30Z'}], '2026-12-18T09:00:00Z')), true);
});

// Codex review on #4906: two quick pushes start two runs at once; each read the PR's live head, so both could ask for the same head. A run asks only for its own push's head, and only
// while that is still the PR's head: of two pushes, only the newer run asks.
test('two runs from two quick pushes ask once: only the run whose push is still the head', async () => {
  const {ask} = await import('../../../../tools/codex-label.mjs');
  const posts = [];
  const live = pull(), comments = [summary(OLD)];
  const run = (...args) => {
    if (args.includes('-f')) { posts.push(args.at(-1)); return '{}'; }
    const path = args[1];
    if (/\/pulls\/\d+$/.test(path)) return JSON.stringify(live);
    if (path.includes('/comments')) return JSON.stringify([comments]);
    if (path.includes('/check-suites')) return JSON.stringify({check_suites: [{created_at: PUSHED}]});
    return JSON.stringify({commit: {committer: {date: PUSHED}}});
  };
  assert.equal(ask('o/r', '1', run, OLD), false, 'the older push\'s run: its head is no longer the PR\'s');
  assert.equal(ask('o/r', '1', run, HEAD), true, 'the newer push\'s run asks');
  assert.equal(posts.length, 1);
});

// Why (30 Dec 2026, owner: "isn't codex being triggered automatically on PR creation?"): #5453 and #5455 sat at "Codex: not reviewed". askFor said yes, then ask() read the commit of a review that did not
// exist yet and threw, and the step's continue-on-error hid it. The test above asked only askFor.
test('a new draft Codex has never seen is asked, once', async () => {
  const {ask: askCodex} = await import('../../../../tools/codex-label.mjs');
  const comments = [];
  const run = (...args) => {
    if (args.includes('-f')) { comments.push({user: {login: 'github-actions[bot]'}, created_at: PUSHED, body: args.at(-1).replace(/^body=/, '')}); return '{}'; }
    const path = args[1];
    if (/\/pulls\/\d+$/.test(path)) return JSON.stringify(pull({draft: true}));
    if (path.includes('/comments')) return JSON.stringify([comments]);
    if (path.includes('/check-suites')) return JSON.stringify({check_suites: [{created_at: PUSHED}]});
    return JSON.stringify({commit: {committer: {date: PUSHED}}});
  };
  assert.equal(askCodex('o/r', '1', run, HEAD), true);
  assert.equal(askCodex('o/r', '1', run, HEAD), false, 'a rerun of the same opening');
  assert.deepEqual(comments.map(c => c.body), [ASK(HEAD)]);
});
