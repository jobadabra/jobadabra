// Guard: safety — who is asked about Apply for me without a daily limit (renderer/schedule-line.js moreDue): only someone on Pro whose Apply for me really runs, and once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {moreDue} from '../../../renderer/schedule-line.js';
import {messages} from '../../../i18n/catalogs/pages/schedule-apply.js';

const PRO = {kind: 'pro'}, ON = {setupDone: true, schedule: {apply: 2}, apply: {mode: 'auto', chosenAt: '2026-12-01T08:00:00Z', autoConfirmedAt: '2026-12-01T08:00:00Z'}};

test('asked: Pro, set up, Apply for me on with Full automation confirmed, not answered yet', () => {
  assert.equal(moreDue({license: PRO, settings: ON}), true);
  for (const [why, state] of Object.entries({'the free plan': {license: null, settings: ON}, 'a license key': {license: {kind: 'friend'}, settings: ON}, 'setup not done': {license: PRO, settings: {...ON, setupDone: false}}, 'off': {license: PRO, settings: {...ON, schedule: {apply: 0}}},
    'Full automation not confirmed': {license: PRO, settings: {...ON, apply: {mode: 'auto'}}}, 'a yes': {license: PRO, settings: {...ON, applyAll: {answer: 'yes'}}}, 'a no': {license: PRO, settings: {...ON, applyAll: {answer: 'no'}}}, 'nothing known': undefined})) assert.equal(moreDue(state), false, why);
});

test('the words: no limit is named only to someone on Pro, in every language', () => {
  assert.match(messages.en.applyText, /at most 3 a run and 2 runs a day/);
  assert.equal(messages.en.applyAllText, 'Jobadabra will submit applications without asking you each time: every job that is ready, matches of 70 or more, never LinkedIn. Each goes with its own tailored CV and cover letter.');
  for (const [locale, words] of Object.entries(messages)) { assert.doesNotMatch(words.applyAllText, /\b[23]\b/, locale); for (const key of ['applyMoreText', 'applyMoreNo']) assert.match(words[key], /6/, `${locale} ${key}`); }
});
