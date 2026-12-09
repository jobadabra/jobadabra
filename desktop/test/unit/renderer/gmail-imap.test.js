// Settings → Gmail's words (renderer/gmail-imap-words.js, catalog pagesGmailImap): each failed Test in plain words, in all seven languages, never as a success.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {WORDS, failureWords} from '../../../renderer/gmail-imap-words.js';
import {messages} from '../../../i18n/catalogs/pages/gmail-imap.js';

test('each code the engine answers has its own words; an unknown or empty answer is a failure, never a success', () => {
  assert.match(failureWords({ok: false, code: 'password'}), /Paste a new app password; if Google says App passwords are not available, turn on 2-Step Verification first/);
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

// Owner, 9 Dec 2026: "Start at App passwords (Recommended)": the dialog opens on Google's App passwords page; 2-Step Verification is a hidden step.
test('the dialog starts at App passwords; the 2-Step Verification step is hidden until asked for', () => {
  const html = fs.readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
  const dialog = html.slice(html.indexOf('<dialog id="gmail-imap-dialog"'), html.indexOf('</dialog>', html.indexOf('<dialog id="gmail-imap-dialog"')));
  assert.match(dialog, /<li id="gmail-two-step" hidden>[^]*?signinoptions\/twosv/);
  const visible = dialog.replace(/<li id="gmail-two-step" hidden>[^]*?<\/li>/, '');
  assert.deepEqual([...visible.matchAll(/data-open-url="([^"]+)"/g)].map(match => match[1]), ['https://myaccount.google.com/apppasswords']);
});

// Owner, 9 Dec 2026: how the app password is protected, facts only. The host is the engine's own (src/sources/gmail_imap.py HOST).
test('"How your Gmail is protected" names the host the engine reads', () => {
  const engine = fs.readFileSync(new URL('../../../../src/sources/gmail_imap.py', import.meta.url), 'utf8');
  const host = engine.match(/^HOST, PORT = '([^']+)', 993$/m)?.[1];
  assert.equal(host, 'imap.gmail.com');
  for (const [locale, lines] of Object.entries(messages)) assert.ok(lines.securityText.includes(host), locale);
});
