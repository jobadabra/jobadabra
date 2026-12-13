// Our own pop-up's words and a toast's "where a click leads" (renderer/own-popup-words.js). The window itself: integration/app/screen-own-popup.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/own-popup.js';
import {leadsTo, wordsOf} from '../../../renderer/own-popup-words.js';

test('the question is the title and the rest is the text, in the shapes our questions have', () => {
  assert.deepEqual(wordsOf('Remove “T”? Your main CV is not changed.'), {title: 'Remove “T”?', text: 'Your main CV is not changed.'});
  assert.deepEqual(wordsOf('Delete "Ready? Join" at Cedar?\n\nIt is removed.'), {title: 'Delete "Ready? Join" at Cedar?', text: 'It is removed.'});
  assert.deepEqual(wordsOf('Mark this as not submitted? It goes back.\n\nUse this when…'), {title: 'Mark this as not submitted?', text: 'It goes back.\n\nUse this when…'});
  assert.deepEqual(wordsOf('Delete "T"?'), {title: 'Delete "T"?', text: ''});
  assert.deepEqual(wordsOf('Retirer « T » ? Le CV reste.'), {title: 'Retirer « T » ?', text: 'Le CV reste.'});
  assert.deepEqual(wordsOf('No question here'), {title: 'No question here', text: ''});
});

test('a toast names the place its click opens', () => {
  assert.deepEqual([{run: 3}, {view: 'jobs', job: 'a'}, {view: 'sessions', session: 's'}, {view: 'focus'}].map(leadsTo), ['See the result', 'Open the job', 'Open the application', 'Open']);
});

test('every word is there in the seven languages', () => {
  const keys = Object.keys(messages.en);
  for (const [locale, words] of Object.entries(messages)) assert.deepEqual(keys.filter(key => !words[key]), [], locale);
  assert.equal(Object.keys(messages).length, 7);
});
