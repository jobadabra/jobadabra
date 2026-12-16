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
 * own profile folder (a fresh temp folder per night, so no other process carries it), with every process under it.
 * Why (CI on #4798, Linux, 16 Dec 2026: "night: the profile was not removed (ENOTEMPTY)"): Chromium's children do not all carry --user-data-dir (the zygote's renderers,
 * crashpad); left alive, they kept writing into the profile after the kill, so its removal failed. Each match's whole tree is killed, as the app's own killTree does.
 * `list` returns [{pid, ppid, command}] (a test passes its own). -> the pids killed.
 */
export function killNight(profile, {list = processes, kill = pid => process.kill(pid, 'SIGKILL')} = {}) {
  if (!profile) return [];
  const mark = `--user-data-dir=${profile}`, all = list(), tree = new Set();
  for (const {pid, command} of all) if (pid !== process.pid && command.includes(mark)) tree.add(pid);
  for (let grew = tree.size > 0; grew;) {   // every descendant, read before any kill (a killed parent's children move to another parent)
    grew = false;
    for (const {pid, ppid} of all) if (!tree.has(pid) && tree.has(ppid) && pid !== process.pid) { tree.add(pid); grew = true; }
  }
  const killed = [];
  for (const pid of tree) { try { kill(pid); killed.push(pid); } catch { /* already gone */ } }
  return killed;
}

// Every process with its parent and command line: /proc on Linux (the runner), `ps` elsewhere (a developer's Mac).
function processes() {
  if (fs.existsSync('/proc/self/cmdline')) {
    return fs.readdirSync('/proc').filter(name => /^\d+$/.test(name)).map(name => {
      try {
        const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8'), ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
        return {pid: Number(name), ppid, command: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0').join(' ')};
      } catch { return null; }
    }).filter(Boolean);
  }
  return execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command='], {encoding: 'utf8'}).split('\n').map(line => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, command]) => ({pid: Number(pid), ppid: Number(ppid), command}));
}

/** True while `pid` runs: a zombie (killed, not yet reaped: a container's PID 1 may never reap it) counts as gone. */
export function running(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch (error) {
    if (error.code === 'ENOENT' && fs.existsSync('/proc/self/stat')) return false;
  }
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/**
 * Kill the night's browser and remove its profile, after waiting (at most 5 s) until every killed process is gone. -> nothing; never throws.
 * Why (CI on #4797, Linux): right after the kill, Chromium's helper processes may still write into the profile for a moment, so a single removal failed with
 * ENOTEMPTY; the removal is tried again (Node's own retries on ENOTEMPTY and EBUSY) and a folder still left is said, never thrown from a night's `finally`.
 * Nothing acts on a folder left: it is on the container's own temporary disk, which goes with the container after its run.
 */
export async function endNight(context, profile) {
  const gone = new Promise(resolve => { try { context?.once?.('close', resolve); } catch { resolve(); } });
  let killed = [];
  try { killed = killNight(profile); } catch { /* nothing to kill */ }
  if (killed.length) await Promise.race([gone, new Promise(resolve => setTimeout(resolve, 5000))]);   // nothing killed: nothing to wait for
  for (const until = Date.now() + 5000; killed.some(running) && Date.now() < until;) await new Promise(resolve => setTimeout(resolve, 50));   // no writer left in the folder
  try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 20, retryDelay: 100}); } catch (error) { console.error(`night: the profile was not removed (${error.code || error.message})`); }
}
