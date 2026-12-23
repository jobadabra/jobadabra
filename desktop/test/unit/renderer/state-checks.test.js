// States that cannot be on the rows of Applying (renderer/state-checks.js): each planted failure is found once with its check and code, and the rows a healthy app draws stay silent. The steps come from the app's own
// next-step.js on the session shapes of integration/app/screen-one-state.test.js, so a changed step reaches these tests too.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {STEPS, nextStep, readyStep, sectionOf} from '../../../renderer/next-step.js';
import {pipelineStage} from '../../../renderer/pipeline-stage.js';
import {CHECKS, brokenRules, createStateChecks} from '../../../renderer/state-checks.js';

const HANDED = 'needs_user_handoff', MIN = 60_000;
/** A row as pages/state-watch.js makes it, its stage and step read by the app's own code; `more` plants what the app got wrong. */
function row(background, {facts = {}, item = {}, ...more} = {}) {
  const session = {id: 's1', kind: 'form', status: 'done', stuck: '', background: background && {mode: 'fill', state: HANDED, reason: '', readyAt: 0, readyToSendAt: 0, manualOverride: true, ...background}, ...item};
  const known = {gone: false, paused: false, left: 0, closed: false, ...facts}, stage = pipelineStage(session, () => known.gone, false, known.paused, !!facts.total);
  const step = stage === 'needs' ? nextStep(session, known)[0] : stage === 'ready' ? readyStep(session, known)[0] : '';
  return {id: session.id, stage, step, left: known.left, total: facts.total || 0, closed: known.closed || known.gone, jobAsks: false, sending: false, stuck: session.stuck, cancelling: false, background: session.background, ...more};
}
const READY = {state: 'ready_for_review', readyAt: 1, readyToSendAt: 1, manualOverride: false};
/** What is reported when these rows stay on screen for `ms`, read every 5 s from a minute after the start. */
function stay(rows, ms = 2 * MIN, from = MIN) {
  const checks = createStateChecks(), found = [];
  for (let at = from; at <= from + ms; at += 5000) found.push(...checks.read(rows, at).found);
  return found;
}
const told = rows => stay(rows).map(({check, code}) => [check, code]);

test('A69: a form in Ready to send with a required field open again, or whose step is an answer, is told once', () => {
  assert.deepEqual(told([row({...READY, restored: true}, {facts: {left: 1, total: 8}})]), [['ready-open-question', 'fields-left']]);
  assert.deepEqual(told([row({...READY, reason: 'incomplete_or_uncertain'}, {stage: 'ready', step: 'AnswerNamed'})]), [['ready-open-question', 'answer-named']], 'the row as 0.9.78 drew it');   // words-ok: our own hand-off reason id
});

test('A56: "Was it sent?" where no form was reached is told once, in Applying and on the Jobs row', () => {
  assert.deepEqual(told([row({reason: 'submission_outcome_unknown'})]), [['sent-asked-no-press', 'confirm-sent']]);   // words-ok: our own hand-off reason id
  assert.deepEqual(told([row({reason: 'no_form'}, {jobAsks: true})]), [['sent-asked-no-press', 'was-it-sent']]);   // words-ok: our own hand-off reason id
});

test('A52: a step on a page that is closed, or "bring its tab to the front" after the run ended, is told once', () => {
  assert.deepEqual(told([row(null, {facts: {paused: true}, stuck: 'other', step: 'FrontTab'})]), [['step-without-page', 'front-tab']], 'the row as 0.9.78 drew it: the tab still open, the run over');
  assert.deepEqual(told([row({reason: 'captcha_runtime', state: 'manual_submit_required'}, {closed: true})]), [['step-without-page', 'solve-check']]);   // words-ok: our own hand-off reason id
});

