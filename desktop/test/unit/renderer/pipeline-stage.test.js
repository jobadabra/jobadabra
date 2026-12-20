// Applying as a pipeline (owner, 17 Dec 2026): every session state is in exactly one stage, the person's are under Needs you, and the badge's count is that stage.
import test from 'node:test';
import assert from 'node:assert/strict';

const {dockBucket, sessionUrgency} = await import('../../../renderer/session-state.js');
const {pipelineStage, stageCounts, nextLine, readyLine, turnAction, STAGES} = await import('../../../renderer/pipeline-stage.js');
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
  ['the app closed under its filled form', {kind: 'form', status: 'running', background: held('needs_user_handoff', {reason: 'app_closed', readyAt: 1})}, 'needs'],
  ['an update restarted the app under its form', {kind: 'form', status: 'running', background: held('needs_user_handoff', {reason: 'app_updated'})}, 'needs'],
  ['a form our server filled, only Submit left', {kind: 'form', status: 'done', background: held('needs_user_handoff', {reason: 'filled_on_server'})}, 'ready'],
  ['a form filled ahead, waiting for review', {kind: 'form', status: 'done', background: held('ready_for_review')}, 'ready'],
  // Owner, 18 Dec 2026 (via coordinator 27, "Only forward"): "something from 'Ready to send' can move only forward". A form that reached Ready (the store's readyToSendAt stamp) stays there
  // through every later state of its run, until it is sent: the check after its Submit press handing it back, a restart's restore, a page found closed, a press with no confirmation.
  ['a form from Ready to send whose Submit press brought a new question', {kind: 'form', status: 'running', background: held('needs_user_handoff', {reason: 'incomplete_or_uncertain', readyToSendAt: 5})}, 'ready'],
  ['a form from Ready to send reopened from its kept copy after a restart', {kind: 'form', status: 'running', live: true, background: held('queued', {readyToSendAt: 5, restored: true})}, 'ready'],
  ['a form from Ready to send whose page is gone', {kind: 'form', status: 'running', background: held('needs_user_handoff', {reason: 'app_closed', readyAt: 1, readyToSendAt: 5})}, 'ready'],
  ['a form from Ready to send pressed with no confirmation', {kind: 'form', status: 'input', background: held('needs_user_handoff', {reason: 'submission_outcome_unknown', readyToSendAt: 5})}, 'ready'],
  ['a form from Ready to send the employer confirmed', {kind: 'form', status: 'done', background: held('receipt_confirmed', {readyToSendAt: 5})}, 'sent'],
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

test('each row says who acts next: the app\'s state while it works, an action verb when it is the person\'s turn', () => {
  assert.equal(nextLine('filling', 'Applying'), 'Applying — working on it, nothing to do');
  assert.equal(nextLine('needs', 'Question for you', {id: 'q', status: 'input'}, {left: 1}), 'Your turn: answer 1 question');
  assert.equal(nextLine('needs', 'Ready for review', {id: 'r', kind: 'form', status: 'done'}, {ready: true}), 'Your turn: review and submit');
});

// The owner's verbs (17 Dec 2026: "Your turn: answer 1 question", "Your turn: review and submit"): one action for every Needs you case of CASES, read from facts, never the label.
const ACTIONS = {
  'Claude asks a question': 'answer its question',
  'a form handed back for an answer': 'finish the form',
  'a form ready for review in the hidden browser, not filled ahead': 'review and submit',
  'a sign-in the person has to do': 'sign in on the site',
  'the person pressed Stop': 'start it again or close it',
  'the site refused the sign-in': 'sign in on the site',
  'Claude stopped with an error': 'start it again or close it',
  'Submit pressed and no confirmation came back': 'say whether it was sent',
  'the app closed under its filled form': 'fill it again',
  'an update restarted the app under its form': 'fill it again',
};
test('every Needs you case has its action verb', () => {
  const needs = CASES.filter(([, , stage]) => stage === 'needs').map(([what]) => what);
  assert.deepEqual(needs.sort(), Object.keys(ACTIONS).sort(), 'a new Needs you case needs its verb');
  for (const [what, item] of CASES.filter(([, , stage]) => stage === 'needs')) assert.equal(nextLine('needs', '', {id: what, ...item}), `Your turn: ${ACTIONS[what]}`, what);
});

test('the facts of the window lead: a closed tab, a judged-ready form, the fields still empty (the drawer\'s own count)', () => {
  const form = {id: 'f', kind: 'form', status: 'running', live: true};
  assert.deepEqual(turnAction(form, {gone: true}), ['ReopenForm', {}]);
  assert.deepEqual(turnAction(form, {ready: true}), ['ReviewSubmit', {}]);
  assert.deepEqual(turnAction(form, {left: 2}), ['Answer', {count: 2}]);
  assert.equal(nextLine('needs', '', form, {left: 2}), 'Your turn: answer 2 questions');
  assert.deepEqual(turnAction({...form, stuck: 'account', accountStep: 'sign_up'}), ['MakeAccount', {}]);
  assert.deepEqual(turnAction({...form, stuck: 'email'}), ['ConfirmEmail', {}]);
  assert.deepEqual(turnAction({...form, stuck: 'told'}), ['ReadPage', {}]);
});

