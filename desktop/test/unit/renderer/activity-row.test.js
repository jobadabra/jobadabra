// One run's row in Run history (renderer/pages/activity-row.js): what came of it first, the task second, one clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readScreenSource} from '../../static-screen-source.js';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('the result is the row\'s bold line, the task the quiet one under it', () => {
  const row = read('pages/activity-row.js');
  assert.match(row, /first = el\('b', 'run-what', what\), second = el\('span', 'muted run-task'\);[\s\S]*second\.append\(el\('span', 'run-kind', task\)/);
  assert.match(row, /words\.append\(first, second\)/);
  assert.match(read('pages/activity-basics.js'), /resultWords\(outcome\(run\), KIND\[kindOf\(run\)\]\.name\)/, 'its kind is not said again in front of the result');
});

test('the icon tile and the pill take the same state, and scores have their own icon', () => {
  const row = read('pages/activity-row.js'), basics = read('pages/activity-basics.js');
  assert.match(row, /`run-icon tone-\$\{status\[1\]\}`, icon\(iconName\)/);
  assert.match(basics, /export const iconOf = run => \(run\?\.scoreQueue \|\| run\?\.mode === 'score' \? 'target' : KIND\[kindOf\(run\)\]\.line\);/);
});

test('the panel and the list read the same 24 h clock', () => {
  const basics = read('pages/activity-basics.js');
  assert.match(basics, /const CLOCK = \{hour: '2-digit', minute: '2-digit', hourCycle: 'h23'\};/);
  assert.match(basics, /clockTime = iso => displayDate\(new Date\(iso\), \{weekday: 'short', \.\.\.CLOCK\}\)/);
  assert.match(basics, /hhmm = ms => displayDate\(new Date\(ms\), CLOCK\)/);
  assert.match(read('run-list.js'), /hourCycle: 'h23'/);
});
