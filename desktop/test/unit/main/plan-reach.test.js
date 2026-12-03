// Why an install did not finish (lib/plan-reach.js): offline, the installer's site blocked, else failed; and the sentence each one shows (renderer/ai-engine-view.js runOutcome).
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';
import {SITE, whyFailed} from '../../../lib/plan-reach.js';
import {runOutcome} from '../../../renderer/ai-engine-view.js';
import {INSTALL_LINES} from '../../../renderer/ai-plan-guide.js';

const hadBinary = existsSync(new URL('../../../node_modules/electron/path.txt', import.meta.url));
const net = ({online = true, answers = true} = {}) => {
  const asked = [];
  return {asked, isOnline: () => online, fetch: async url => { asked.push(url); if (!answers) throw new Error('ECONNREFUSED'); return {status: 200}; }};
};

test('offline, blocked or failed, from one look at the network and one request to the installer\'s own site', async () => {
  assert.equal(await whyFailed('claude', {net: net({online: false})}), 'offline');
  const blocked = net({answers: false});
  assert.equal(await whyFailed('openai', {net: blocked}), 'blocked');
  assert.deepEqual(blocked.asked, ['https://chatgpt.com/'], 'the site the official line downloads from');
  assert.equal(await whyFailed('git', {net: net()}), 'failed', 'the site answered: the installer itself failed');
  assert.equal(await whyFailed('claude', {}), 'failed', 'no Electron network (plain Node): nothing is guessed');
  assert.equal(existsSync(new URL('../../../node_modules/electron/path.txt', import.meta.url)), hadBinary, 'plain Node never imports electron: that would download its binary (#4487, Windows CI)');
  // A site that redirects (a locale or login page) answered: Electron rejects a redirect only when told not to follow one (Gitar on #4487).
  const redirects = {isOnline: () => true, fetch: async (url, options) => { if (options.redirect === 'manual') throw new Error('Redirect was cancelled'); return {status: 200}; }};
  assert.equal(await whyFailed('claude', {net: redirects}), 'failed', 'a redirect is an answer, not a block');
});

test('each site is the host of its official install line', () => {
  for (const family of ['claude', 'openai']) for (const line of Object.values(INSTALL_LINES[family])) assert.ok(line.includes(SITE[family]), `${family}: ${line}`);
});

test('offline asks to connect and press Install again; blocked names the site and shows the steps; failed stays as it was', () => {
  const offline = runOutcome('install', {ok: false, reason: 'offline'}, 'nothing', 'claude');
  assert.match(offline.problem, /offline/);
  assert.equal(offline.manual, false, 'nothing to do by hand while offline');
  const blocked = runOutcome('install', {ok: false, reason: 'blocked'}, 'nothing', 'openai');
  assert.match(blocked.problem, /can't reach chatgpt\.com/);
  assert.equal(blocked.manual, true);
  assert.match(runOutcome('install-git', {ok: false, reason: 'blocked'}, 'needs-git', 'git').problem, /github\.com/);
  assert.match(runOutcome('install', {ok: false, reason: 'failed'}, 'nothing', 'claude').problem, /did not finish/);
});
