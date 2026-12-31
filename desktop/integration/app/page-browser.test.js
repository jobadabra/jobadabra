// Guard: safety — the page browser (lib/page-browser/, not wired yet): our real extension fills a practice form in a second process of the app that has no control connection and nothing of the person's,
// and code never presses where another site's frame is (every robot check is one). A made-up person; the practice pages are this test's own; nothing presses Submit.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createPageBrowser} from '../../lib/page-browser/index.js';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {needsElectron} from '../../test/needs-electron.js';
import {PDF, PERSON, own, practiceExtension, practiceSite, until} from './page-browser-site.js';

/** macOS: the priorities of the page browser's renderers (the page's and the extension worker's). Background priority is 4; a foreground process is well above 20. */
const rendererPriorities = pid => execFileSync('ps', ['-axo', 'ppid=,pri=,command=']).toString().split('\n').filter(line => Number(line.trim().split(/\s+/)[0]) === pid && line.includes('--type=renderer')).map(line => Number(line.trim().split(/\s+/)[1]));

for (const [name, frame] of [['practice', false], ['with-frame', true]]) {
  test(frame ? 'code presses nothing while another site\'s frame is on the page' : 'our extension fills a form in the page browser, menus and CV included', needsElectron, async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-page-browser-')), site = await practiceSite(), url = site.at(name), notes = [];
    const evidence = what => () => `${what}\n${JSON.stringify([site.seen, asked])}\n${notes.slice(-25).join('\n')}`;
    const asked = [], answer = body => { asked.push(...(body?.fields || [])); return {answers: (body?.fields || []).filter(each => /travel/i.test(each.label)).map(each => ({field: each.field, value: 'No'})), usd: 0}; };
    const standIn = await createStandIn({contact: PERSON, jobs: [{id: 'practice', url, title: 'Practice Engineer', company: 'Practice Company', kit: {answers: []}, cv: PDF}]}, {answer, pageKind: () => ({role: 'form', kind: 'form'}), log: (...said) => notes.push(said.map(each => (typeof each === 'string' ? each : JSON.stringify(each))).join(' ').slice(0, 300))});
    const browser = createPageBrowser({folder: path.join(folder, 'browser'), ...own(), extensionFrom: practiceExtension(path.join(folder, 'extension')), log: (...said) => notes.push(JSON.stringify(said).slice(0, 300))});
    try {
      const opened = await browser.open({url: `${url}#jobpilotto-fill`, port: standIn.port, token: 'night'});
      await until(() => site.seen.state?.cv && site.seen.state.phone, evidence('the filled fields'));
      const pressed = async () => (await browser.state()).refused.some(each => each.what === 'input');   // the menu's press: made on the plain page, refused beside another site's frame
      await until(async () => (frame ? pressed() : site.seen.state.travel === 'No'), evidence('the menu\'s press'), 30000);
      const {state} = site.seen, now = await browser.state();
      assert.deepEqual([state.first, state.last, state.email, state.cv], ['Alex', 'Example', 'alex@example.com', 'CV.pdf']);
      if (frame) { assert.equal(state.travel, 'Select…'); assert.equal(site.seen.framePressed, 0, 'code pressed inside another site\'s frame'); }
      else assert.equal(state.travel, 'No');
      assert.equal(site.seen.sent, 0, 'nothing may press Submit');
      // What a site can see, and what this process can reach.
      assert.deepEqual([state.webdriver, state.node, state.channel], [false, 'undefinedundefined', 'undefined']);
      assert.match(now.userAgent, /Electron\//, 'the browser says what it is');
      assert.equal(now.debuggingPort, false);
      assert.ok(now.profile.startsWith(fs.realpathSync(folder)) || now.profile.startsWith(folder), now.profile);
      assert.deepEqual(now.environment.filter(each => /JOBADABRA|ANTHROPIC|TOKEN|KEY/i.test(each)), []);
      assert.notEqual(opened.pid, process.pid);
      // Why (31 Dec 2026, GitHub Macs): at background priority the extension worker's registration took 3 to 60 s and more, and a job at a check did not move.
      if (process.platform === 'darwin') { const priorities = rendererPriorities(opened.pid); assert.ok(priorities.length >= 2 && priorities.every(each => each > 20), `a renderer of the page browser runs at background priority: ${priorities}`); }
      await assert.rejects(browser.open({url, port: standIn.port, token: 'night'}), /already holds a page/);
      const pid = opened.pid;
      assert.equal(await browser.close(), true);
      assert.throws(() => process.kill(pid, 0), 'the process ends with its page');
    } finally { await browser.close(); standIn.close?.(); site.close(); fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5}); }
  });
}

test('a real site is refused: this version opens pages of this computer only', needsElectron, async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-page-browser-'));
  const browser = createPageBrowser({folder, ...own()});
  try { await assert.rejects(browser.open({url: 'https://example.com/', port: 47999, token: 'none'}), /on this computer only/); }
  finally { await browser.close(); fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5}); }
});
