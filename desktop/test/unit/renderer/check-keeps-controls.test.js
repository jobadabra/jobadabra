// A195 (owner's beta, 22 Dec 2026): a site check waiting on the form left the drawer with three question names and nothing to answer them with, while the list row said "Answer".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sessionCard} from '../../../renderer/live-card.js';
import {nextStep, readyStep} from '../../../renderer/next-step.js';

const form = {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', mode: 'fill', check: true, pending: ['Location (City)'], manual: [], asks: [{label: 'Location (City)', type: 'text', options: []}], proposals: []};
const item = {id: 'e1', company: 'Lakeside Payments', stage: 'needs', background: form};

test('a held form with a site check asks its questions with their controls, the check still first', () => {
  const card = sessionCard(item, {asks: 1, open: 1, left: 1, check: true});
  assert.equal(card.kind, 'check');
  assert.equal(card.answers, true);
  const taken = sessionCard({...item, background: {...form, state: 'ready_for_review', reason: ''}}, {asks: 1, open: 1, left: 1, check: true});
  assert.equal(taken.kind, 'check');
  assert.equal(taken.answers, undefined, 'a page that takes no answers from here keeps the names');
});

test('the row names the same step as the drawer while the check stands', () => {
  assert.equal(nextStep(item, {form})[0], 'SolveCheck');
  assert.equal(readyStep({...item, background: {...form, state: 'ready_for_review', reason: ''}}, {form})[0], 'SolveCheck');
  assert.notEqual(nextStep(item, {form: {...form, check: false}})[0], 'SolveCheck');
  assert.notEqual(nextStep(item, {form, closed: true})[0], 'SolveCheck', 'a closed form has no page to solve it on');
});