test('the rows a healthy app draws stay silent', () => {
  const healthy = {   // words-ok: our own hand-off reason ids below
    'stopped, nothing kept': row({reason: 'stopped', kept: false}), 'stopped, kept': row({reason: 'stopped', kept: true}), 'a check on its open page': row({reason: 'captcha_runtime', state: 'manual_submit_required'}),
    'a check whose page closed': row({reason: 'captcha_runtime', state: 'manual_submit_required'}, {facts: {closed: true}}), 'a sign-in': row({reason: 'sign_in_required'}), 'questions left': row({reason: 'incomplete_or_uncertain', missing: ['A', 'B']}, {facts: {left: 2, total: 9}}),
    'pressed with no confirmation': row({reason: 'submission_outcome_unknown', readyAt: 1}), 'pressed by the person on a form that was read': row({reason: 'submission_outcome_unknown'}, {facts: {total: 8}}),
    'pressed by our servers': row({reason: 'submission_outcome_unknown', mode: 'auto'}), 'no form found': row({reason: 'no_form'}), 'ready': row(READY, {facts: {total: 8}}), 'ready, page closed': row(READY, {facts: {total: 8, left: 1, closed: true}}),
    'ready, a file the person chose': row({...READY, fileLeft: 'cv.pdf'}, {facts: {left: 1, total: 8}}), 'ready, a file never confirmed': row({...READY, held: ['file_not_in']}, {facts: {left: 1, total: 8}}),
    'ready, a draft to read': row(READY, {step: 'ReadDraft', left: 1}), 'ready, the app closed': row({...READY, state: HANDED, reason: 'app_closed'}), 'filled by our servers': row({reason: 'filled_on_server'}),
    'Chrome paused its tab during a fill': row(null, {facts: {paused: true}, item: {status: 'running', live: true}}), 'its Chrome tab closed': row(null, {facts: {gone: true}}), 'its Chrome tab closed after the run ended': row(null, {facts: {gone: true}, item: {stuck: 'other'}}),
  };
  for (const [name, one] of Object.entries(healthy)) assert.deepEqual(told([one]), [], name);
});

test('never during a fill or a send, nor in the first minute after the start', () => {
  const broken = row({...READY}, {facts: {left: 1, total: 8}});
  for (const state of ['queued', 'preflight', 'filling', 'waiting_to_submit', 'submitting', 'cloud']) assert.deepEqual(brokenRules({...broken, background: {...broken.background, state}}), [], state);   // words-ok: our own states, not page knowledge
  assert.deepEqual([brokenRules({...broken, sending: true}), brokenRules({...broken, cancelling: true})], [[], []]);
  assert.deepEqual(stay([broken], MIN - 10_000, 5000), []);
});

test('it must hold on two readings 5 s apart, a minute for a reopened form; one good reading, another code or a sleep starts it over', () => {
  const broken = row(READY, {facts: {left: 1, total: 8}}), fine = row(READY, {facts: {total: 8}}), at = (checks, now, one = broken) => checks.read([one], MIN + now);
  const once = createStateChecks();
  assert.deepEqual(at(once, 0), {found: [], waiting: true});
  assert.deepEqual(at(once, 4000), {found: [], waiting: true});
  assert.deepEqual(at(once, 5000), {found: [{key: 's1', check: 'ready-open-question', code: 'fields-left', seconds: 5}], waiting: false});
  assert.deepEqual(at(once, 10_000), {found: [], waiting: false}, 'once per application');
  for (const between of [checks => at(checks, 3000, fine), checks => at(checks, 3000, {...broken, step: 'Tick'})]) {
    const checks = createStateChecks();
    at(checks, 0); between(checks); at(checks, 6000);
    assert.deepEqual(at(checks, 8000).found, []);
  }
  const slept = createStateChecks();
  at(slept, 0);
  assert.deepEqual(at(slept, 8 * 60 * MIN), {found: [], waiting: true}, 'the first look after a night');
  const reopened = {...broken, background: {...broken.background, restored: true}};
  assert.deepEqual(stay([reopened], 55_000), []);
  assert.equal(stay([reopened], MIN).length, 1);
});

test('the answer codes of Ready to send are next-step.js\'s own answer section', () => {
  const answer = STEPS.filter(step => sectionOf(step) === 'answer').map(step => step.replace(/(?!^)[A-Z]/g, letter => `-${letter}`).toLowerCase());
  assert.deepEqual(CHECKS['ready-open-question'].filter(code => !['fields-left', 'page-disagrees'].includes(code)).sort(), [...answer, 'refused'].sort());   // a refused one has nothing to answer, and still never sits in Ready to send
});

test('every code of a step is a step the app knows', () => {
  const steps = new Set([...STEPS, 'WasItSent'].map(step => step.replace(/(?!^)[A-Z]/g, letter => `-${letter}`).toLowerCase()));
  for (const check of ['ready-open-question', 'sent-asked-no-press', 'step-without-page']) for (const code of CHECKS[check]) assert.ok(['fields-left', 'page-disagrees'].includes(code) || steps.has(code), code);   // the other checks say their own words
});

