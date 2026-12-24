// Guard: a job's row shows a mark only when there is something particular to do or know, one icon means one thing, and the whole sentence stays one hover away (renderer/step-mark.js; owner, 23 Dec 2026).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/step-mark.js';
import {STEPS, WORKING, lineOf, nextStep} from '../../../renderer/next-step.js';
import {MEANS, UNMARKED, buttonTip, markOf} from '../../../renderer/step-mark.js';

const values = {question: 'Expected salary', count: 2, name: 'cv.pdf', url: 'https://jobs.example.test'};

test('every step is either marked or named as said by its button alone, and none loses its sentence', () => {
  for (const step of [...STEPS, ...WORKING, 'ReviewSend', 'ReadDraft']) {
    const mark = markOf([step, values]), line = lineOf([step, values]);
    assert.equal(!mark, UNMARKED.includes(step), step);
    assert.equal(mark ? mark.tip : buttonTip([step, values]), line, `${step}: the sentence is a tooltip`);
    if (mark) assert.ok(mark.text.split(' ').length <= 3, `${step}: "${mark.text}" is two or three words`);
  }
});

test('one meaning has one icon, and each icon exists', () => {
  const icons = Object.values(MEANS), drawn = readFileSync(new URL('../../../renderer/icons.js', import.meta.url), 'utf8');
  assert.equal(new Set(icons).size, icons.length);
  for (const name of icons) assert.match(drawn, new RegExp(`^\\s*'?${name}'?:`, 'm'), name);
});

test('the counts are the row\'s own, and an unknown one is never said as a number', () => {
  const said = (step, more = {}) => markOf([step, more]).text;
  assert.deepEqual([said('AnswerNamed', {question: 'a', count: 0}), said('AnswerNamed', {question: 'a', count: 2}), said('StillAsks', {question: 'a', count: 2}), said('Answer', {count: 4}), said('AnswerIt')], ['1 question', '3 questions', '2 questions', '4 questions', 'Questions']);
});

test('Continue and Apply stay bare, unless the site stands behind a check or a sign-in', () => {
  assert.deepEqual([markOf(['Continue', {fresh: true}]), markOf(['Apply', {}])], [null, null]);
  assert.equal(buttonTip(['Continue', {fresh: true}]), 'Goes on with your saved answers and CV');
  assert.deepEqual([markOf(['Continue', {siteCheck: true}]).text, markOf(['Apply', {check: true}]).text, markOf(['Apply', {account: true}]).text], ['Robot check', 'Robot check', 'Sign-in needed']);
  const saidNo = markOf(nextStep({background: {mode: 'fill', state: 'needs_user_handoff', reason: 'not_sent', manualOverride: true, kept: true}}));
  assert.deepEqual([saidNo.text, saidNo.tip], ['It wasn’t sent', 'Your answers are kept. Continue fills the same form again, then you press Send.'], 'A325: after "No, it wasn\'t" the row says why it is here again');
  assert.equal(markOf(['Reopening', {fresh: true}]).text, 'Starting…', 'nothing kept: no saved form is reopened');
});

test('every language has every word', () => {
  const keys = Object.keys(messages.en);
  for (const [locale, words] of Object.entries(messages)) for (const key of keys) assert.ok(words[key], `${locale}.${key}`);
});
