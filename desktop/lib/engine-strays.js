// Which engine processes a run of the app started and never saw end, so that a move can end them before it reads: note()/forget() (lib/pipeline-run.js), end() (lib/home-move.js).
// Why (2 Jan 2027): on a Mac or Linux an engine outlives an app that crashes or is killed, and what it writes after a move never reaches the new home. One file per process under
// `running/`, named by its pid; a process is only ever ended when its command still is the one noted (a pid is reused). Windows ends the engine with the app (libuv's job object).
// Guarded by: test/unit/main/engine-strays.test.js.
import {execFile} from 'node:child_process';
import fs from 'node:fs';
import {log as appLog} from './log.js';

const FOLDER = 'running';
/** Notes that engine process `pid` runs `module`, as a file under the app's folder. A write that fails is ignored: that run is then not ended before a move. */
export const note = (storage, pid, module) => { try { fs.mkdirSync(storage.path(FOLDER), {recursive: true}); fs.writeFileSync(storage.path(FOLDER, String(pid)), module); } catch {} };
/** Takes the note of `pid` away: its run ended. A note that cannot be removed is ignored; end() finds no such command and leaves the process alone. */
export const forget = (storage, pid) => { try { fs.rmSync(storage.path(FOLDER, String(pid)), {force: true}); } catch {} };

const commandOf = pid => new Promise(resolve => execFile('ps', ['-o', 'command=', '-p', String(pid)], (error, out) => resolve(error ? '' : out.trim())));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Ends every noted process that is not one of `ours` (this app's own live runs). -> true when each is gone; false when one is still there `giveUpMs` after it was killed: its note stays, and nothing is read beside it. */
export async function end(storage, ours = new Set(), {killAfterMs = 8000, giveUpMs = 10000, platform = process.platform, command = commandOf, running = alive, log = appLog} = {}) {
  let names = [];
  let gone = true;
  try { names = fs.readdirSync(storage.path(FOLDER)); } catch { return gone; }
  for (const pid of names.map(Number).filter(pid => pid > 1 && !ours.has(pid))) {
    let module = '';
    try { module = fs.readFileSync(storage.path(FOLDER, String(pid)), 'utf8'); } catch { continue; }
    if (platform !== 'win32' && module && `${await command(pid)} `.includes(` -m ${module} `)) {
      log('store', 'ending an engine run left from an earlier start, before the move', {pid, module});
      const signal = name => { try { process.kill(-pid, name); } catch { try { process.kill(pid, name); } catch {} } };
      signal('SIGTERM');
      const started = Date.now();
      let killed = false;
      while (running(pid) && Date.now() - started <= killAfterMs + giveUpMs) {
        if (!killed && Date.now() - started > killAfterMs) { signal('SIGKILL'); killed = true; }
        await new Promise(done => setTimeout(done, 100));
      }
      if (running(pid)) { log('store', 'an engine run left from an earlier start could not be ended', {pid, module}); gone = false; continue; }
    }
    forget(storage, pid);
  }
  return gone;
}
