// Applying as a pipeline (owner, 17 Dec 2026): every session state is in exactly one stage, the person's are under Needs you, and the badge's count is that stage.
import test from 'node:test';
import assert from 'node:assert/strict';

const {pipelineStage, stageCounts, nextLine, STAGES} = await import('../../../renderer/pipeline-stage.js');
const held = (state, extra = {}) => ({mode: 'fill', state, reason: '', ...extra});

// One row per state the Applying list draws (session-state.js sessionState, background-status.js): the stage it must be in.
const CASES = [
  ['Claude filling the form', {status: 'running', live: true}, 'filling'],
  ['a hidden-browser job filling', {kind: 'form', status: 'running', live: true, background: held('filling')}, 'filling'],
  ['a hidden-browser job queued for its turn', {kind: 'form', status: 'running', live: true, background: held('queued')}, 'filling'],
  ['a queued job whose record also says it ended', {kind: 'form', status: 'running', endedAt: '2026-12-17T08:00:00Z', background: held('queued')}, 'filling'],
  ['an Apply-button form open in Chrome', {kind: 'form', status: 'done', live: false}, 'filling'],
  ['Claude asks a question', {status: 'input', live: false, question: 'Which notice period?'}, 'needs'],
  ['a form handed back for an answer', {kind: 'form', status: 'running', background: held('needs_user_handoff')}, 'needs'],
  ['a form ready for review in the hidden browser, not filled ahead', {kind: 'form', status: 'running', background: held('ready_for_review', {mode: 'auto'})}, 'needs'],
  ['a sign-in the person has to do', {kind: 'form', status: 'running', stuck: 'account', accountStep: 'sign_in'}, 'needs'],
  ['the person pressed Stop', {kind: 'form', status: 'running', stuck: 'stopped'}, 'needs'],
  ['the site refused the sign-in', {kind: 'form', status: 'running', accountState: 'refused'}, 'needs'],
  ['Claude stopped with an error', {status: 'failed', live: false, endedAt: '2026-12-17T08:00:00Z'}, 'needs'],
  ['Submit pressed and no confirmation came back', {kind: 'form', status: 'input', live: false, background: held('needs_user_handoff', {reason: 'submission_outcome_unknown'})}, 'needs'],
  ['a form our server filled, only Submit left', {kind: 'form', status: 'done', background: held('needs_user_handoff', {reason: 'filled_on_server'})}, 'ready'],
  ['a form filled ahead, waiting for review', {kind: 'form', status: 'done', background: held('ready_for_review')}, 'ready'],
  ['submitted', {status: 'done', outcome: 'submitted', live: false}, 'sent'],
  ['the employer confirmed the receipt', {kind: 'form', status: 'done', background: held('receipt_confirmed')}, 'sent'],
];

for (const [what, item, stage] of CASES) {
  test(`${what} is in ${stage}`, () => assert.equal(pipelineStage({id: what, ...item}), stage));
}

test('a form whose Chrome tab was closed is the person\'s: Needs you, never Filling', () => {
  const open = {id: 'f', kind: 'form', status: 'running', live: true};
  assert.equal(pipelineStage(open), 'filling');
  assert.equal(pipelineStage(open, () => true), 'needs');
});

test('a form judged ready to submit is the person\'s press: Needs you', () => {
  assert.equal(pipelineStage({id: 'r', kind: 'form', status: 'done', live: false}, () => false, true), 'needs');
});

test('every state is in exactly one stage, so the counts add up to the list (the badge is the needs count)', () => {
  const items = CASES.map(([what, item]) => ({id: what, ...item}));
  const counts = stageCounts(items);
  assert.equal(Object.values(counts).reduce((sum, n) => sum + n, 0), items.length);
  assert.deepEqual(Object.keys(counts).sort(), STAGES.map(stage => stage.name).sort());
  assert.equal(counts.needs, CASES.filter(([, , stage]) => stage === 'needs').length);
});

test('each row says who acts next, in the stage\'s own words', () => {
  assert.equal(nextLine('filling', 'Applying'), 'Applying — working on it, nothing to do');
  assert.equal(nextLine('needs', 'Question for you'), 'Your turn: Question for you');
});

test('the stages keep their order, and each has its own icon and tone', () => {
  assert.deepEqual(STAGES.map(stage => stage.name), ['filling', 'needs', 'ready', 'sent']);
  assert.equal(new Set(STAGES.map(stage => stage.icon)).size, 4);
  assert.deepEqual(STAGES.map(stage => stage.tone), ['info', 'warn', 'neutral', 'good']);
});
