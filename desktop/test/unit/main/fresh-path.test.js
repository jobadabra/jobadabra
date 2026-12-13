// A CLI installed while the app runs is found without a restart: Windows PATH read again (lib/fresh-path.js) and the chooser's status re-read (renderer/pages/ai-engine.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {parseRegPath, parseShellPath, refreshPath, shellPath} from '../../../lib/fresh-path.js';

const reg = path => `\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    ${path}\r\n\r\n`;

test('parseRegPath expands %VARS% from the environment', () => {
  assert.equal(parseRegPath(reg('C:\\a;%USERPROFILE%\\.codex\\bin'), {USERPROFILE: 'C:\\Users\\me'}), 'C:\\a;C:\\Users\\me\\.codex\\bin');
  assert.equal(parseRegPath('nothing', {}), '');
});

test('refreshPath adds the registry folders the running PATH lacks, never removes, and does nothing off Windows', async () => {
  const run = (cmd, args, options, done) => done(null, reg('C:\\old;C:\\new\\bin'));
  const env = {PATH: 'C:\\old;C:\\keep'};
  assert.equal(await refreshPath({env, platform: 'win32', run}), true);
  assert.deepEqual(env.PATH.split(';'), ['C:\\old', 'C:\\keep', 'C:\\new\\bin']);
  assert.equal(await refreshPath({env, platform: 'win32', run}), false, 'a second look adds nothing');
  assert.equal(await refreshPath({env: {PATH: '/bin'}, platform: 'linux', run}), false);
  assert.equal(await refreshPath({env: {PATH: 'x'}, platform: 'win32', run: (c, a, o, done) => done(new Error('no reg'))}), false);
});

test('both status handlers refresh PATH when their CLI is missing, and the chooser re-reads every CLI on focus and on a timer', () => {
  // Moved with the status handlers to lib/plan-handlers.js (2 Nov 2026): one status function for both families, so one look at the refresh covers both.
  const handlers = fs.readFileSync(new URL('../../../lib/plan-handlers.js', import.meta.url), 'utf8');
  assert.match(handlers, /refreshPath\(\)/, 'the status looks again after a PATH refresh');
  // A check that starts before the Mac's shell PATH is read finds nothing and leaves the card on "Checking" (run 47130042084, 3 Dec 2026).
  assert.match(handlers, /const handleVerify[^]*?await refreshPath\(\);\s*await verify\[family\]\(\)/, 'the check waits for the same PATH look before it looks for the CLI');
  for (const name of ['claudeCodeStatus', 'codexStatus', 'antigravityStatus']) assert.ok(handlers.includes(`'${name}'`), name);
  const page = fs.readFileSync(new URL('../../../renderer/pages/ai-engine.js', import.meta.url), 'utf8');
  assert.match(page, /for \(const which of Object\.keys\(CLI\)\) \{[^]*?CLI\[which\]\.status\(\)/, 'one loop over every CLI');
  for (const hook of ["addEventListener('focus', onFocus)", 'recheck(true)', "addEventListener('visibilitychange', onVisible)", 'setInterval(']) assert.ok(page.includes(hook), hook);
});

test('Mac: the login shell\'s PATH (nvm, fnm, a custom npm prefix) is added, around whatever the startup files print, at most once a minute', async () => {
  // A Finder-opened app's PATH is launchd's short one; a CLI under ~/.nvm was "not on this computer" (ai-setup-real.yml run 47119489476, 3 Dec 2026).
  assert.equal(parseShellPath('Welcome!\n__JOBADABRA_PATH__/Users/me/.nvm/versions/node/v22/bin:/usr/bin:relative__JOBADABRA_PATH__\nbye'), '/Users/me/.nvm/versions/node/v22/bin:/usr/bin');
  assert.equal(parseShellPath('no marks here'), '');
  const calls = [];
  const run = (shell, args, options, done) => { calls.push([shell, args[0]]); done(null, 'hi\n__JOBADABRA_PATH__/usr/bin:/Users/me/.nvm/versions/node/v22/bin__JOBADABRA_PATH__'); };
  const env = {PATH: '/usr/bin:/bin', SHELL: '/bin/bash'};
  assert.equal(await refreshPath({env, platform: 'darwin', run, now: 1e12}), true);
  assert.equal(env.PATH, '/usr/bin:/bin:/Users/me/.nvm/versions/node/v22/bin', 'appended after the app\'s own folders, never removing one');
  assert.deepEqual(calls, [['/bin/bash', '-ilc']], 'the person\'s own login shell');
  assert.equal(await refreshPath({env, platform: 'darwin', run, now: 1e12 + 3000}), false, 'the 3 s recheck starts no new shell');
  assert.equal(calls.length, 1);
  // Claude Code and Codex are checked at once: both get the shell's folders from one look.
  let answer;
  const slow = (shell, args, options, done) => { calls.push([shell, args[0]]); answer = () => done(null, '__JOBADABRA_PATH__/Users/me/.fnm/bin__JOBADABRA_PATH__'); };
  const first = {PATH: '/usr/bin'};
  const second = {PATH: '/usr/bin'};
  const both = [refreshPath({env: first, platform: 'darwin', run: slow, now: 3e12}), refreshPath({env: second, platform: 'darwin', run: slow, now: 3e12 + 10})];
  answer();
  assert.deepEqual(await Promise.all(both), [true, true]);
  assert.equal(second.PATH, '/usr/bin:/Users/me/.fnm/bin', 'the second check waits for the same look');
  assert.equal(calls.length, 2, 'one shell for both');
  const broken = {PATH: '/usr/bin'};
  assert.equal(await refreshPath({env: broken, platform: 'darwin', run: (s, a, o, done) => done(new Error('timed out'), ''), now: 4e12}), false, 'a shell that fails adds nothing');
  assert.equal(broken.PATH, '/usr/bin');
});

test('a real login shell prints its PATH between the marks (not on Windows)', {skip: process.platform === 'win32'}, async () => {
  // The first Mac fix asked for "$PATH__MARK", one empty variable: a fake shell's fixed answer hid it (3 Dec 2026).
  const got = await shellPath({HOME: process.env.HOME, SHELL: '/bin/sh', PATH: '/usr/bin:/bin:/jp-probe/bin'});
  assert.ok(got.split(':').includes('/jp-probe/bin'), `the shell's PATH came back: "${got}"`);
});

test('a shell that never answers (SIGTERM ignored, a child holding the pipe) still settles on our own timer', async () => {
  // Gitar on #4486: execFile's timeout alone never called back, so every status and check waited and the card stayed on "Checking".
  const silent = () => ({stdin: {end() {}}});
  assert.equal(await shellPath({SHELL: '/bin/zsh'}, silent, {limitMs: 5}), '');
});
