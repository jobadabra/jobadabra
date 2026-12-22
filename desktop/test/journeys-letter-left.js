// A135 scenario: a form that asks for a cover letter the app has not got ready, from the panel's report to the drawer's count, registered by journeys.test.js (it sits at its size limit).
// Owner's live test of 0.9.87: the panel said the letter still needed work, the drawer never did. Owner, 22 Dec 2026, via coordinator 27: "Ship, and count it (Recommended)".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {letterLeft, noteLetter, onLetterChange} from '../renderer/letter-open.js';

test('scenario A135: a letter the form asks for and the app has not got ready is one more left in the drawer until it is ready, and the drawer draws again each time', () => {
  review._reset();
  review.report([{id: 'l1', url: 'https://jobs.example.test/apply/2', company: 'Nimbus Labs', startedAt: '2026-12-22T10:00:00Z'}],
    {url: 'https://jobs.example.test/apply/2', title: 'Apply', session: 'l1', left: 3, total: 9, watch: [], letterAsked: true});
  const state = review.allStates()[0];
  assert.equal(state.letterAsked, true, 'the app keeps that the form asks for a letter');
  const drawn = [];
  onLetterChange(item => drawn.push(item.id));
  noteLetter({id: 'l1'}, state.letterAsked && true);   // the letter row's check: the app's letter is not ready
  assert.equal(letterLeft('l1'), 1, 'one more left');
  noteLetter({id: 'l1'}, true);
  noteLetter({id: 'l1'}, false);   // the person made the letter: ready now
  assert.deepEqual([letterLeft('l1'), drawn], [0, ['l1', 'l1']], 'drawn again only when it changed');
});
