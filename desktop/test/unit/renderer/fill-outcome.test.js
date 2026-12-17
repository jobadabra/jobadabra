// The four "Form filled" notices the owner saw (17 Dec 2026), from the app log's shapes: one outcome for the notice and the Applying card.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillOutcome} from '../../../renderer/fill-outcome.js';

test('a sign-in page is "sign in", never "Form filled", whatever the tally says', () => {
  // atoz-login, 18:50: "fields: 1 filled, 1 left" (Email), the panel's role account, "dead end: account … no way forward"
  assert.equal(fillOutcome({event: {filled: 1, left: 1}, state: {account: true, total: 2, left: 1}}).kind, 'signin');
  assert.equal(fillOutcome({event: {filled: 1, left: 1}, state: {page: 'account', total: 0}}).kind, 'signin');
  assert.equal(fillOutcome({event: {filled: 1, left: 0}, session: {stuck: 'account'}}).kind, 'signin');
});

test('nothing filled is "could not fill", never a success', () => {
  assert.equal(fillOutcome({event: {filled: 0, left: 0}}).kind, 'none');
  assert.equal(fillOutcome({event: {filled: 0, left: 3}}).kind, 'none');
});

test('the robot check left is named, from the panel, not the raw 25-of-25 tally', () => {
  // GitLab, 18:50:20: "fields: 25 filled, 0 left"; the panel: 16 of 17 required, "Confirm you are not a robot" left
  const outcome = fillOutcome({event: {filled: 25, left: 0}, state: {total: 17, left: 1, ready: false, missing: ['Confirm you are not a robot']}});
  assert.deepEqual(outcome, {kind: 'left', done: 16, total: 17, count: 1, names: ['Confirm you are not a robot']});
});

test('the counts are the Applying card\'s: 7 of 12 required, 5 left', () => {
  // nebius: the tally said "5 filled, 6 left"; the Applying card "7 of 12 required, 5 remaining"
  const outcome = fillOutcome({event: {filled: 5, left: 6}, state: {total: 12, left: 5, pending: ['Visa', 'Notice period', 'Salary', 'Start date', 'Why us']}});
  assert.equal(outcome.kind, 'left');
  assert.deepEqual([outcome.done, outcome.total, outcome.count], [7, 12, 5]);
});

test('ready is done; the AI\'s "needs you" alone is one thing left, named', () => {
  assert.deepEqual(fillOutcome({state: {total: 9, left: 0, ready: true}}), {kind: 'done', done: 9, total: 9, count: 0, names: []});
  assert.deepEqual(fillOutcome({state: {total: 9, left: 0, ready: false, needs: 'Accept the privacy notice'}}).names, ['Accept the privacy notice']);
  assert.equal(fillOutcome({state: {total: 9, left: 0, ready: false, needs: '1'}}).count, 1, 'an unnamed need still counts');
});

test('with no panel report yet, the tally decides', () => {
  assert.equal(fillOutcome({event: {filled: 4, left: 0}}).kind, 'done');
  assert.deepEqual(fillOutcome({event: {filled: 4, left: 2}}), {kind: 'left', done: 4, total: 6, count: 2, names: []});
});
