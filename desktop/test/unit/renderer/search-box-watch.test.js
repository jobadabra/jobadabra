// The Jobs search box "drops the first 1-3 letters typed right after it is focused" (owner, 18 Dec 2026), not reproduced in the demo window: renderer/search-box-watch.js
// writes one app-log line, counts only, when letters pressed do not reach the box. These tests play both ways a letter can be lost: the box's value
// falls short of the letters pressed in it, or a letter pressed just after focus lands on another element.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {searchBoxWatch} from '../../../renderer/search-box-watch.js';

const key = (key, extra = {}) => ({key, metaKey: false, ctrlKey: false, altKey: false, ...extra});

test('letters pressed in the box but missing from its value are reported once, without the text', () => {
  let now = 0;
  const lines = [], watch = searchBoxWatch({now: () => now, log: (what, fields) => lines.push([what, fields])});
  watch.focus('');
  for (const letter of 'abc') { now += 40; watch.boxKey(key(letter)); }
  watch.input('c');
  watch.input('c');
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0], ['jobs search: letters lost', {pressed: 3, kept: 1, missed: 0, missedOn: '', msSinceFocus: 120}]);
  assert.ok(!JSON.stringify(lines).includes('"c"'), 'no typed text in the log');
});

test('a letter pressed right after focus that lands elsewhere is reported with what held focus', () => {
  let now = 0;
  const lines = [], watch = searchBoxWatch({now: () => now, log: (what, fields) => lines.push(fields)});
  watch.focus('');
  now = 30; watch.otherKey(key('a'), 'BUTTON.row-main');
  now = 60; watch.boxKey(key('b')); watch.input('b');
  assert.deepEqual(lines, [{pressed: 1, kept: 1, missed: 1, missedOn: 'BUTTON.row-main', msSinceFocus: 60}]);
});

test('editing keys, shortcuts and late keys never report', () => {
  let now = 0;
  const lines = [], watch = searchBoxWatch({now: () => now, log: (...all) => lines.push(all)});
  watch.focus('job');
  watch.boxKey(key('Backspace')); watch.input('jo');
  watch.focus('');
  watch.boxKey(key('v', {metaKey: true})); watch.input('pasted');
  watch.focus('');
  now = 5000; watch.otherKey(key('a'), 'BODY');
  watch.boxKey(key('x')); watch.input('x');
  assert.deepEqual(lines, []);
});

// Review of #4857: typing over selected text shortens the value with nothing lost (select-all of "engineer", then "a").
test('typing over a selection never reports', () => {
  const lines = [], watch = searchBoxWatch({now: () => 0, log: (...all) => lines.push(all)});
  watch.focus('engineer');
  watch.boxKey(key('a'), true);
  watch.input('a');
  assert.deepEqual(lines, []);
});
