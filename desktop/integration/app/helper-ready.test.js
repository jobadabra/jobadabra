// Layer 2 (a throwaway Electron): Chromium's network helper outlives a start blocked longer than it waits for the app (about 15 s; Chromium's own clock, so this test really waits). Why (21 Dec 2026): the owner's
// window stayed empty after an update, because the helper gave up during the Keychain question and the first page load was lost with it (lib/helper-ready.js).
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {needsElectron} from '../../test/needs-electron.js';

const desktop = fileURLToPath(new URL('../..', import.meta.url)), BLOCK_MS = 18000;

async function blockedStart(contact) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-helper-ready-'));
  try {
    const {ELECTRON_RUN_AS_NODE: _, ...env} = process.env, electron = createRequire(import.meta.url)('electron');
    const child = spawn(electron, [fileURLToPath(new URL('./helper-ready-main.js', import.meta.url)), '--use-mock-keychain'], {
      cwd: desktop, timeout: 80000, killSignal: 'SIGKILL', env: {...env, HELPER_PROBE_DIR: folder, HELPER_PROBE_CONTACT: contact ? '1' : '', HELPER_PROBE_BLOCK_MS: String(BLOCK_MS)}});
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { out += data; });
    await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
    const said = /PROBE (\{.*\})/.exec(out);
    assert.ok(said, `the probe said nothing: ${out.slice(-600)}`);
    return JSON.parse(said[1]);
  } finally { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5}); }
}

test('a start blocked as the Keychain question blocks it keeps its network helper, and the window loads', {...needsElectron, timeout: 90000}, async t => {
  // Together, so the wait is spent once. Without the contact the helper is a new one: the block is long enough to show the bug. Only on a Mac, where the question exists and the limit was measured.
  const [kept, lost] = await Promise.all([blockedStart(true), process.platform === 'darwin' ? blockedStart(false) : null]);
  assert.deepEqual(kept, {found: true, startedAgain: false, loaded: 'helper probe'});
  if (lost) assert.equal(lost.startedAgain, true); else t.diagnostic('the start without the contact is compared on a Mac only');
});
