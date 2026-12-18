// An application can report different totals for the live page, the desktop checklist and the answer history.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {liveCard} from '../renderer/live-card.js';
import {formCounts, listWords} from '../renderer/session-summary.js';
import {t} from '../i18n/index.js';

test('scenario: the form header and checklist label the counts from their own reports', () => {
  const live = liveCard({state: 'filling'}, {fields: 11, filled: 8, left: []});
  const counts = formCounts({total: 8, left: 2, filled: [{label: 'Name'}, {label: 'Email'}]});
  const checklist = listWords({open: 2, counts});

  assert.equal(live.pill[0], 'Filling · 8 of 11 total fields');
  assert.equal(checklist.bar.title, '6 of 8 form items complete');
  assert.equal(t('pagesSessionSimple.filledAnswers', {count: counts.filled.length}), 'Recorded answers (2)');
});
