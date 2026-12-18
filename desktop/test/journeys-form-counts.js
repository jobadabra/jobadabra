// An application can report different totals for the live page, the desktop checklist and the answer history.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {liveCard} from '../renderer/live-card.js';
import {formCounts, listWords} from '../renderer/session-summary.js';
import {t} from '../i18n/index.js';
import {fillLaterAnswers} from '../../extension/fill-tab-finish.js';

test('scenario: the form header and checklist label the counts from their own reports', () => {
  const live = liveCard({state: 'filling'}, {fields: 11, filled: 8, left: []});
  const counts = formCounts({total: 8, left: 2, filled: [{label: 'Name'}, {label: 'Email'}]});
  const checklist = listWords({open: 2, counts});

  assert.equal(live.pill[0], 'Filling · 8 of 11 total fields');
  assert.equal(checklist.bar.title, '6 of 8 form items complete');
  assert.equal(t('pagesSessionSimple.filledAnswers', {count: counts.filled.length}), 'Recorded answers (2)');
});

test('scenario: after the kit fills a required field, progress counts only the open optional question', async () => {
  const steps = [], requests = [];
  const required = {field: 'office', required: true};
  const optional = {field: 'notes', required: false};
  const run = {
    tab: {id: 1}, config: {}, useAI: true, withKit: true, later: [required, optional],
    debug: {errors: []}, onStep: message => steps.push(message), step() {},
    readForm: async () => [{...required, filled: true}, optional],
    openQuestions: async (tab, fields) => ({open: fields.filter(field => !field.filled)}),
    askAnswers: async (tab, config, fields) => { requests.push(fields); return {answers: []}; },
    useRemembered: answers => answers,
  };
  await fillLaterAnswers(run);
  assert.deepEqual(requests, [[optional]]);
  assert.deepEqual(steps, ['AI is answering 1 optional question…']);
  assert.deepEqual(run.debug.errors, []);
});
