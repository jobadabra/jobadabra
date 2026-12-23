// A run the engine skipped (trial over) is told as "Not run" with its own sentence, never as done, prepared or failed.
import {setLocale} from '../../../i18n/index.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {inAppLanguage, isSkipWords, skippedBy} from '../../../renderer/run-skipped.js';
import {barState, doneTitle, failedOutcome, failureHead, runStatus} from '../../../renderer/run-status.js';
import {pill as choicePill} from '../../../renderer/always-on-choice-words.js';
import {cleanTop} from '../../../renderer/run-result-card.js';
import {notice} from '../../../lib/run-history.js';
import {fromRecord} from '../../../lib/run-rows.js';

const words = 'Free trial over: this search did not run on this computer. Get Pro to continue.';
const skipped = {id: 1, kind: 'search', trigger: 'schedule', ok: false, skipped: words, where: 'mac'};

test('the engine\'s skip line is found in a run\'s log; other warnings are not it', () => {
  assert.equal(skippedBy(['AI for this run: x', `⚠️ ${words}`]), words);
  assert.equal(skippedBy(['⚠️ Gmail did not answer']), '');
  assert.equal(skippedBy(), '');
});

test('its pill, toast, footer dot and Recent activity say it did not run: not "done", not a failure', () => {
  assert.deepEqual(runStatus(skipped, false), ['Not run', 'warn']);
  assert.equal(doneTitle('Find jobs', skipped), 'Find jobs');
  assert.equal(barState(false, skipped), 'warn');
  assert.equal(failureHead(skipped, 'Find jobs'), null);
  assert.equal(failedOutcome(skipped), null);
  assert.deepEqual([isSkipWords(words), isSkipWords('No jobs added')], [true, false]);
  const top = cleanTop(skipped, {kind: 'search', added: 0});
  assert.equal(top.title, words);   // never "No jobs added to your list"
  assert.deepEqual(top.next, {label: 'Get Pro', pro: true});
  assert.deepEqual([choicePill('ours', true), choicePill('ours')], [['Paused', 'warn'], ['On: our servers', 'good']]);
  assert.deepEqual([notice(skipped).title, notice(skipped).body], ['Scheduled job search', words]);
});

test('a stored "Not run" row reads as skipped (a run on the person\'s GitHub ends green)', () => {
  const run = fromRecord({id: 'r1', mode: 'scheduled', status: 'Not run', started_at: '2026-12-23T01:00:00Z', finished_at: '2026-12-23T01:00:00Z', summary: words, result: words, stats: {}, trigger: 'Schedule', where: 'github'});
  assert.deepEqual([run.ok, run.skipped, run.result], [false, words, words]);
});

test('the sentence is told in the app\'s language, with the engine\'s own translated words', () => {
  const read = locale => JSON.parse(fs.readFileSync(new URL(`../../../../src/notification_catalogs/${locale}.json`, import.meta.url), 'utf8'));
  const english = read('en'), place = english['trial.place.computer'], job = 'Site Reliability Engineer at Nebius';
  const fill = (text, at) => text.replace('{place}', at).replace('{job}', job);
  try {
    for (const locale of ['de', 'fr', 'it', 'es', 'ro', 'ru', 'en']) {
      setLocale(locale);
      for (const key of ['search', 'kit', 'score', 'employers']) {
        const words = fill(read(locale)[`trial.skip.${key}`], read(locale)['trial.place.computer']);
        assert.equal(skippedBy([`⚠️ ${fill(english[`trial.skip.${key}`], place)}`]), words, `${locale} ${key}`);
        assert.equal(isSkipWords(words), true, `${locale} ${key}`);
      }
    }
    assert.equal(inAppLanguage('Something else'), 'Something else');
  } finally { setLocale('en'); }
});
