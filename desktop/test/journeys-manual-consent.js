// Apply review holds manual agreements separately through the last answer and the final page check.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {listWords} from '../renderer/session-summary.js';

test('scenario: the last answer is filled while the employer still needs a manual agreement', () => {
  review._reset();
  const session = {id: 'agree', url: 'https://jobs.example.test/roles/8'};
  const form = {session: session.id, url: session.url, total: 2, manual: ['I agree'], needs: 'I agree'};
  for (const pending of [['Expected pay', 'I agree'], ['I agree']]) {
    review.report([session], {...form, left: pending.length, pending});
    const [state] = review.allStates();
    const card = listWords({open: pending.length, manual: state.manual.length, needs: state.needs});
    assert.equal(state.ready, false);
    assert.match(card.title, /1 in the form/);
    assert.equal(card.status, 'Needs you: I agree');
  }
  review.report([session], {...form, left: 0, pending: [], manual: []});
  assert.equal(review.allStates()[0].ready, false, 'a judge-only blocker still vetoes completion');
  review.report([session], {...form, left: 0, pending: [], manual: [], needs: ''});
  assert.equal(review.allStates()[0].ready, true, 'only the reported state of the form can complete the handoff');
  review._reset();
});

// A163, 22 Dec 2026 (met live): a required "may we keep your data for future openings" menu ended with no pick, though the person's setting accepts consents.
test('scenario: a data-retention consent menu is answered with its yes; unclear stays open and the switch off leaves it alone', async () => {
  const {pickChoice} = await import('../lib/server-pages.js');
  const options = ['Yes, I consent.', 'No, I do not consent.'], body = {label: 'Do you consent to us keeping your data for future openings?', value: 'Accept this privacy notice or application terms', options, consent: true};
  const storage = (acceptConsents = true) => ({settings: () => ({acceptConsents}), appPath: () => '/nonexistent', userData: () => '/nonexistent'});
  const client = (choice, agreement) => ({messages: {create: async () => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({choice, agreement})}]})}});
  assert.equal((await pickChoice(storage(), body, {client: client(options[0], true)})).choice, 'Yes, I consent.');
  assert.equal((await pickChoice(storage(), body, {client: client(options[1], false)})).choice, '', 'never a No by itself');
  assert.equal((await pickChoice(storage(false), body, {client: client(options[0], true)})).choice, '');
});