test('the stages keep their order, and each has its own icon and tone', () => {
  assert.deepEqual(STAGES.map(stage => stage.name), ['filling', 'needs', 'ready', 'sent']);
  assert.equal(new Set(STAGES.map(stage => stage.icon)).size, 4);
  assert.deepEqual(STAGES.map(stage => stage.tone), ['info', 'warn', 'neutral', 'good']);
});

// The closed form (owner, 18 Dec 2026, sa's card: "Fill it again waits at Ready"): the app closed with its hidden browser, so no page is left to review or submit.
test('a form the app closed under never offers review or submit words, whatever the window judged', () => {
  for (const reason of ['app_closed', 'app_updated']) {
    const item = {id: reason, kind: 'form', status: 'running', live: true, background: {mode: 'fill', state: 'ready_for_review', reason, readyAt: 1}};
    for (const facts of [{}, {ready: true}, {left: 3}, {ready: true, left: 2}]) {
      const line = nextLine('needs', 'Ready for review', item, facts);
      assert.equal(line, 'Your turn: fill it again', `${reason} ${JSON.stringify(facts)}`);
      assert.doesNotMatch(line, /review|submit|answer/i);
    }
    assert.equal(pipelineStage(item), 'needs', `${reason}: a closed form is not Ready to send`);
  }
});

// Why (A01, the 0.9.71 retest; owner, 19 Dec 2026, "Ship it (Recommended)" on the row render): a held form names its first question and how many more, where the row only gave a number; a closed
// one still counts them (Fill it again asks each).
test('a background form that names its questions says them on its row: by name while held, by count once closed', () => {
  const asks = ['Do you require visa sponsorship?', 'What is your notice period?', '3 more fields'];
  const closed = {id: 'c', kind: 'form', status: 'input', background: {state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1, missing: asks}};
  assert.equal(nextLine('needs', '', closed), 'Your turn: answer 2 questions');
  const held = {id: 'h', kind: 'form', status: 'input', background: {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, pending: asks}};
  assert.equal(nextLine('needs', '', held), 'Your turn: answer “Do you require visa sponsorship?” and 1 more');
  assert.equal(nextLine('needs', '', {...closed, background: {...closed.background, missing: ['3 more fields']}}), 'Your turn: fill it again', 'nothing named: Fill it again, as before');
  assert.equal(nextLine('needs', '', {...held, status: 'running'}), 'Your turn: answer “Do you require visa sponsorship?” and 1 more', 'a held form whose session still runs names them too');
});

// Owner, 18 Dec 2026 (via coordinator 27, "Only forward"): a form from Ready to send stays there, and its row says what it waits on: sending, its kept copy reopening, a page that is gone,
// a press to confirm, questions the Submit press brought (answered in its drawer, Continue filling), or nothing (filled, waiting for Submit).
test('a Ready to send row says what its form waits on, and nothing while it only waits for Submit', async () => {
  const {readyLine} = await import('../../../renderer/pipeline-stage.js');
  const at = (state, extra = {}) => ({id: 'r', kind: 'form', status: 'running', background: held(state, {readyToSendAt: 5, ...extra})});
  assert.equal(readyLine(at('ready_for_review')), '', 'filled, only Submit left: the row\'s Review says it');
  assert.equal(readyLine(at('ready_for_review'), {sending: true}), 'Sending…');
  assert.equal(readyLine(at('queued', {restored: true})), 'Reopening the saved form…');
  assert.equal(readyLine(at('needs_user_handoff', {reason: 'app_closed', readyAt: 1})), 'The saved form is gone: open it in your browser to send it');
  assert.equal(readyLine(at('needs_user_handoff', {reason: 'submission_outcome_unknown'})), 'Say whether it was sent');
  // Codex review on #4917: the controller's background carries no questions; they are the form's own state (session-needs.js reviewStates), handed in as `form`.
  assert.equal(readyLine(at('needs_user_handoff', {reason: 'incomplete_or_uncertain'}), {form: {pending: ['Notice period?', 'Visa?']}}), 'Answer 2 questions to send it');
  assert.equal(readyLine(at('needs_user_handoff', {reason: 'incomplete_or_uncertain'})), 'Finish the form to send it');
  assert.equal(readyLine({id: 's', kind: 'form', status: 'done', background: held('needs_user_handoff', {reason: 'filled_on_server'})}), '', 'a form our server filled: its Open in my browser says it');
});

