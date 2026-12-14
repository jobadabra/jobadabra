// Windows: an npm-installed Claude Code or Codex (claude.cmd / codex.cmd) is started without a shell, as the program its shim names (lib/win-cli-start.js).
// Why (3 Dec 2026, a real Windows user, told to the owner by phone; JOB-226): Node refuses to start a .cmd without a shell (EINVAL), so the app said "did not start" forever.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {readShim, startLine, cliSpawn} from '../../../lib/win-cli-start.js';
import {claudeBinary} from '../../../lib/apply.js';
import {codexBinary} from '../../../lib/ai/codex-cli.js';

const w = path.win32.join;
const NPM = 'C:\\Users\\x\\AppData\\Roaming\\npm';
// The shim npm (cmd-shim) writes for a Node script, and the one for a package whose bin is a native .exe.
const NODE_SHIM = `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n`;
const EXE_SHIM = `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n`;

test('a shim for a Node script runs that script with node, found beside the shim or on PATH', () => {
  const script = w(NPM, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const onPath = 'C:\\Program Files\\nodejs\\node.exe';
  const env = {PATH: `C:\\Windows;C:\\Program Files\\nodejs;${NPM}`};
  const file = w(NPM, 'codex.cmd');
  assert.deepEqual(readShim(file, {read: () => NODE_SHIM, exists: f => f === script || f === onPath, env}), {program: onPath, args: [script]});
  const beside = w(NPM, 'node.exe');
  assert.deepEqual(readShim(file, {read: () => NODE_SHIM, exists: f => [script, beside, onPath].includes(f), env}), {program: beside, args: [script]});
  assert.equal(readShim(file, {read: () => NODE_SHIM, exists: f => f === script, env}), null, 'no node anywhere: not startable, never a shell');
});

test('a shim for a native .exe runs that .exe directly', () => {
  const exe = w(NPM, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  assert.deepEqual(readShim(w(NPM, 'claude.cmd'), {read: () => EXE_SHIM, exists: f => f === exe, env: {}}), {program: exe, args: []});
});

test('startLine: only a .cmd/.bat on Windows changes; an unreadable shim is left as is (it fails as before, honestly)', () => {
  const exe = w(NPM, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const deps = {platform: 'win32', read: () => EXE_SHIM, exists: f => f === exe, env: {}};
  assert.deepEqual(startLine(w(NPM, 'claude.cmd'), ['--version'], deps), [exe, ['--version']]);
  assert.deepEqual(startLine(w(NPM, 'CLAUDE.CMD'), ['auth', 'status'], deps), [exe, ['auth', 'status']]);
  assert.deepEqual(startLine('C:\\x\\claude.exe', ['--version'], deps), ['C:\\x\\claude.exe', ['--version']]);
  assert.deepEqual(startLine('/usr/local/bin/claude', ['-p'], {...deps, platform: 'darwin'}), ['/usr/local/bin/claude', ['-p']]);
  assert.deepEqual(startLine(w(NPM, 'claude.cmd'), ['-p'], {...deps, read: () => { throw new Error('gone'); }}), [w(NPM, 'claude.cmd'), ['-p']]);
  assert.deepEqual(startLine(w(NPM, 'claude.cmd'), ['-p'], {...deps, read: () => '@echo off\r\nwhoami\r\n'}), [w(NPM, 'claude.cmd'), ['-p']]);
});

test('a shim never reaches a shell: cliSpawn passes no shell option and the resolved program', () => {
  const exe = w(NPM, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const seen = [];
  cliSpawn(w(NPM, 'claude.cmd'), ['-p', 'a "quoted" & piped | text'], {env: {}}, {platform: 'win32', read: () => EXE_SHIM, exists: f => f === exe, env: {},
    spawnFn: (...call) => { seen.push(call); return {}; }});
  assert.deepEqual(seen[0].slice(0, 2), [exe, ['-p', 'a "quoted" & piped | text']]);
  assert.equal(seen[0][2].shell, undefined);
});

test('the finders take a real .exe in any folder before an npm .cmd (a reinstall with the official line wins)', () => {
  const home = 'C:\\Users\\x', local = w(home, '.local', 'bin');
  const env = {PATH: `C:\\Windows;${NPM};${local}`, USERPROFILE: home, APPDATA: 'C:\\Users\\x\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local'};
  const files = new Set([w(NPM, 'claude.cmd'), w(local, 'claude.exe'), w(NPM, 'codex.cmd'), w(local, 'codex.exe')]);
  assert.equal(claudeBinary(env, f => files.has(f), 'win32', () => [], ''), w(local, 'claude.exe'));
  assert.equal(codexBinary(env, f => files.has(f), 'win32', ''), w(local, 'codex.exe'));
  files.delete(w(local, 'claude.exe'));
  assert.equal(claudeBinary(env, f => files.has(f), 'win32', () => [], ''), w(NPM, 'claude.cmd'), 'only the npm shim: it is still found (and started through its program)');
});

test('on Windows itself: a real npm-style shim starts through cliSpawn and answers', {skip: process.platform !== 'win32' && 'needs Windows: Node refuses .cmd only there'}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shim-'));
  const pkg = path.join(dir, 'node_modules', 'fake-cli', 'bin');
  fs.mkdirSync(pkg, {recursive: true});
  fs.writeFileSync(path.join(pkg, 'cli.js'), 'console.log("9.9.9 " + process.argv.slice(2).join("|"));');
  fs.writeFileSync(path.join(dir, 'fake.cmd'), NODE_SHIM.replace('@openai\\codex\\bin\\codex.js', 'fake-cli\\bin\\cli.js'));
  fs.copyFileSync(process.execPath, path.join(dir, 'node.exe'));
  assert.throws(() => execFileSync(path.join(dir, 'fake.cmd'), ['--version']), /EINVAL/, 'the bug: Node refuses the .cmd itself');
  const out = await new Promise((resolve, reject) => {
    const child = cliSpawn(path.join(dir, 'fake.cmd'), ['--version', 'a & b'], {stdio: ['ignore', 'pipe', 'inherit']});
    let text = '';
    child.stdout.on('data', chunk => { text += chunk; });
    child.on('error', reject);
    child.on('close', () => resolve(text.trim()));
  });
  assert.equal(out, '9.9.9 --version|a & b');
  fs.rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});   // Windows can hold node.exe for a moment after it exits (EBUSY, 15 Dec 2026)
});
