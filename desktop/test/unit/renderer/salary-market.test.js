// Scoped salary editing selects the Profile fact for the job's own market.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {salaryForJob} from '../../../renderer/salary-market.js';

install();
const {answerControl} = await import('../../../renderer/question-control.js');
const question = {key: 'salary-question', question: 'What are your salary expectations?', format: {kind: 'salary', control: 'salary'}, proposal: '140000 CHF/year gross'};
const berlin = {label: 'Salary expectation, Berlin', value: '105000 EUR/year', key: 'berlin-fact', details: {where: 'Availability & compensation'}};
const germany = {label: 'Salary expectation, Germany', value: '110000 EUR/year gross', key: 'germany-fact'};
const generic = {label: 'Salary expectation', value: '140000 CHF/year gross', key: 'generic-fact'};
const job = {location: 'Berlin, Germany', work_mode: 'hybrid'};

test('the Berlin job picks its market over a national or generic amount, in either row order', () => {
  for (const facts of [[generic, germany, berlin], [berlin, germany, generic]]) {
    const shown = salaryForJob(question, job, facts);
    assert.equal(shown.proposal, '105000 EUR/year');
    assert.equal(shown.answerKey, berlin.key);
    const control = answerControl(shown.format, shown.proposal, () => {}, {ariaLabel: shown.question});
    assert.equal(control.querySelector('input').value, '105000');
    assert.deepEqual(control.querySelectorAll('select').map(select => select.value), ['EUR', 'year', '']);
    assert.equal(control.complete, false);
    const [, , basis] = control.querySelectorAll('select');
    basis.value = 'gross';
    basis.dispatch('change');
    assert.equal(control.complete, true);
    assert.equal(control.value, '105000 EUR/year gross');
  }
});

test('a scoped generic, mismatched currency, remote role or disputed market never borrows a regional salary', () => {
  assert.equal(salaryForJob(question, job, [generic]).proposal, '');
  assert.equal(salaryForJob(question, {...job, work_mode: 'remote'}, [berlin]).proposal, '');
  assert.equal(salaryForJob({...question, question: 'Expected salary in USD monthly'}, job, [berlin]).proposal, '');
  assert.equal(salaryForJob(question, job, [berlin, {...berlin, value: '115000 EUR/year'}]).proposal, '');
  assert.equal(salaryForJob(question, {location: 'Hamburg, Germany'}, [berlin, germany]).answerKey, germany.key);
  assert.equal(salaryForJob(question, null, [berlin]), question);
});
