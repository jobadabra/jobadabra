// One night's browser, the same for every task of the cloud runner (spec docs/superpowers/specs/2026-11-08-cloud-browser-runner-design.md): a fresh profile, the night's copy of the extension pointed at the stand-in app,
// and the extension's storage set before any page opens. Moved out of night.mjs's fill (8 Nov 2026, cloud runner 1/4) so the read task starts the same browser.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {copyForNight} from './extension-copy.mjs';
import {setExtensionStorage} from './extension-storage.mjs';

/**
 * Starts the browser. `standIn` is createStandIn()'s; `owned` makes the copy the app-owned kind (no first-install windows, the background poll answered: lib/background-browser.js does the same on the Mac);
 * `storage` adds to the extension's settings (the read task's `backgroundOwner`). -> {context, worker, profile}. A start that fails closes what it opened and throws; the stand-in stays the caller's.
 */
export async function openNightBrowser({chromium, standIn, extensionDir, extraArgs = [], launchOptions = {}, owned = false, storage = {}}) {
  let profile = '', context = null;
  try {
    const copy = copyForNight(standIn.port, extensionDir, '', {owned});
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-night-'));
    context = await chromium.launchPersistentContext(profile, {headless: false, locale: 'en-US', ignoreDefaultArgs: ['--disable-extensions', '--disable-popup-blocking'], timeout: 90000, ...launchOptions,
      args: ['--headless=new', '--no-sandbox', `--disable-extensions-except=${copy}`, `--load-extension=${copy}`, '--no-first-run', '--no-default-browser-check', ...extraArgs]});
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', {timeout: 30000});
    await setExtensionStorage(worker, {workerUrl: `http://127.0.0.1:${standIn.port}`, token: 'night', ...storage});
    return {context, worker, profile};
  } catch (error) {
    await context?.close().catch(() => {});
    if (profile) fs.rmSync(profile, {recursive: true, force: true});
    throw error;
  }
}

/**
 * End a night's browser by killing it (SIGKILL), never by closing it (owner, 16 Dec 2026: "kill, don't close"): a killed browser's pages run no pagehide or unload, so
 * no page can send a submission as it ends; #4787's CI showed a graceful close letting a beacon through about 1 in 60 even under the net. The browser is found by its
 * own profile folder (a fresh temp folder per night, so no other process carries it). `list` returns [{pid, command}] (a test passes its own). -> the pids killed.
 */
export function killNight(profile, {list = processes, kill = pid => process.kill(pid, 'SIGKILL')} = {}) {
  if (!profile) return [];
  const mark = `--user-data-dir=${profile}`, killed = [];
  for (const {pid, command} of list()) {
    if (pid === process.pid || !command.includes(mark)) continue;
    try { kill(pid); killed.push(pid); } catch { /* already gone */ }
  }
  return killed;
}

// Every process with its command line: /proc on Linux (the runner), `ps` elsewhere (a developer's Mac).
function processes() {
  if (fs.existsSync('/proc/self/cmdline')) {
    return fs.readdirSync('/proc').filter(name => /^\d+$/.test(name)).map(name => {
      try { return {pid: Number(name), command: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0').join(' ')}; } catch { return null; }
    }).filter(Boolean);
  }
  return execFileSync('ps', ['-A', '-ww', '-o', 'pid=,command='], {encoding: 'utf8'}).split('\n').map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map(([, pid, command]) => ({pid: Number(pid), command}));
}

/**
 * Kill the night's browser and remove its profile, after waiting (at most 5 s) for the browser to be gone. -> nothing; never throws.
 * Why (CI on #4797, Linux): right after the kill, Chromium's helper processes may still write into the profile for a moment, so a single removal failed with
 * ENOTEMPTY; the removal is tried again (Node's own retries on ENOTEMPTY and EBUSY) and a folder still left is said, never thrown from a night's `finally`.
 * Nothing acts on a folder left: it is on the container's own temporary disk, which goes with the container after its run.
 */
export async function endNight(context, profile) {
  const gone = new Promise(resolve => { try { context?.once?.('close', resolve); } catch { resolve(); } });
  let killed = [];
  try { killed = killNight(profile); } catch { /* nothing to kill */ }
  if (killed.length) await Promise.race([gone, new Promise(resolve => setTimeout(resolve, 5000))]);   // nothing killed: nothing to wait for
  try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 20, retryDelay: 100}); } catch (error) { console.error(`night: the profile was not removed (${error.code || error.message})`); }
}
