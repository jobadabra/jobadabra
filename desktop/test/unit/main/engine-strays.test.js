// Guard: data — an engine left from an earlier start must be ended before a move reads, and no other process ever is.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {filesThatGo} from '../../../lib/data-sorted.js';
import * as strays from '../../../lib/engine-strays.js';
import {pass} from '../../../lib/home-move.js';
import {exported} from '../../../lib/reset.js';

const folder = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-strays-')); return {path: (...parts) => path.join(dir, ...parts)}; };
const sleeper = (...extra) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', ...extra], {stdio: 'ignore', detached: true});
const ended = child => child.exitCode !== null || child.signalCode !== null || new Promise(done => child.once('exit', () => done(true)));

test('a left run is ended; a reused pid, and a run of this start, are left alone', {skip: process.platform === 'win32'}, async () => {
  const storage = folder(), left = sleeper('-m', 'src.scan'), other = sleeper('something', 'else'), ours = sleeper('-m', 'src.scan');
  try {
    for (const child of [left, other, ours]) strays.note(storage, child.pid, 'src.scan');
    await strays.end(storage, new Set([ours.pid]), {log: () => {}});
    await ended(left);
    assert.equal(left.signalCode, 'SIGTERM');
    assert.deepEqual([other.exitCode, other.signalCode, ours.exitCode, ours.signalCode], [null, null, null, null]);
    assert.deepEqual(fs.readdirSync(storage.path('running')), [String(ours.pid)]);
  } finally { for (const child of [left, other, ours]) child.kill('SIGKILL'); }
});

test('a process that cannot be ended stops the move instead of hanging it', {skip: process.platform === 'win32'}, async () => {
  const storage = folder(), left = sleeper('-m', 'src.scan');
  try {
    strays.note(storage, left.pid, 'src.scan');
    assert.equal(await strays.end(storage, new Set(), {killAfterMs: 50, giveUpMs: 100, running: () => true, log: () => {}}), false);
    assert.deepEqual(fs.readdirSync(storage.path('running')), [String(left.pid)], 'it is tried again at the next press');
    let read = false;
    assert.deepEqual(await pass(storage, async () => { read = true; }, () => {}, {strays: async () => false}), {ok: false, why: 'stopped'});
    assert.equal(read, false);
  } finally { left.kill('SIGKILL'); }
});

test('the notes of running engines stay on this computer: not moved, not exported, not backed up', () => {
  const storage = folder();
  strays.note(storage, 4242, 'src.scan');
  assert.deepEqual(filesThatGo(storage.path()), {files: [], unsorted: [], unread: []});
  assert.deepEqual(exported(storage.path()), []);
});
