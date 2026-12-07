// Settings → Gmail's words (renderer/gmail-imap-words.js, catalog pagesGmailImap): each failed Test in plain words, in all seven languages, never as a success.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {WORDS, failureWords} from '../../../renderer/gmail-imap-words.js';
import {messages} from '../../../i18n/catalogs/pages/gmail-imap.js';

test('each code the engine answers has its own words; an unknown or empty answer is a failure, never a success', () => {
  assert.match(failureWords({ok: false, code: 'password'}), /2-Step Verification is on \(step 1\)/);
  assert.match(failureWords({ok: false, code: 'all-mail'}), /Show in IMAP/);
  assert.match(failureWords({ok: false, code: 'offline'}), /offline/);
  assert.equal(failureWords({ok: false, code: 'refused', said: '[ALERT] Application-specific password required'}), 'Gmail refused the sign-in: [ALERT] Application-specific password required');
  assert.equal(failureWords({ok: false, error: 'Demo mode: nothing runs and nothing is sent.'}), 'Demo mode: nothing runs and nothing is sent.');
  for (const answer of [null, {}, {ok: false, code: 'failed'}, {ok: false, code: 'refused'}]) assert.equal(failureWords(answer), 'The test did not finish. Test again.');
});

test('every line is in all seven languages, with the same placeholders', () => {
  const english = messages.en;
  for (const key of new Set(Object.values(WORDS))) assert.ok(english[key], key);
  for (const [locale, lines] of Object.entries(messages)) {
    assert.deepEqual(Object.keys(lines), Object.keys(english), locale);
    for (const [key, line] of Object.entries(lines)) {
      assert.ok(line.trim(), `${locale}.${key}`);
      assert.deepEqual(line.match(/\{\w+\}/g) || [], english[key].match(/\{\w+\}/g) || [], `${locale}.${key}`);
    }
  }
});
