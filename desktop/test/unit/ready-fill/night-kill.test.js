// A night's browser ends by a kill (desktop/ready-fill/night-browser.mjs killNight; owner, 16 Dec 2026: "kill, don't close"): only the processes that carry this
// night's own profile are killed, never the runner itself or another night's browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {killNight, running} from '../../../ready-fill/night-browser.mjs';

test('only this night\'s browser processes are killed', () => {
  const profile = '/tmp/jp-night-abc123', killed = [];
  const list = () => [
    {pid: 101, command: `/ms-playwright/chrome --headless=new --user-data-dir=${profile} --no-sandbox`},
    {pid: 102, command: `/ms-playwright/chrome --type=crashpad-handler --user-data-dir=${profile}`},
    {pid: 103, command: '/ms-playwright/chrome --user-data-dir=/tmp/jp-night-other'},
    {pid: process.pid, command: `node main.mjs --user-data-dir=${profile}`},
    {pid: 104, command: 'node main.mjs'},
  ];
  assert.deepEqual(killNight(profile, {list, kill: pid => killed.push(pid)}), [101, 102]);
  assert.deepEqual(killed, [101, 102]);
  assert.deepEqual(killNight('', {list, kill: () => assert.fail('nothing to kill without a profile')}), []);
});

test('a process already gone is skipped, not an error', () => {
  const profile = '/tmp/jp-night-x';
  const list = () => [{pid: 7, command: `chrome --user-data-dir=${profile}`}];
  assert.deepEqual(killNight(profile, {list, kill: () => { throw Object.assign(new Error('ESRCH'), {code: 'ESRCH'}); }}), []);
});

test('every process under this night\'s browser goes too, even one that does not carry the profile (a renderer, crashpad); never the runner', () => {
  // Why (CI on #4798, Linux, 16 Dec 2026): children without --user-data-dir outlived the kill and kept writing into the profile, so its removal failed (ENOTEMPTY).
  const profile = '/tmp/jp-night-tree', killed = [];
  const list = () => [
    {pid: 1, ppid: 0, command: 'node main.mjs'},
    {pid: 200, ppid: process.pid, command: `/ms-playwright/chrome --user-data-dir=${profile}`},
    {pid: 201, ppid: 200, command: '/ms-playwright/chrome --type=zygote'},
    {pid: 202, ppid: 201, command: '/ms-playwright/chrome --type=renderer'},
    {pid: 203, ppid: 200, command: '/ms-playwright/chrome_crashpad_handler --database=/tmp/x'},
    {pid: 300, ppid: 1, command: '/ms-playwright/chrome --user-data-dir=/tmp/jp-night-other'},
    {pid: 301, ppid: 300, command: '/ms-playwright/chrome --type=renderer'},
  ];
  assert.deepEqual(killNight(profile, {list, kill: pid => killed.push(pid)}).sort(), [200, 201, 202, 203]);
  assert.deepEqual(killed.sort(), [200, 201, 202, 203]);
});

test('running: this process runs; a pid that does not exist does not', () => {
  assert.equal(running(process.pid), true);
  assert.equal(running(2 ** 22 + 12345), false);
});
