// The live view's log line (A108) holds only its own codes and counts, and only when something changed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {traceOf} from '../../../renderer/live-trace.js';

test('a change of state is one line of codes and counts', () => {
  assert.deepEqual(traceOf({from: 'showing', to: 'closed', why: 'page', status: 'sent', painted: 41, dropped: 3}),
    {from: 'showing', to: 'closed', why: 'page', status: 'sent', painted: 41, dropped: 3});
});

test('the same state writes nothing, unless the Send status moved', () => {
  assert.equal(traceOf({from: 'showing', to: 'showing', why: 'picture'}), null);
  assert.deepEqual(traceOf({from: 'showing', to: 'showing', why: 'status', status: 'sent', painted: 12}),
    {from: 'showing', to: 'showing', why: 'status', status: 'sent', painted: 12, dropped: 0});
});

test('nothing but known words and whole counts gets through', () => {
  assert.deepEqual(traceOf({from: '<b>x</b>', to: 'hidden', why: 'mara@mailbox.test', status: 'Sent to Fable Systems 42', painted: -1, dropped: 2.5}),
    {from: 'other', to: 'hidden', why: 'other', status: 'other', painted: 0, dropped: 0});
});