// Why (A55, A66, and the rows of Filling nobody works on): the four checks that read what the window draws, not one row's step. Each planted failure is told once with its code; a healthy draw stays silent.
const TWO = {workStage: 'needs', jobsStep: 'Answer', applyingStep: 'Answer', jobStatus: 'saved', jobStage: 'Applying', starting: false};
test('A55: Jobs and Applying naming two steps for one application, or an applied job whose application is not sent, is told once', () => {
  assert.deepEqual(told([row(null, {...TWO, jobsStep: 'ReviewSubmit', applyingStep: 'StartAgain'})]), [['two-states', 'step-differs']]);
  assert.deepEqual(told([row(null, {...TWO, jobStatus: 'applied', jobStage: 'Applied'})]), [['two-states', 'applied-not-sent']]);
  for (const healthy of [TWO, {...TWO, jobsStep: '', applyingStep: 'StartAgain'}, {...TWO, jobStatus: 'applied', jobStage: 'Applying'}, {...TWO, jobStatus: 'applied', jobStage: 'Applied', workStage: 'sent'}, {...TWO, jobsStep: 'Answer', applyingStep: 'Apply', starting: true}, {...TWO, workStage: ''}]) assert.deepEqual(told([row(null, healthy)]), [], JSON.stringify(healthy));
});

test('A66: a tab whose number differs from the rows drawn under it is told once, in the direction it is off; a number or rows not there to read are no verdict', () => {
  const tab = (tabNumber, tabRows) => ({id: 'tab:needs', tabNumber, tabRows});
  assert.deepEqual(told([tab(3, 2)]), [['counter-rows', 'number-above']]);
  assert.deepEqual(told([tab(1, 2)]), [['counter-rows', 'number-below']]);
  assert.deepEqual([tab(2, 2), tab(0, 0), tab(null, 2), tab(2, null)].flatMap(one => told([one])), []);
});

test('A66: a cancelled job back in Needs you with nothing pressed since is told once', () => {
  assert.deepEqual(told([{id: 'cancelled:https://jobs.example/1', returned: true}]), [['cancelled-returns', 'back-in-needs']]);
  assert.deepEqual(told([{id: 'cancelled:https://jobs.example/1', returned: false}]), []);
});

test('a row in Filling that nothing works on is told after three awake minutes, and not before; a live session, a queued job and a fill at work are not', () => {
  const idle = row(null, {stage: 'filling', live: false});
  assert.deepEqual(stay([idle], 170_000), []);
  assert.deepEqual(stay([idle], 190_000).map(({check, code}) => [check, code]), [['filling-nobody', 'no-work']]);
  for (const healthy of [row(null, {stage: 'filling', live: true}), row({state: 'queued', manualOverride: false}, {stage: 'filling', live: false}), row({state: 'filling', manualOverride: false}, {stage: 'filling', live: false}), row(null, {stage: 'needs', live: false})]) assert.deepEqual(stay([healthy], 190_000), []);
});

test('a row a check judged and found nothing wrong on is one look, once per row and check; a broken row and a row at work are none', () => {
  const checks = createStateChecks(), fine = row(READY, {facts: {total: 8}}), broken = row(READY, {facts: {left: 1, total: 8}});
  checks.read([fine, {id: 'tab:needs', tabNumber: 2, tabRows: 2}], MIN);
  const first = checks.takeLooks();
  assert.equal(first['ready-open-question'], 1);
  assert.equal(first['counter-rows'], 1);
  checks.read([fine, {id: 'tab:needs', tabNumber: 2, tabRows: 2}], MIN + 1000);
  assert.deepEqual(checks.takeLooks(), {}, 'the same rows are not counted again');
  const other = createStateChecks();
  other.read([broken, {...fine, id: 's9', sending: true}, {id: 'tab:needs', tabNumber: 3, tabRows: 2}], MIN);
  const looks = other.takeLooks();
  assert.equal(looks['ready-open-question'], undefined, 'a broken row is no look, nor one being sent');
  assert.equal(looks['counter-rows'], undefined);
});

test('a row its rule does not judge is no look: an apply still starting, Full automation or our servers asked whether it was sent, a Ready row with no step, a step that is not on the form\'s page', () => {
  const looksOf = one => { const checks = createStateChecks(); checks.read([one], MIN); return checks.takeLooks(); };
  assert.equal(looksOf({id: 'a', workStage: 'needs', starting: true})['two-states'], undefined);
  assert.equal(looksOf({id: 'a', workStage: 'needs'})['two-states'], 1);
  assert.equal(looksOf({id: 'b', step: 'ConfirmSent', total: 8, background: {mode: 'auto'}})['sent-asked-no-press'], undefined);
  assert.equal(looksOf({id: 'b', jobAsks: true, total: 8, background: {server: true}})['sent-asked-no-press'], undefined);
  assert.equal(looksOf({id: 'b', step: 'ConfirmSent', total: 8, background: {mode: 'fill'}})['sent-asked-no-press'], 1);
  assert.equal(looksOf({id: 'c', stage: 'ready', step: ''})['ready-open-question'], undefined);
  assert.equal(looksOf({id: 'd', stage: 'needs', step: 'Answer'})['step-without-page'], undefined);
  assert.equal(looksOf({id: 'd', stage: 'needs', step: 'Tick'})['step-without-page'], 1);
});
