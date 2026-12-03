// Windows: start an npm-installed CLI (claude.cmd, codex.cmd) without a shell. Node refuses to start a .cmd or .bat without one (EINVAL since 18.20.2 / 20.12.2, the fix of
// CVE-2024-27980), so this reads the npm shim and starts the program it names: a native .exe directly, or a Node script with the node.exe beside the shim or on PATH.
// Why (3 Dec 2026, a real Windows user told the owner by phone; JOB-226): Claude Code installed with npm was found, never started, and the AI setup said "did not start, install again" forever.
// Invariants: never `shell: true` (a prompt, a schema or a path must never reach cmd.exe); a shim we cannot read is started as is and fails as before (an honest "did not start");
// off Windows, or for any file that is not .cmd/.bat, cliSpawn and cliExecFile are spawn and execFile unchanged. Guard: test/unit/main/win-cli-start.test.js.
import {execFile, spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SHIM = /\.(?:cmd|bat)$/i;
// The target a cmd-shim runs: "%dp0%\node_modules\...\cli.js" (or ...\bin\claude.exe), the LAST such path in the file (an earlier one is the shim's own `IF EXIST "%dp0%\node.exe"`).
const TARGET = /"%~?dp0%?\\?([^"%]+\.(?:exe|js|cjs|mjs))"/gi;

/** The program an npm shim starts -> {program, args} or null (not an npm shim, its target is gone, or a Node script with no node.exe to run it). */
export function readShim(file, {read = f => fs.readFileSync(f, 'utf8'), exists = fs.existsSync, env = process.env} = {}) {
  let text;
  try { text = String(read(file)); } catch { return null; }
  const found = [...text.matchAll(TARGET)].at(-1);
  if (!found) return null;
  const dir = path.win32.dirname(file), target = path.win32.join(dir, found[1]);
  if (!exists(target)) return null;
  if (/\.exe$/i.test(target)) return {program: target, args: []};
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
  const node = [dir, ...String(env[pathKey] || '').split(';').filter(Boolean)].map(folder => path.win32.join(folder, 'node.exe')).find(candidate => exists(candidate));
  return node ? {program: node, args: [target]} : null;
}

/** (file, args) -> [program, args] to start without a shell. Changes only a .cmd/.bat npm shim on Windows. */
export function startLine(file, args = [], {platform = process.platform, ...deps} = {}) {
  if (platform !== 'win32' || !SHIM.test(String(file))) return [file, args];
  const shim = readShim(file, deps);
  return shim ? [shim.program, [...shim.args, ...args]] : [file, args];
}

/** spawn(file, args, options) for a CLI: an npm shim on Windows starts as its program. deps: {platform, read, exists, env, spawnFn} (tests). */
export function cliSpawn(file, args, options = {}, {spawnFn = spawn, ...deps} = {}) {
  const [program, all] = startLine(file, args, {env: options.env || process.env, ...deps});
  return spawnFn(program, all, options);
}

/** execFile(file, args, options, callback) for a CLI, as cliSpawn. */
export function cliExecFile(file, args, options, callback, {runFn = execFile, ...deps} = {}) {
  const [program, all] = startLine(file, args, {env: options?.env || process.env, ...deps});
  return runFn(program, all, options, callback);
}