// Why (19 Dec 2026, owner's retest via 27): Chrome froze a form's background tab while its fill ran. The row asks the person to bring the tab to the front, under Needs you, not "nothing to do".
test('a form whose tab Chrome paused is the person\'s: Needs you, "bring its Chrome tab to the front"', () => {
  const filling = {id: 's1', status: 'running', live: true};
  assert.equal(pipelineStage(filling), 'filling');
  assert.equal(pipelineStage(filling, () => false, false, true), 'needs');
  assert.deepEqual(turnAction(filling, {paused: true}), ['FrontTab', {}]);
  assert.match(nextLine('needs', '', filling, {paused: true}), /bring its Chrome tab to the front/);
  assert.equal(stageCounts([filling], () => false, () => false, item => item.id === 's1').needs, 1);
  assert.equal(pipelineStage({...filling, live: false, status: 'done', outcome: 'submitted'}, () => false, false, true), 'sent', 'a submitted application stays sent');
});

// The owner's 0.9.71 retest, A03 (via coordinator 27): 9fin "stayed under Filling with 'nothing to do'" while its drawer asked one answer, then said "Ready: submit in Chrome".
test('a Chrome form whose fill ended with its form reported is under Needs you, as its drawer says; one still filling, or with no form seen yet, stays under Filling', async () => {
  const {pipelineStage} = await import('../../../renderer/pipeline-stage.js');
  const chrome = {id: 'c1', kind: 'form', status: 'done', url: 'https://jobs.example.test/9', stage: 'form'};
  assert.equal(pipelineStage(chrome, () => false, false, false, true), 'needs', 'an answer left, or only Submit: the person\'s turn');
  assert.equal(pipelineStage(chrome, () => false, false, false, false), 'filling', 'no form reported by its tab yet');
  assert.equal(pipelineStage({...chrome, status: 'running'}, () => false, false, false, true), 'filling', 'the extension still filling');
});

test('the badge counts a finished Chrome form under Needs you, as its row does (stageCounts forwards the form report)', async () => {
  const {stageCounts} = await import('../../../renderer/pipeline-stage.js');
  const chrome = {id: 'c1', kind: 'form', status: 'done', url: 'https://jobs.example.test/9', stage: 'form'};
  assert.equal(stageCounts([chrome], () => false, () => false, () => false, () => true).needs, 1);
  assert.equal(stageCounts([chrome], () => false, () => false).filling, 1, 'no form reported yet');
});

test('a file the person chose that is not known to be in the reopened form is named on its row, before any question', () => {
  const background = held('needs_user_handoff', {reason: 'incomplete_or_uncertain', fileLeft: 'my-best-cv.pdf'}), item = {kind: 'form', status: 'running', background};
  assert.equal(pipelineStage(item), 'needs');
  assert.match(nextLine('needs', '', item, {left: 2}), /check that your file is attached: my-best-cv\.pdf/);
  assert.match(readyLine({...item, background: {...background, state: 'ready_for_review', readyToSendAt: 5}}), /^Check that your file is attached: my-best-cv\.pdf$/);
  assert.equal(turnAction({...item, background: held('needs_user_handoff', {reason: 'submission_outcome_unknown', fileLeft: 'my-best-cv.pdf'})})[0], 'ConfirmSent', 'a pressed Submit comes first');
  assert.notEqual(turnAction({...item, background: held('needs_user_handoff', {reason: 'app_closed', fileLeft: 'my-best-cv.pdf'})})[0], 'CheckFile', 'a form the app knows is closed has no page to check');
  assert.match(nextLine('needs', '', {...item, background: {...background, fileLeft: true}}), /check that your file is attached$/, 'a list that cannot be read has no name to say');
});

// Why (A01's journey, 19 Dec 2026): a Full automation job counting down to its own Submit stayed in Needs you as "Your turn: review and submit", while its drawer said "Submitting in 1:10".
// Its process had handed over once (status 'input') or ended ('done'); the run's own state says the app is at work.
test('a job counting down to its own Submit, or submitting, is the app at work, whatever its process status', () => {
  for (const status of ['running', 'input', 'done']) for (const state of ['waiting_to_submit', 'submitting']) {
    const item = {id: 'a', kind: 'form', status, background: {mode: 'auto', state, reason: '', readyAt: 1, dueAt: 9e15}};
    assert.equal(pipelineStage(item, () => false, true, false, true), 'filling', `${status} ${state}`);
    assert.equal(dockBucket(item), 'active', `the dock says the same: ${status} ${state}`);
    assert.equal(sessionUrgency(item, true), 2, `and the menu counts it as working: ${status} ${state}`);
    assert.equal(pipelineStage({...item, background: {...item.background, state: 'needs_user_handoff', reason: 'stopped'}}), 'needs', 'stopped, it is the person\'s again');
  }
});
