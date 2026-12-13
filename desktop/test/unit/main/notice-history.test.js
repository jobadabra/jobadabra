// The notifications history (lib/notice-history.js): what the app said by itself is kept once, newest first, for 30 days, on this computer only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {createAppNotify} from '../../../lib/app-notify.js';
import {KEEP_DAYS, KEEP_ITEMS, keep, list, markRead, seen} from '../../../lib/notice-history.js';

const DAY = 86400000, NOW = Date.parse('2026-12-14T10:00:00Z');
const store = () => { const files = {}; return {files, readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }, settings: () => ({displayLanguage: 'en'})}; };
const say = (title, more = {}) => ({title, body: 'x', target: {view: 'jobs'}, tone: 'info', ...more});

test('kept newest first, unread, with only a checked target and tone', () => {
  const s = store();
  keep(s, say('one'), NOW);
  keep(s, say('two', {target: {run: 7, evil: 'x'}, tone: 'green', kind: 'mail'}), NOW + 60000);
  const {items, dot} = list(s, NOW + 60000);
  assert.deepEqual(items.map(item => [item.title, item.read, item.tone]), [['two', false, 'info'], ['one', false, 'info']]);
  assert.deepEqual(items[0].target, {run: 7});
  assert.equal(items[0].kind, 'mail');
  assert.equal(dot, true);
});

test('the same words again within ten seconds are one event; later they are a new one', () => {
  const s = store();
  keep(s, say('one'), NOW); keep(s, say('one'), NOW + 9000);
  assert.equal(list(s, NOW).items.length, 1);
  keep(s, say('one'), NOW + 60000);
  assert.equal(list(s, NOW).items.length, 2);
});

test(`at most ${KEEP_ITEMS} items and ${KEEP_DAYS} days`, () => {
  const s = store();
  keep(s, say('old'), NOW - (KEEP_DAYS + 1) * DAY);
  for (let i = 0; i < KEEP_ITEMS + 5; i++) keep(s, say(`n${i}`), NOW + i * 60000);
  const {items} = list(s, NOW + KEEP_ITEMS * 60000);
  assert.equal(items.length, KEEP_ITEMS);
  assert.ok(!items.some(item => item.title === 'old'));
  const quiet = store();
  keep(quiet, say('old'), NOW - (KEEP_DAYS + 1) * DAY);
  assert.deepEqual(list(quiet, NOW), {items: [], dot: false}, 'old ones go also when nothing new came');
});

test('opening the list takes the dot away and leaves the lines unread; reading one or all marks them', () => {
  const s = store();
  keep(s, say('one'), NOW); keep(s, say('two'), NOW + 60000);
  seen(s, NOW + 70000);
  assert.equal(list(s, NOW + 70000).dot, false);
  assert.equal(list(s, NOW + 70000).items.filter(item => !item.read).length, 2);
  markRead(s, list(s, NOW + 70000).items[0].id);
  assert.deepEqual(list(s, NOW + 70000).items.map(item => item.read), [true, false]);
  markRead(s, 'all');
  assert.ok(list(s, NOW + 70000).items.every(item => item.read));
  keep(s, say('three'), NOW + 80000);
  assert.equal(list(s, NOW + 80000).dot, true, 'a newer one brings the dot back');
});

test('a broken or missing file is an empty list, and an empty message is not kept', () => {
  const s = store();
  s.files['notices.json'] = '{oops';
  assert.deepEqual(list(s, NOW).items, []);
  assert.equal(keep(s, {title: '', body: ''}, NOW), null);
  assert.deepEqual(list(s, NOW).items, []);
});

const app = ({focused = false, supported = false, popup} = {}) => {
  const s = store(), sent = [];
  const made = createAppNotify({DEMO: false, Notification: {isSupported: () => supported}, app: {}, targets: {clean: x => x}, getStorage: () => s, showPopup: popup,
    toWindow: (...args) => sent.push(args), getWindow: () => ({isFocused: () => focused})});
  return {s, sent, ...made};
};

test('notify keeps every notice once, also the one shown as a pop-up, and tells the window', () => {
  const front = app({focused: true});
  front.notify('CV ready', 'Alpine Cloud', {view: 'jobs', job: 'abc'}, 'good');
  assert.deepEqual(list(front.s).items.map(item => [item.title, item.target]), [['CV ready', {view: 'jobs', job: 'abc'}]]);
  assert.deepEqual(front.sent.map(([channel]) => channel), ['notices', 'toast']);
  assert.equal(front.sent[1][1].kept, true, 'the window must not keep it a second time');
  const asked = app({popup: () => ({answer: Promise.resolve(1), close() {}})});
  asked.notify('LinkedIn needs you', 'Sign in again', {card: 'linkedin'}, 'warn', {popup: {yes: 'Sign in', no: 'Later'}});
  assert.equal(list(asked.s).items.length, 1);
});

test('a history that cannot be written never stops the notice', () => {
  const it = app({focused: true});
  it.s.writeText = () => { throw Object.assign(new Error('full'), {code: 'ENOSPC'}); };
  it.notify('CV ready', 'x', null, 'good');
  assert.deepEqual(it.sent.map(([channel]) => channel), ['toast']);
});

test('a notice whose click runs a function keeps the place it names', () => {
  const it = app();
  it.notify('Interview in 10 minutes', 'Lumen Data', () => {}, 'info', {place: {view: 'interviews'}});
  assert.deepEqual(list(it.s).items[0].target, {view: 'interviews'});
});

test('the window keeps what it raised by itself and every failure, never an answer to a press', async () => {
  const {worthKeeping} = await import('../../../renderer/notice-words.js');
  assert.equal(worthKeeping({notice: true, tone: 'good'}), true);
  assert.equal(worthKeeping({notice: false, tone: 'bad'}), true);
  assert.equal(worthKeeping({notice: false, tone: 'good'}), false);
  assert.equal(worthKeeping({notice: true, tone: 'bad', kept: true}), false);
  const maker = fs.readFileSync(new URL('../../../renderer/pages/startup.js', import.meta.url), 'utf8').split('export function toastMessage')[1].split('\nexport ')[0];
  assert.ok(maker.indexOf('keepNotice(') > 0 && maker.indexOf('keepNotice(') < maker.indexOf("$('toasts').children"), 'kept before a newer toast can replace it');
});
