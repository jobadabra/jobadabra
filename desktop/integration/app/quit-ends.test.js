// Layer 2 (a throwaway Electron): the app ends when it is asked to quit and nothing has to be handed over. Why (14 Dec 2026, the live test of scheduled runs): with Always on off, a quit closed the window and left the app
// running without one, because the hook that holds the quit asked again before Electron had dropped the first. A fake `app` cannot show it (test/unit/ready-fill/ready-auto.test.js passed all along): the order is Electron's own.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {needsElectron} from '../../test/needs-electron.js';

const desktop = fileURLToPath(new URL('../..', import.meta.url));

for (const how of ['outside', 'code']) test(`a quit from ${how === 'code' ? 'our own code' : 'outside the app'} ends it when nothing is handed over`, {...needsElectron, ...(how === 'outside' && process.platform === 'win32' ? {skip: 'Windows has no SIGTERM to ask with'} : {})}, () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-quit-ends-'));
  try {
    const {ELECTRON_RUN_AS_NODE: _, ...env} = process.env;
    const electron = createRequire(import.meta.url)('electron');   // the program itself, not its npm wrapper: a probe that hangs is then really stopped
    const run = spawnSync(electron, [fileURLToPath(new URL('./quit-ends-main.js', import.meta.url))], {
      cwd: desktop, encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', env: {...env, QUIT_PROBE_DIR: folder, QUIT_PROBE_HOW: how}});
    assert.equal(run.error?.code, undefined, 'the app was still running 30 s after the quit');
    assert.equal(run.status, 0, (run.stderr || '').slice(-400));
  } finally { fs.rmSync(folder, {recursive: true, force: true}); }
});
