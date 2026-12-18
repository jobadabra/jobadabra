// A job-scoped salary review confirms the Profile row for its market, including the missing gross/net basis.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from './tiny-dom.js';

const question = {key: 'salary-question', question: 'What are your salary expectations?', format: {kind: 'salary', control: 'salary'}, proposal: '140000 CHF/year gross'};
const berlin = {label: 'Salary expectation, Berlin', value: '105000 EUR/year', key: 'berlin-fact', details: {where: 'Availability & compensation'}};
const germany = {label: 'Salary expectation, Germany', value: '110000 EUR/year gross', key: 'germany-fact'};
const generic = {label: 'Salary expectation', value: '140000 CHF/year gross', key: 'generic-fact'};
const job = {location: 'Berlin, Germany', work_mode: 'hybrid'};

test('scenario: Apply readiness opens the Berlin salary and confirms it through the Berlin Profile key', async t => {
  const names = ['Node', 'Option', 'document', 'window', 'localStorage'];
  const previous = names.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  t.after(() => names.forEach((key, at) => previous[at] ? Object.defineProperty(globalThis, key, previous[at]) : delete globalThis[key]));
  install();
  const {document, window} = globalThis;
  const calls = [];
  window.pilot = new Proxy({
    state: async () => ({}),
    openQuestions: async () => ({details: [], learned: calls.length ? [] : [question], salaryFacts: [generic, germany, berlin]}),
    answerQuestion: async (...args) => { calls.push(args); return {ok: true}; },
  }, {get: (all, key) => all[key] || (() => null)});
  for (const id of ['review-drawer-layer', 'review-panel']) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
  const {loadQuestions} = await import('../renderer/pages/jobs-questions.js');
  const {openQuestionReview, closeQuestionReview} = await import('../renderer/pages/question-review.js');
  try {
    await loadQuestions({force: true});
    await openQuestionReview({job: {...job, url: 'https://example.test/berlin-role', company: 'Fictional Employer'}, queue: 'learned', jobKeys: [question.key]});
    const control = document.getElementById('qr-control');
    const confirm = document.getElementById('qr-confirm');
    assert.equal(control.querySelector('input').value, '105000');
    assert.deepEqual(control.querySelectorAll('select').map(select => select.value), ['EUR', 'year', '']);
    assert.equal(confirm.disabled, true);
    const [, , basis] = control.querySelectorAll('select');
    basis.value = 'gross';
    basis.dispatch('change');
    confirm.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls.map(([key, value]) => [key, value]), [[berlin.key, '105000 EUR/year gross']]);
    assert.equal(document.getElementById('qr-control'), null, 'the answered editor closes');
  } finally {
    closeQuestionReview({away: true});
  }
});
