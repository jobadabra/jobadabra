// One job's Re-score in the main process (owner, 13 Dec 2026: "clicking on this should re-score"): the 'refresh' handler runs that job only, here or on GitHub, and a code that is not one
// never becomes the re-score of every old score. The window's side: test/unit/renderer/rescore-one.test.js; the engine's: tests/unit/ai/test_rescore_mode.py.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerJobsHandlers} from '../../../lib/jobs-handlers.js';
import * as pipeline from '../../../lib/pipeline.js';

function refreshWith({cloud}) {
  const handlers = {}, sent = [];
  registerJobsHandlers({ipcMain: {handle: (name, run) => { handlers[name] = run; }}, activity: {}, allowanceBlock: async () => null, aiGate: async () => null, app: {}, cloud: () => cloud,
    dispatchCloud: async (...args) => { sent.push(args); return {ok: true}; }, storage: {settings: () => ({})}, log: () => {}, toWindow: () => {}, track: () => {}});
  return {refresh: why => handlers.refresh({}, why), sent};
}

test('Always on: GitHub gets this job\'s code', async () => {
  const {refresh, sent} = refreshWith({cloud: true});
  assert.deepEqual(await refresh({reason: 'rescore', job: 'ab12cd34'}), {ok: true, cloud: true});
  assert.deepEqual(sent, [['Re-score', {mode: 'rescore', job: 'ab12cd34'}]]);
});

test('a code that is not one is refused, never every old score', async () => {
  const {refresh, sent} = refreshWith({cloud: true});
  for (const job of ['', 'x', '--mode run', 'AB12CD34']) assert.equal((await refresh({reason: 'rescore', job})).ok, false, JSON.stringify(job));
  assert.deepEqual(sent, []);
});

test('the engine\'s command is the re-score mode with the one job', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rescore-one-'));
  const storage = {userDir: folder, settings: () => ({}), secret: () => '', readText: () => '', path: name => path.join(folder, name)};
  const args = pipeline.dailyArgs(storage, {mode: 'rescore', job: 'ab12cd34', budget: 180}).join(' ');
  assert.match(args, /--mode rescore/);
  assert.match(args, /--job ab12cd34/);
  fs.rmSync(folder, {recursive: true, force: true});
});
