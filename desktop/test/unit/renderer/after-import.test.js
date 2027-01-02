// Focus → "Your data is back": only what the person used and is still missing is listed (renderer/after-import-model.js), and every row has its words in each language.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ADOPT} from '../../../renderer/adopt-switch.js';
import {leftToReconnect, opensAi} from '../../../renderer/after-import-model.js';
import {messages} from '../../../i18n/catalogs/pages/after-import.js';

const settings = {afterImport: {mode: true, times: true}, lastMailOkAt: '2026-12-20T08:00:00Z', telegramChatId: '1'};
const left = (more = {}) => leftToReconnect({settings, notion: false, gmail: false, ...more});

test('everything used and missing, in the order it is needed; the CV waits for Notion, which brings it', () => {
  assert.deepEqual(left(), ['ai', 'notion', 'gmail', 'telegram', 'mode', 'times']);
  assert.deepEqual(left({notion: true}), ['ai', 'cv', 'gmail', 'telegram', 'mode', 'times']);
});
test('what works again leaves the list, and nothing is left at the end', () => {
  const again = {...settings, schedule: {apply: 1}, apply: {mode: 'auto', autoConfirmedAt: '2026-12-30T12:00:00Z'}};
  assert.deepEqual(left({settings: again, secrets: {TELEGRAM_BOT_TOKEN: true}, hasCv: true, aiWorks: true, notion: true, gmail: true}), []);
});
test('what was never used is not listed: no Gmail, no Telegram, data kept on this computer, nothing automatic', () => {
  assert.deepEqual(leftToReconnect({settings: {afterImport: {mode: false, times: false}}, hasCv: true, aiWorks: true, notion: null, gmail: false}), []);
});
test('Always on that stayed with the other computer is listed until it is on here', () => {
  const list = {afterImport: {mode: false, times: false, always: true}}, known = {hasCv: true, aiWorks: true};
  assert.deepEqual(leftToReconnect({settings: {...list, hostedSearch: {on: false}}, ...known}), ['always']);
  assert.deepEqual(leftToReconnect({settings: {...list, hostedSearch: {on: true}}, ...known}), []);
});
test('after a restore from our servers nobody knows what was used: Gmail and Telegram are listed until they are connected', () => {
  const restored = {afterImport: {mode: false, times: false, servers: true}};
  assert.deepEqual(leftToReconnect({settings: restored, gmail: false}), ['ai', 'cv', 'gmail', 'telegram']);
  assert.deepEqual(leftToReconnect({settings: restored, gmail: true, secrets: {TELEGRAM_BOT_TOKEN: true}, hasCv: true, aiWorks: true}), []);
  assert.equal(leftToReconnect({settings: restored, gmail: null}).includes('gmail'), false);
});
test('Gmail not asked yet is not called missing, and without an import there is no list', () => {
  assert.equal(left({gmail: null}).includes('gmail'), false);
  assert.deepEqual(leftToReconnect({settings: {...settings, afterImport: null}, gmail: false}), []);
});
test('every row has its line in all seven languages, and a title unless it is a name', () => {
  assert.equal(Object.keys(messages).length, 7);
  for (const [locale, words] of Object.entries(messages)) {
    for (const id of ['ai', 'notion', 'cv', 'gmail', 'telegram', 'always', 'mode', 'times']) assert.ok(words[`${id}Text`], `${locale} ${id}`);
    for (const id of ['cv', 'always', 'mode', 'times']) assert.ok(words[`${id}Title`], `${locale} ${id}`);
  }
});
test('a moved account\'s backup on a computer that is not signed in says so first, until it signs in', () => {
  const moved = {store: 'server', afterImport: {mode: false, times: false}}, known = {hasCv: true, aiWorks: true};
  assert.deepEqual(leftToReconnect({settings: moved, ...known}), ['account']);
  assert.deepEqual(leftToReconnect({settings: moved, secrets: {JOBADABRA_DEVICE_TOKEN: true}, ...known}), []);
  ADOPT.on = false;
  assert.deepEqual(leftToReconnect({settings: moved, ...known}), [], 'switched off: Settings would show no sign-in to point at');
  ADOPT.on = true;
});

test('the AI setting opens by itself only right after a new computer took the data, and only with no working AI', () => {
  assert.equal(opensAi({afterImport: {aiStep: true}}, ['ai', 'cv']), true);
  assert.equal(opensAi({afterImport: {aiStep: true}}, ['cv']), false);
  assert.equal(opensAi({afterImport: {servers: true}}, ['ai']), false);
});
