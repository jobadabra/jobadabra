// An unanswered office commitment reaches the desktop session as a personal choice, even when an old location suggestion is on the page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import * as review from '../lib/review.js';

test('scenario: a form report carries a personal commitment separately from a contact suggestion', () => {
  const label = 'Can you attend our office five days a week?';
  const window = {}, input = {dataset: {}};
  const document = {querySelectorAll: () => [], getElementById: () => input,
    documentElement: {getAttribute: name => name === 'data-jobadabra-page' ? 'form' : ''}, title: 'Example'};
  const url = 'https://example.test/apply';
  for (const script of ['categories.js', 'review-payload.js']) {
    runInNewContext(readFileSync(new URL(`../../extension/page/${script}`, import.meta.url), 'utf8'),
      {window, document, location: {href: url}});
  }
  window.__jobadabraMarkCategories([{field: 'office', category: 'office_commitment', use: 'kind'}], {office: {}});
  const list = [
    {label, required: true, filled: false, category: input.dataset.jobadabraCategory, wants: 'location'},
    {label: 'Home town', required: true, filled: false, wants: 'location'},
  ];
  const payload = window.__jobadabraReviewPayload({list, left: 2, total: 2}, [], {agree: /agree/i, find: () => null});
  review._reset();
  try {
    review.report([{id: 'example', url}], {...payload, session: 'example'});
    const state = review.allStates()[0];
    assert.deepEqual(state.personalChoices, [label]);
    assert.deepEqual(state.proposals.map(({label, key}) => ({label, key})), [{label: 'Home town', key: 'location'}]);
  } finally { review._reset(); }
});
