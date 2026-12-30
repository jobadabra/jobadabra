// The page browser speaks to an app that has just gone (lib/page-browser/tell.js): no crash box.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {tellVia} from '../../../lib/page-browser/tell.js';

// As Node's child channel does it: a failed send goes to the callback, and with none it is raised as 'error'.
const closedPipe = (connected = true) => {
  const channel = new EventEmitter();
  channel.connected = connected; channel.sent = [];
  channel.send = (message, callback) => {
    channel.sent.push(message);
    const error = Object.assign(new Error('write EPIPE'), {code: 'EPIPE'});
    if (callback) callback(error); else channel.emit('error', error);
  };
  return channel;
};

test('a message to an app that just closed the pipe is dropped, not raised', () => {
  const channel = closedPipe();
  assert.doesNotThrow(() => tellVia(channel)({note: 'late'}));
  assert.deepEqual(channel.sent, [{note: 'late'}]);
});

test('nothing is sent once the channel says it is closed', () => {
  const channel = closedPipe(false);
  tellVia(channel)({id: 1});
  assert.deepEqual(channel.sent, []);
});
