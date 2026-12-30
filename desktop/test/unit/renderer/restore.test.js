// The words of "Restore from Always on" in every language, and the question before a stored copy is replaced (renderer/cloud-consent-ask.js turnOnAsked).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/restore.js';
import {askStoredWith, turnOnAsked} from '../../../renderer/cloud-consent-ask.js';

const source = name => fs.readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');

test('all seven languages have every line, with the same slots', () => {
  const slots = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join();
  assert.equal(Object.keys(messages).length, 7);
  for (const [locale, words] of Object.entries(messages)) for (const [key, english] of Object.entries(messages.en)) {
    assert.ok(words[key], `${locale} ${key}`);
    assert.equal(slots(words[key]), slots(english), `${locale} ${key}`);
  }
});
test('every line the screens and the app\'s reasons use exists', () => {
  const used = [...(source('renderer/pages/restore.js') + source('renderer/pages/restore-notice.js')).matchAll(/word\('(\w+)'/g)].map(match => match[1]);
  const reasons = /const REASONS = \[([^\]]+)\]/.exec(source('lib/restore.js'))[1].match(/\w+/g);
  for (const key of [...used, ...reasons, 'digits', 'offline']) assert.ok(messages.en[key], key);
});

const pilot = answers => { const given = []; return {given, hostedOn: async what => { given.push(what); return answers.shift(); }}; };
test('a copy of another computer: only "Replace it" turns Always on on, and the question about the data still follows', async () => {
  const p = pilot([{ok: false, stored: true}, {ok: false, needsConsent: 2}, {ok: true}]);
  assert.deepEqual(await turnOnAsked({}, {pilot: p, ask: async () => true, askStored: async () => 'replace'}), {ok: true});
  assert.deepEqual(p.given, [{}, {replace: true}, {replace: true, agreed: 2}]);
});
test('restore or cancel leaves it off, with no error; where nobody can be asked it says why', async () => {
  for (const answer of ['restore', 'cancel']) assert.deepEqual(await turnOnAsked({}, {pilot: pilot([{ok: false, stored: true}]), askStored: async () => answer}), {ok: false, cancelled: true});
  const quit = await turnOnAsked({}, {pilot: pilot([{ok: false, stored: true}]), askStored: null});
  assert.equal(quit.ok, false);
  assert.match(quit.error, /already holds a profile/);
});
test('the question app.js hands over at start is the one asked; before that a stored copy is never replaced', async () => {
  assert.equal((await turnOnAsked({}, {pilot: pilot([{ok: false, stored: true}])})).ok, false);
  askStoredWith(async () => 'replace');
  const p = pilot([{ok: false, stored: true}, {ok: true}]);
  assert.equal((await turnOnAsked({}, {pilot: p})).ok, true);
  assert.deepEqual(p.given, [{}, {replace: true}]);
  askStoredWith(null);
  assert.match(source('renderer/app.js'), /askStoredWith\(\(\) => askStored\(\)\)/);
});
