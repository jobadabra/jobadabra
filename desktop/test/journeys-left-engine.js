// J: the app died while its engine ran; at the next start that engine is ended before a move reads, so nothing it writes afterwards is left out of the move (2 Jan 2027).
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as strays from '../lib/engine-strays.js';
import {pass} from '../lib/home-move.js';

test('J: an engine left by an app that died is gone before the next move reads (2 Jan 2027, it ran on for 87 s)', {skip: process.platform === 'win32'}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-left-')), storage = {path: (...parts) => path.join(dir, ...parts)};
  const left = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '-m', 'src.scan'], {stdio: 'ignore', detached: true});
  const gone = new Promise(done => left.once('exit', () => done('ended')));
  try {
    strays.note(storage, left.pid, 'src.scan');
    let seen = null;
    await pass(storage, async () => { seen = await Promise.race([gone, 'still running']); return {code: 1, stdout: ''}; }, () => {}, {strays: s => strays.end(s, new Set(), {log: () => {}})});
    assert.equal(seen, 'ended');
  } finally { left.kill('SIGKILL'); }
});
