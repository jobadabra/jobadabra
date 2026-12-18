// Layer 2 (throwaway Electrons): opening the app while it runs, or while it quits, ends with exactly one copy and its window, never a copy left without one.
// Why (18 Dec 2026, coordinator 27, the owner's dev app): a second copy started during a 15 s quit "neither quit nor showed a window" and stayed until killed. It waited for
// Electron's ready before quitting, and a copy refused the single-instance lock never gets ready on a Mac. A fake `app` cannot show it (test/unit/main/lifecycle.test.js resolves whenReady at once).
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {needsElectron} from '../../test/needs-electron.js';

const desktop = fileURLToPath(new URL('../..', import.meta.url));
const main = fileURLToPath(new URL('./second-copy-main.js', import.meta.url));
// The program itself, not its npm wrapper (a copy that hangs is then really stopped), resolved only inside a test that runs: requiring electron downloads its
// binary when it is missing, and on a machine without one that half-installed binary made other app tests run and fail (#4861, app (Windows)).
const electron = () => createRequire(import.meta.url)('electron');

const events = folder => { try { return fs.readFileSync(path.join(folder, 'events.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (check, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (check()) return true; await new Promise(resolve => setTimeout(resolve, 100)); } return check(); };
const has = (list, pid, event) => list.some(each => each.pid === pid && each.event === event);

function copies(folder, holdMs = 0) {
  const {ELECTRON_RUN_AS_NODE: _, ...env} = process.env;
  const start = () => spawn(electron(), [main], {cwd: desktop, stdio: 'ignore', env: {...env, SECOND_PROBE_DIR: folder, SECOND_PROBE_HOLD_MS: String(holdMs)}});
  // Why (#4880): Linux saw ENOTEMPTY in user-data. A signal only requests termination, so wait for every copy, including the relaunch, before removing its profile.
  const end = async () => {
    const pids = [...new Set(events(folder).map(each => each.pid))];
    for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
    assert.ok(await until(() => !pids.some(alive), 10000), 'the test copies exited before removing user-data');
    fs.rmSync(folder, {recursive: true, force: true});
  };
  return {start, end};
}

test('a copy opened beside a running one quits at once; the running one keeps its window', needsElectron, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-second-copy-')), run = copies(folder);
  try {
    const first = run.start();
    assert.ok(await until(() => has(events(folder), first.pid, 'ready'), 20000), 'the first copy started');
    const second = run.start();
    assert.ok(await until(() => second.exitCode !== null, 10000), 'the second copy was still running 10 s after it started: a copy without a window');
    assert.equal(second.exitCode, 0);
    assert.ok(await until(() => has(events(folder), first.pid, 'second copy seen'), 5000), 'the first copy heard of it (it brings its window forward)');
    assert.ok(alive(first.pid), 'the first copy goes on');
  } finally { await run.end(); }
});

test('a copy opened while the app quits ends with exactly one copy and its window', needsElectron, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-second-copy-')), run = copies(folder, 3000);
  try {
    const first = run.start();
    assert.ok(await until(() => has(events(folder), first.pid, 'ready'), 20000), 'the first copy started');
    process.kill(first.pid, 'SIGTERM');   // a quit from outside, held 3 s as Ready's last send holds it
    await new Promise(resolve => setTimeout(resolve, 500));
    const second = run.start();
    assert.ok(await until(() => second.exitCode !== null, 10000), 'the second copy was still running 10 s after it started: a copy without a window');
    assert.ok(await until(() => !alive(first.pid), 15000), 'the quitting copy ended');
    const fresh = () => events(folder).filter(each => each.event === 'ready' && each.pid !== first.pid && each.pid !== second.pid);
    assert.ok(await until(() => fresh().length > 0, 20000), 'nothing opened again after the quit: the person who opened the app is left with none');
    await new Promise(resolve => setTimeout(resolve, 1000));
    const running = [...new Set(events(folder).map(each => each.pid))].filter(alive);
    assert.deepEqual(running, [fresh()[0].pid], 'exactly one copy runs');
    assert.ok(has(events(folder), running[0], 'window'), 'and it has its window');
  } finally { await run.end(); }
});
