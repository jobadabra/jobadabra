// The scheduled search's extra two minutes (lib/read-ahead.js; owner, 14 Dec 2026: "Yes, scheduled +2 min"): after a scheduled search only, no AI command, ended by any new search.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {READ_AHEAD_S, readAhead, stopReadAhead} from '../../../lib/read-ahead.js';

const engine = () => {
  const calls = [], child = new EventEmitter();
  const exec = (storage, args, onLine, env, options) => { calls.push({args, options}); options.onChild(child); return new Promise(resolve => child.once('exit', () => resolve({code: 0}))); };
  return {calls, child, exec};
};

test('only a scheduled search that ran to its end reads ahead, for 2 minutes', async () => {
  for (const search of [{trigger: 'you', code: 0}, {trigger: 'first', code: 0}, {trigger: 'telegram', code: 0}, {trigger: 'schedule', code: null}]) {
    const {calls, exec} = engine();
    assert.equal(readAhead({}, search, exec), null, JSON.stringify(search));
    assert.equal(calls.length, 0);
  }
  const {calls, child, exec} = engine(), ended = readAhead({}, {trigger: 'schedule', code: 0}, exec);
  assert.deepEqual(calls[0].args, ['src.sources.read_ahead', '--budget', '120']);
  assert.equal(READ_AHEAD_S, 120);
  assert.equal(readAhead({}, {trigger: 'schedule', code: 0}, exec), null, 'one at a time');
  child.emit('exit');
  await ended;
});

test('a new search ends it, and the next scheduled one starts it again', async () => {
  const stopped = [], first = engine(), ended = readAhead({}, {trigger: 'schedule', code: 0}, first.exec);
  stopReadAhead(child => stopped.push(child));
  assert.deepEqual(stopped, [first.child]);
  first.child.emit('exit');
  await ended;
  stopReadAhead(child => stopped.push(child));
  assert.equal(stopped.length, 1, 'nothing runs: nothing to end');
  const again = engine(), second = readAhead({}, {trigger: 'schedule', code: 0}, again.exec);
  assert.equal(again.calls.length, 1);
  again.child.emit('exit');
  await second;
});
