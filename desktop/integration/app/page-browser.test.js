// Guard: safety — the page browser (lib/page-browser/, not wired yet): our real extension fills a practice form in a second process of the app that has no control connection and nothing of the person's,
// and code never presses where another site's frame is (every robot check is one). A made-up person; the practice pages are this test's own; nothing presses Submit.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createPageBrowser} from '../../lib/page-browser/index.js';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {needsElectron} from '../../test/needs-electron.js';

const desktop = fileURLToPath(new URL('../..', import.meta.url));
// The real start, handed in on purpose: the throwaway engine of this checkout, off-screen, which opens this test's own pages only (as quit-ends.test.js starts its own).
// Asked inside a test only: where the engine is not installed, asking downloads it, and every other rendering test then stops skipping (Windows CI, 23 Dec 2026).
const own = () => ({execPath: createRequire(import.meta.url)('electron'), desktop, spawn});
const PDF = Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
const PERSON = {name: 'Alex Example', first_name: 'Alex', last_name: 'Example', firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', phone: '+41 79 000 00 00', city: 'Geneva', country: 'Switzerland'};
const field = (id, label, more = '') => `<p><label for="${id}">${label} *</label><br><input id="${id}" name="${id}" ${more} required></p>`;
// A menu that opens and picks only for a real press, as a hand gives it.
const MENU = `<p><label id="travel-l">Can you travel? *</label><br><button type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="travel-l" id="travel">Select…</button></p><div role="listbox" id="list" hidden><div role="option">Yes</div><div role="option">No</div></div>`;
const pageOf = frame => `<!doctype html><html lang="en"><title>Practice Engineer · Apply</title><h1>Practice Engineer</h1><form id="f" action="/sent" method="post">
${field('first_name', 'First name', 'autocomplete="given-name"')}${field('last_name', 'Last name', 'autocomplete="family-name"')}${field('email', 'Email', 'type="email" autocomplete="email"')}${field('phone', 'Phone', 'type="tel" autocomplete="tel"')}
${MENU}${field('resume', 'CV', 'type="file" accept=".pdf"')}${frame ? `<iframe src="${frame}" width="320" height="90"></iframe>` : ''}<button type="submit">Submit application</button></form>
<script>const $ = id => document.getElementById(id);
$('travel').onclick = e => { if (e.isTrusted) { $('list').hidden = !$('list').hidden; $('travel').setAttribute('aria-expanded', String(!$('list').hidden)); } };
$('list').onclick = e => { if (e.isTrusted && e.target.getAttribute('role') === 'option') { $('travel').textContent = e.target.textContent; $('list').hidden = true; $('travel').setAttribute('aria-expanded', 'false'); } };
setInterval(() => fetch('/state', {method: 'POST', body: JSON.stringify({first: $('first_name').value, last: $('last_name').value, email: $('email').value, phone: $('phone').value, travel: $('travel').textContent, cv: $('resume').files[0]?.name || '',
  webdriver: navigator.webdriver, node: typeof process + typeof require, channel: typeof jobadabraPage})}), 200);</script></html>`;
const FRAME = '<!doctype html><body><button style="width:300px;height:70px">I am a person</button><script>for (const type of ["pointerdown", "mousedown", "click"]) document.addEventListener(type, () => fetch("/frame-pressed", {method: "POST"}), true)</script>';

/** The practice site: what the page last said of itself, and how often Submit or the other site's frame was pressed. */
async function practiceSite() {
  const seen = {state: null, sent: 0, framePressed: 0};
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', data => { body += data; });
    request.on('end', () => {
      if (request.url === '/state') seen.state = JSON.parse(body);
      if (request.url === '/sent') seen.sent++;
      if (request.url === '/frame-pressed') seen.framePressed++;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(request.url === '/frame' ? FRAME : pageOf(request.url.startsWith('/with-frame') ? `http://localhost:${server.address().port}/frame` : ''));
    });
  });
  await new Promise(resolve => server.listen(0, resolve));
  return {seen, at: name => `http://127.0.0.1:${server.address().port}/${name}/apply`, close: () => { server.closeAllConnections(); server.close(); }};
}
/** The extension with this computer's plain addresses allowed: a practice page has no certificate. */
function practiceExtension(into) {
  fs.cpSync(path.join(desktop, '..', 'extension'), into, {recursive: true});
  for (const name of ['settle-tabs.js', 'tab-report.js', 'background.js', 'messages-panel.js', 'submit-watch.js']) {
    const file = path.join(into, name), text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes('/^https:/'), `${name} no longer asks for https as this test expects`);
    fs.writeFileSync(file, text.replaceAll('/^https:/', '/^https?:/'));
  }
  const file = path.join(into, 'manifest.json'), manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.host_permissions = [...new Set([...manifest.host_permissions, 'http://localhost/*', 'http://127.0.0.1/*'])];
  fs.writeFileSync(file, JSON.stringify(manifest));
  return into;
}
/** Waits until `ready()` holds; the hang guard is not a speed limit. */
async function until(ready, what, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) if (await ready()) return;
  assert.fail(`never came: ${what()}`);
}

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
