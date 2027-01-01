// Guard: data — a move's engine must end when the app is gone, and must not be gone before: a folder is put in place only after the engine has exited.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {pass} from '../../../lib/home-move.js';
import * as pipeline from '../../../lib/pipeline.js';

test('every pass of a move asks its engine to end with the app', async () => {
  const seen = [];
  const run = async (_storage, args, _onLine, env) => { seen.push({args, env}); return {code: 0, stdout: '{"ok":true}'}; };
  const storage = {path: (...parts) => path.join(os.tmpdir(), ...parts)};
  await pass(storage, run, () => {}, {to: 'server', env: {JOBADABRA_HOME_ACCOUNT: 'a'}});
  await pass(storage, run, () => {}, {from: 'server', to: 'sqlite'});
  assert.deepEqual(seen.map(each => each.env.JOBADABRA_ENDS_WITH_APP), ['1', '1']);
  assert.equal(seen[0].env.JOBADABRA_HOME_ACCOUNT, 'a');
});

// A real child: Windows and Unix report a closed pipe differently, but on both the engine's input must stay open while the app lives.
test('a run keeps the engine’s input open while it works, and answers only once the engine has exited', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ends-'));
  fs.writeFileSync(path.join(dir, 'input_probe.py'), ['import os, threading, time', 'seen = []', 'threading.Thread(target=lambda: seen.append(os.read(0, 1)), daemon=True).start()',
    'time.sleep(1)', 'print("closed" if seen else "open", flush=True)', 'os._exit(0)'].join('\n'));
  const storage = {settings: () => ({}), secret: () => '', saveSettings: () => {}, path: (...parts) => path.join(dir, ...parts)};
  let child;
  const {code, stdout} = await pipeline.run(storage, ['input_probe'], undefined, {PYTHONPATH: dir}, {onChild: spawned => { child = spawned; }});
  assert.equal(code, 0);
  assert.equal(stdout.trim(), 'open');
  assert.equal(child.exitCode, 0);
});
