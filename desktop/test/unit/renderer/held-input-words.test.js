// The words a held click or key shows while the app fills (A96): with the page's own count when known, plain otherwise. Pure.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {heldWords, noteProgress} = await import('../../../renderer/pages/live-stage.js');
const {SUPPORTED_LOCALES, setLocale, t} = await import('../../../i18n/index.js');

test('the held words name the fields done when the page said them', () => {
  setLocale('en');
  assert.equal(heldWords(null), 'Jobadabra is filling. You can take over when it is done.');
  assert.equal(heldWords({filled: 5, fields: 9}), 'Jobadabra is filling (5 of 9 fields). You can take over when it is done.');
  const stage = {};
  noteProgress(stage, {kind: 'needs', filled: 2, fields: 4, left: []});
  assert.deepEqual(stage.progress, {filled: 2, fields: 4});
});

test('every language has both sentences, with the count placeholders', () => {
  for (const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    assert.ok(t('helperFlow.fillingHeld') !== 'helperFlow.fillingHeld', locale);
    assert.match(t('helperFlow.fillingHeldCount', {filled: 1, fields: 2}), /1.*2/, locale);
  }
  setLocale('en');
});
