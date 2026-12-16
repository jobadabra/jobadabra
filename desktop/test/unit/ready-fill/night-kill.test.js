// A night's browser ends by a kill (desktop/ready-fill/night-browser.mjs killNight; owner, 16 Dec 2026: "kill, don't close"): only the processes that carry this
// night's own profile are killed, never the runner itself or another night's browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {killNight} from '../../../ready-fill/night-browser.mjs';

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
