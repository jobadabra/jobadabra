// "used in N forms" on What we learned (owner, 24 Dec 2026: only from a real count): a form counts when an answer on it quoted the record's own line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {usedIn} from '../../../renderer/learned-used.js';

const TEAM = ['Team you like to work in', 'Small teams that own what they build'];

test('each form that quoted the line counts once, with or without its marks', () => {
  assert.equal(usedIn([['- **Team you like to work in:** Small teams that own what they build', 'Small teams that own what they build'], ['small teams that own what they build']], ...TEAM), 2);
});

test('another line, the topic alone, a word too short to tell, or nothing: no count', () => {
  assert.equal(usedIn([['Largest team you have led: 6 people'], ['Team you like to work in'], ['teams']], ...TEAM), 0);
  assert.equal(usedIn([['No']], 'Need a visa?', 'No'), 0);
  assert.equal(usedIn([['Need a visa? No']], 'Need a visa?', 'No'), 1);
  assert.equal(usedIn([['anything at all']], 'Not answered', ''), 0);
  assert.equal(usedIn(undefined, ...TEAM), 0);
});
