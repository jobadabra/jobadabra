// A detail proposed for an empty field must be one of that field's own choices: the owner's 0.9.71 retest (A07) saw Geneva offered for a yes/no
// office-days question and a yes/no residence question. The form's report carries each empty choice field's options; the proposal meets them.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import * as review from '../../../lib/review.js';
import {onChoices, pickProposal} from '../../../renderer/proposal-pick.js';

const url = 'https://jobs.example.test/apply';
const office = 'Are you able to work from our Geneva office five days a week?', residence = 'Do you currently live in Switzerland?';

function reportOf(list) {
  const window = {}, document = {querySelectorAll: () => [], getElementById: () => null,
    documentElement: {getAttribute: name => (name === 'data-jobadabra-page' ? 'form' : '')}, title: 'Example'};
  runInNewContext(readFileSync(new URL('../../../../extension/page/review-payload.js', import.meta.url), 'utf8'), {window, document, location: {href: url}});
  const payload = window.__jobadabraReviewPayload({list, left: list.length, total: list.length}, [], {agree: /agree/i, find: () => null});
  review._reset();
  try {
    review.report([{id: 's1', url}], {...payload, session: 's1'});
    return review.allStates()[0];
  } finally { review._reset(); }
}

test('the form report carries each empty choice field\'s own options, cleaned; a text field and a filled one carry none', () => {
  const state = reportOf([
    {label: office, required: true, filled: false, category: '', choices: ['Yes', 'No']},
    {label: residence, required: true, filled: false, choices: ['Yes', 'No', '']},
    {label: 'City', required: true, filled: false, wants: 'location'},
    {label: 'Pronouns', required: false, filled: true, choices: ['She', 'He', 'They']},
  ]);
  assert.deepEqual(state.choices, [{label: office, options: ['Yes', 'No']}, {label: residence, options: ['Yes', 'No']}]);
});

test('a detail proposed for a Yes/No question meets the field\'s choices: Geneva is never offered as the answer', () => {
  const state = reportOf([{label: office, required: true, filled: false, category: '', choices: ['Yes', 'No']}]);
  const proposal = pickProposal({proposals: state.proposals, choices: state.choices, label: office, key: 'location', contact: {location: 'Geneva'}});
  assert.deepEqual(proposal.options, ['Yes', 'No'], 'the field\'s own choices, though the fill reported no proposal for it');
  assert.equal(onChoices(proposal, undefined).value, '', 'while the AI reads which choice means the same, nothing is offered');
  const none = onChoices(proposal, '');
  assert.equal(none.value, '', 'no choice means "Geneva": no proposal');
  assert.equal(none.original, 'Geneva');
  assert.equal(none.key, '', 'a pick on this row answers the question only: Use never saves "Yes" as the town (review of #4928)');
  assert.equal(pickProposal({proposals: [], choices: state.choices, label: 'City', key: 'location', contact: {location: 'Geneva'}}).value, 'Geneva', 'a field with no choices keeps the detail');
});

test('the session row passes the report\'s field choices to the proposal, apart from the AI\'s picks', () => {
  const source = readFileSync(new URL('../../../renderer/pages/need-proposal.js', import.meta.url), 'utf8');
  assert.match(source, /const \{proposals = \[\], knockouts = \[\], choices: fieldChoices = \[\]\} = reviewStates\.get\(item\.id\)/);
  assert.match(source, /pickProposal\(\{proposals, knockouts, choices: fieldChoices, label,/);
  assert.match(source, /choices\.has\(ask\)/, 'the module\'s map of the AI\'s picks keeps its own name');
});
