// The one next step of a Needs you row and its section (renderer/next-step.js; owner's rule of 20 Dec 2026, via coordinator 27). Pure.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {SECTIONS, STEPS, buttonOf, lineOf, needSections, nextStep, sectionOf} from '../../../renderer/next-step.js';
import {SUPPORTED_LOCALES, setLocale} from '../../../i18n/index.js';

const held = (reason, more = {}) => ({id: reason, kind: 'form', status: 'input', background: {mode: 'fill', state: reason.startsWith('captcha_') ? 'manual_submit_required' : 'needs_user_handoff', reason, ...more}});
const stepOf = (item, facts) => nextStep(item, facts)[0];

test('a captcha says solve the check and a sign-in wall says sign in, never "finish the form"', () => {
  for (const reason of ['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']) assert.equal(stepOf(held(reason)), 'SolveCheck', reason);
  for (const reason of ['sign_in_required', 'linkedin_signed_out']) assert.equal(stepOf(held(reason)), 'SignIn', reason);
});

test('a Submit pressed with no confirmation asks whether it was sent, whatever else is known: no other step may send it twice', () => {
  for (const more of [{}, {kept: true}, {kept: false}]) assert.equal(stepOf(held('submission_outcome_unknown', more), {gone: true, left: 2, ticks: 2, ready: true}), 'ConfirmSent', JSON.stringify(more));
});

test('a stopped or closed form goes on from what was kept, and says fill it again only when nothing was', () => {
  for (const reason of ['stopped', 'cancelled', 'app_closed', 'app_updated']) {
    assert.equal(stepOf(held(reason, {kept: true})), 'Continue', reason);
    for (const kept of [false, undefined]) assert.equal(stepOf(held(reason, {kept})), 'FillAgain', `${reason}, kept ${kept}`);
  }
});

test('only agreements left is one tick; an agreement beside a question is still a question', () => {
  const item = held('incomplete_or_uncertain');
  assert.deepEqual(nextStep(item, {left: 1, ticks: 1}), ['Tick', {count: 1}]);
  assert.deepEqual(nextStep(item, {left: 3, ticks: 1, form: {pending: ['Notice period', 'Salary']}}), ['AnswerNamed', {question: 'Notice period', count: 1}]);
});

test('fields left that no one can name are finished on the form, never an Answer button with nothing to answer', () => {
  assert.deepEqual(nextStep(held('incomplete_or_uncertain'), {left: 2}), ['FinishForm', {count: 2}]);
  assert.equal(stepOf({id: 'c', kind: 'form', status: 'done', inChrome: true}, {left: 2}), 'Answer', 'a form in Chrome keeps its count');
});

test('a closed posting is not a form to finish', () => assert.equal(stepOf(held('posting_gone')), 'PostingClosed'));

test('every step a row can get has a section: the ones turnAction names, and this file\'s own', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pipeline-stage.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export function turnAction'), source.indexOf('export function nextLine')) + source.slice(source.indexOf('const answerOr'), source.indexOf('const askedCount'));
  const named = [...new Set([...body.matchAll(/'([A-Z][A-Za-z]+)'/g)].map(found => found[1]))];
  assert.ok(named.length >= 10, `read ${named.length} steps from turnAction: ${named.join(', ')}`);
  for (const step of [...named, ...STEPS]) assert.ok(SECTIONS.includes(sectionOf(step)), step);
  assert.throws(() => sectionOf('Unheard'), /no section/);
});

test('the sections go from the easiest to the hardest, each job once, an empty section left out', () => {
  const entry = (id, step, fit) => ({item: {id}, step, fit});
  const entries = [entry('restart', ['FillAgain', {}], 95), entry('unsure', ['ConfirmSent', {}], 40), entry('three', ['Answer', {count: 3}], 90), entry('one-low', ['Answer', {count: 1}], 60),
    entry('one-high', ['Answer', {count: 1}], 80), entry('sign', ['SignIn', {}], undefined), entry('check', ['SolveCheck', {}], 70)];
  const found = needSections(entries).map(({name, rows}) => [name, rows.map(({item}) => item.id)]);
  assert.deepEqual(found, [['one', ['check', 'sign']], ['answer', ['one-high', 'one-low', 'three']], ['restart', ['unsure', 'restart']]]);
  assert.deepEqual(needSections([entries[0]]).map(({name}) => name), ['restart']);
  assert.deepEqual(needSections([]), []);
});

test('every step has a button and a line in every language, never a raw key', () => {
  const samples = STEPS.flatMap(step => (step === 'AnswerNamed' ? [[step, {question: 'Notice period', count: 0}], [step, {question: 'Notice period', count: 2}]] : [[step, {count: 2}]]));
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      for (const step of samples) for (const words of [buttonOf(step), lineOf(step)]) assert.ok(words && !/pagesNextStep|[{}]/.test(words), `${locale} ${step[0]}: ${words}`);
    }
  } finally { setLocale('en'); }
  assert.equal(buttonOf(['AnswerNamed', {question: 'x', count: 0}]), 'Answer');
  assert.equal(lineOf(['AnswerNamed', {question: 'Notice period', count: 0}]), '1 question: “Notice period”');
  assert.equal(lineOf(['AnswerNamed', {question: 'Expected salary', count: 2}]), '3 questions, first: “Expected salary”');
});
