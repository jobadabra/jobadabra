// The counts of the knockout check (lib/knockout-counts.js): four endings apart and what the person did, as fixed words; never a question or an answer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EVENTS} from '../../../lib/analytics.js';
import {knockoutAnswered, knockoutsChecked, startKnockoutCounts} from '../../../lib/knockout-counts.js';

test('a checked form says its four counts and its engine, nothing else; a form with none is silent', () => {
  const sent = [];
  startKnockoutCounts((name, props) => sent.push([name, props]));
  knockoutsChecked({engine: 'api', knockouts: {agrees: 2, contradicts: 1, unsure: 0, noReply: 0, label: 'Right to work?'}, fields: 9});
  knockoutsChecked({engine: 'a new one', knockouts: {noReply: 1}});
  for (const quiet of [undefined, {}, {engine: 'api'}, {engine: 'api', knockouts: {agrees: 0}}]) knockoutsChecked(quiet);
  knockoutAnswered('used'); knockoutAnswered('my own words');
  assert.deepEqual(sent, [['knockout_check', {engine: 'api', agrees: 2, contradicts: 1, unsure: 0, no_reply: 0}], ['knockout_check', {engine: 'other', agrees: 0, contradicts: 0, unsure: 0, no_reply: 1}], ['knockout_answer', {act: 'used'}]]);
  for (const [name] of sent) assert.ok(EVENTS.includes(name), `${name} is on the list of events that may leave`);
});

test('a form with a permit question says how many the table answered and how many were asked, as counts only', () => {
  const sent = [];
  startKnockoutCounts((name, props) => sent.push([name, props]));
  knockoutsChecked({engine: 'api', permits: {answered: 2, asked: 1, label: 'Right to work?'}});
  assert.deepEqual(sent, [['work_table_answer', {engine: 'api', answered: 2, asked: 1}]]);
  assert.ok(EVENTS.includes('work_table_answer'));
});

test('a held permit question also says why, as counts', () => {
  const sent = [];
  startKnockoutCounts((name, props) => sent.push(props));
  knockoutsChecked({engine: 'api', permits: {answered: 0, asked: 1, why: {noCountry: 1, label: 'never'}}});
  assert.deepEqual(sent, [{engine: 'api', answered: 0, asked: 1, no_reading: 0, other_kind: 0, no_country: 1, table_silent: 0, words: 0, no_tick: 0}]);
});
