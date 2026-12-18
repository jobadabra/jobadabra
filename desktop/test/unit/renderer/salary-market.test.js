// Scoped salary editing selects the Profile fact for the job's own market.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {marketAsk, salaryForJob, settledMarket} from '../../../renderer/salary-market.js';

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

// Owner's 0.9.71 retest A11: "London" never matched "Salary expectation, United Kingdom"; the AI's market (lib/salary-markets.js) decides then.
test('a London job asks which fact is its market, then uses the one the AI named; unknown asks for the currency', () => {
  const uk = {label: 'Salary expectation, United Kingdom', value: '90000 GBP/year gross', key: 'uk-fact'};
  const london = {location: 'London', work_mode: 'hybrid'};
  assert.deepEqual(marketAsk(question, london, [generic, uk]), {place: 'London', labels: [generic.label, uk.label]});
  const before = salaryForJob(question, london, [generic, uk]);
  assert.equal(before.proposal, '');
  const control = answerControl(before.format, before.proposal, () => {}, {ariaLabel: before.question});
  assert.equal(control.querySelectorAll('select')[0].value, '', 'no currency is taken from the Profile while the market is unknown');
  const after = salaryForJob(question, london, [generic, uk], uk.label);
  assert.equal(after.proposal, uk.value);
  assert.equal(after.answerKey, uk.key);
  assert.equal(salaryForJob(question, london, [generic, uk], 'Salary expectation, Mars').proposal, '', 'a label that is no fact is no market');
  assert.equal(marketAsk(question, job, [berlin]), null, 'the words already decide: nothing is asked');
  assert.equal(marketAsk(question, {...london, work_mode: 'remote'}, [uk]), null);
});

test('a market answer that comes after the person typed is not applied (Codex review on #4930)', () => {
  assert.equal(settledMarket('Salary expectation, United Kingdom', false), 'Salary expectation, United Kingdom');
  assert.equal(settledMarket('Salary expectation, United Kingdom', true), '');
  assert.equal(settledMarket('', false), '');
});

test('the judged market is matched as it was sent: spaces collapsed and cut at 120 characters (review of #4930)', () => {
  const spaced = {label: 'Salary expectation,  United Kingdom', value: '90000 GBP/year gross', key: 'uk-spaced'};
  const long = {label: `Salary expectation, United Kingdom ${'x'.repeat(120)}`, value: '91000 GBP/year gross', key: 'uk-long'};
  const london = {location: 'London', work_mode: 'hybrid'};
  assert.equal(salaryForJob(question, london, [spaced], 'Salary expectation, United Kingdom').answerKey, 'uk-spaced');
  assert.equal(salaryForJob(question, london, [long], long.label.slice(0, 120)).answerKey, 'uk-long');
});
