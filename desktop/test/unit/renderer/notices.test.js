// The words and grouping of the notifications drawer (renderer/notice-words.js, renderer/pages/notices.js).
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {keep, list, markRead} from '../../../lib/notice-history.js';
import {readScreenSource} from '../../static-screen-source.js';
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

// Owner, 14 Dec 2026: "We should have though a 'Mark as read' button on the notifications drawer". The real page on the real list, in one file as on disk.
test('mark one line, then all: the bell counts what is unread, opening marks nothing, and a restart keeps it', async t => {
  const now = Date.parse('2026-12-14T10:00:00Z');
  t.mock.timers.enable({apis: ['Date'], now});
  install();
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = (...args) => realInterval(...args).unref();   // the pages' own clocks must not keep this process open
  const doc = globalThis.document, found = doc.getElementById.bind(doc), files = {};
  doc.getElementById = id => found(id) || (() => { const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; })();
  const $ = id => doc.getElementById(id), settle = () => new Promise(resolve => setImmediate(resolve));
  const storage = {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  for (const [i, title] of ['one', 'two', 'three'].entries()) keep(storage, {title, body: 'x', target: i ? null : {job: 'abc'}}, now - 60000 * (3 - i));
  const calls = {noticesList: async () => list(storage), noticesRead: async id => { markRead(storage, id); return list(storage); }, onNotices() {}};
  globalThis.window.pilot = new Proxy(calls, {get: (all, key) => all[key] || (async () => null)});
  $('notices-layer').hidden = true;
  const {init, openNotices} = await import('../../../renderer/pages/notices.js');
  await init();
  const count = () => ($('nav-notices-count').hidden ? '' : $('nav-notices-count').textContent), marks = () => $('notices-list').querySelectorAll('.notice-mark');
  assert.equal(count(), '3');
  await openNotices(true);
  assert.equal(count(), '3', 'opening marks nothing');
  assert.deepEqual([marks().length, $('notices-read').hidden], [3, false]);
  marks()[0].click(); await settle();
  assert.deepEqual([count(), marks().length], ['2', 2]);
  assert.deepEqual(list(storage).items.map(item => [item.title, item.read]), [['three', true], ['two', false], ['one', false]], 'the line pressed, on disk: a restart reads the same');
  const last = $('notices-list').querySelectorAll('.notice-row').at(-1);
  last.children.at(-1).click(); await settle();
  assert.deepEqual([count(), list(storage).items.at(-1).read, $('notices-layer').hidden], ['1', true, true], 'a line\'s own button marks it read and opens its place');
  await openNotices(true);
  $('notices-read').click(); await settle();
  assert.deepEqual([count(), marks().length, $('notices-read').hidden], ['', 0, true]);
  assert.equal(list(storage).unread, 0);
});

// Owner, 14 Dec 2026: "Mark as read on hover": the time gives its place to the button under the pointer or the keyboard, and a screen without a pointer always has it.
test('"Mark as read" shows only on the line the pointer or the keyboard is on', () => {
  const css = readScreenSource(path.join(import.meta.dirname, '../../../renderer/notices.css'), 'utf8');
  assert.match(css, /\.notice-mark \{[^}]*opacity: 0/);
  assert.match(css, /\.notice-row:is\(:hover, :focus-within\) \.notice-mark \{ opacity: 1; \}/);
  assert.match(css, /@media \(hover: none\) \{ \.notice-row \.notice-mark \{ opacity: 1; \}/);
});

// Owner, 15 Dec 2026: "let's add a slight hover on each notification. By clicking anywhere on it it will Open / See result". The line is its button; its own buttons stay theirs alone.
test('a press anywhere on a line with a place opens it and marks it read; Enter does too; a press on its buttons counts once', async t => {
  const now = Date.parse('2026-12-15T10:00:00Z');
  t.mock.timers.enable({apis: ['Date'], now});
  install();
  const doc = globalThis.document, found = doc.getElementById.bind(doc), files = {};
  doc.getElementById = id => found(id) || (() => { const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; })();
  const $ = id => doc.getElementById(id), settle = () => new Promise(resolve => setImmediate(resolve));
  const storage = {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  for (const [i, title] of ['plain', 'search', 'waiting'].entries()) keep(storage, {title, body: 'x', target: i ? {job: title} : null}, now - 60000 * (3 - i));
  let reads = 0;
  const calls = {noticesList: async () => list(storage), noticesRead: async id => { reads++; markRead(storage, id); return list(storage); }, onNotices() {}};
  globalThis.window.pilot = new Proxy(calls, {get: (all, key) => all[key] || (async () => null)});
  $('notices-layer').hidden = true;
  const {init, openNotices} = await import('../../../renderer/pages/notices.js');
  await init();
  const rows = () => [...$('notices-list').querySelectorAll('.notice-row')], byTitle = title => rows().find(row => row.textContent.includes(title));
  const read = title => list(storage).items.find(item => item.title === title).read;
  await openNotices(true);
  assert.deepEqual(rows().map(row => [row.classList.contains('is-go'), row.tabIndex]), [[true, 0], [true, 0], [false, undefined]], 'only a line with a place is pressable and in the Tab order');

  const search = byTitle('search');
  search.dispatch('click', {target: search.querySelector('.notice-mark')});   // the press on "Mark as read", reaching the line
  search.dispatch('click', {target: search.querySelector('button.secondary:not(.notice-mark)')});   // and on Open, after the button's own listener ran
  await settle();
  assert.deepEqual([reads, $('notices-layer').hidden], [0, false], 'a press on one of its buttons is that button\'s alone');

  search.dispatch('click', {target: search.querySelector('.notice-words')}); await settle();
  assert.deepEqual([read('search'), $('notices-layer').hidden, reads], [true, true, 1], 'a press on its words opens its place and marks it read');

  await openNotices(true);
  const waiting = byTitle('waiting');
  waiting.dispatch('keydown', {key: 'Tab', target: waiting}); await settle();
  assert.equal(read('waiting'), false, 'only Enter opens it');
  waiting.dispatch('keydown', {key: 'Enter', target: waiting}); await settle();
  assert.deepEqual([read('waiting'), $('notices-layer').hidden], [true, true]);
});
