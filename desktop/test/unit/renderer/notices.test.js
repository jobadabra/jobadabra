// The words and grouping of the notifications drawer (renderer/notice-words.js, renderer/pages/notices.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/notice-history.js';
import {buttonOf, byDay, iconOf} from '../../../renderer/notice-words.js';

test('every language has every word', () => {
  const keys = Object.keys(messages.en);
  for (const [locale, words] of Object.entries(messages)) for (const key of keys) assert.ok(words[key]?.trim(), `${locale}.${key}`);
});

test('a problem shows first, then what the line is about', () => {
  const run = kind => ({mail: 'mail'})[kind];
  assert.equal(iconOf({tone: 'bad', kind: 'mail', target: {run: 1}}, run), 'alert');
  assert.equal(iconOf({tone: 'good', kind: 'mail', target: {run: 1}}, run), 'mail');
  assert.equal(iconOf({tone: 'good', kind: 'new-kind', target: {run: 1}}, run), 'pulse');
  assert.equal(iconOf({tone: 'good', target: {view: 'jobs', job: 'a'}}), 'briefcase');
  assert.equal(iconOf({tone: 'info', target: null}), 'bell');
});

test('the button says where it leads', () => {
  assert.deepEqual([{run: 0}, {view: 'jobs', job: 'a'}, {view: 'focus'}].map(buttonOf), ['seeResult', 'openJob', 'open']);
});

test('one group a day, in the order given', () => {
  const at = (day, hour) => new Date(2026, 11, day, hour).getTime();
  assert.deepEqual(byDay([{at: at(14, 9)}, {at: at(14, 1)}, {at: at(13, 23)}]).map(group => group.items.length), [2, 1]);
  assert.deepEqual(byDay([]), []);
});
