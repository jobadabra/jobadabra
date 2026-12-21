// A long question is keyed by its first 120 characters; the whole wording is shown and sent back where it is one question's alone (A114).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';
import {askedItems} from '../../../renderer/asked-items.js';
import {fullWordings, shownQuestion, wholeOf} from '../../../renderer/full-question.js';

const LEAD = 'Please describe, with a concrete example from your own work, how you have designed a crawler that stays polite to the sites it';
const ONE = `${LEAD} reads while keeping its index fresh?`, TWO = `${LEAD} reads and what you would change today?`, KEY = ONE.slice(0, 120);
const reported = (id, labels) => {
  const sessions = [{id, url: 'https://jobs.example.test/a', title: 't', company: 'c', live: true}];
  review.report(sessions, {session: id, url: 'https://jobs.example.test/a', total: labels.length, left: labels.length, pending: labels});
  return review.allStates().find(state => state.id === id);
};

test('the report keeps the 120 key and carries the whole wording beside it', () => {
  const state = reported('long-1', [ONE, 'Phone']);
  assert.deepEqual(state.pending, [KEY, 'Phone']);
  assert.deepEqual(state.full, {[KEY]: ONE});
  assert.equal(review.fullLabel('long-1', KEY), ONE);
  assert.equal(review.fullLabel('long-1', 'Phone'), 'Phone');
  assert.equal(askedItems(state)[0].label, KEY);
  assert.equal(askedItems(state)[0].shown, ONE);
  assert.equal('full' in reported('short-1', ['Phone']), false);
});

test('two questions with the same first 120 characters have no one full wording: the key goes back as it is', () => {
  assert.equal(TWO.slice(0, 120), KEY);
  const state = reported('twins', [ONE, TWO]);
  assert.equal(state.full, undefined);
  assert.equal(review.fullLabel('twins', KEY), KEY);
  assert.deepEqual(fullWordings({pending: [ONE], asks: [{label: TWO}]}), {});
});

test('a report saved before this change shows a cut question ending at a word with "…", never as if complete', () => {
  const shown = shownQuestion(undefined, KEY);
  assert.ok(shown.endsWith('…') && ONE.startsWith(shown.slice(0, -1)) && ONE[shown.length - 1] === ' ', shown);
  assert.equal(shownQuestion(undefined, 'Phone'), 'Phone');
  assert.equal(review.fullLabel('never-reported', KEY), KEY);
  assert.equal(wholeOf({[`* ${KEY}`.slice(0, 120)]: `* ${ONE}`}, KEY), KEY, 'a key that is not this question is left alone');
});
