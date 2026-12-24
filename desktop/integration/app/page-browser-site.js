// The practice site, extension copy and start of the page browser shared by its integration tests (page-browser.test.js, page-browser-live.test.js). A made-up person; nothing here presses Submit.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const desktop = fileURLToPath(new URL('../..', import.meta.url));
// The real start, handed in on purpose: the throwaway engine of this checkout, off-screen, which opens this test's own pages only (as quit-ends.test.js starts its own).
// Asked inside a test only: where the engine is not installed, asking downloads it, and every other rendering test then stops skipping (Windows CI, 23 Dec 2026).
export const own = () => ({execPath: createRequire(import.meta.url)('electron'), desktop, spawn});
export const PDF = Buffer.from('%PDF-1.4\n%%EOF').toString('base64');
export const PERSON = {name: 'Alex Example', first_name: 'Alex', last_name: 'Example', firstName: 'Alex', lastName: 'Example', email: 'alex@example.com', phone: '+41 79 000 00 00', city: 'Geneva', country: 'Switzerland'};
const field = (id, label, more = '') => `<p><label for="${id}">${label} *</label><br><input id="${id}" name="${id}" ${more} required></p>`;
// A menu that opens and picks only for a real press, as a hand gives it.
const MENU = `<p><label id="travel-l">Can you travel? *</label><br><button type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="travel-l" id="travel">Select…</button></p><div role="listbox" id="list" hidden><div role="option">Yes</div><div role="option">No</div></div>`;
/** Pure: the practice form's page; `frame` an address of another site put in it as a frame (or none), `moving` when that frame jumps onto the menu at the first real mouse move. */
export const pageOf = (frame, moving = false) => `<!doctype html><html lang="en"><title>Practice Engineer · Apply</title><h1>Practice Engineer</h1><form id="f" action="/sent" method="post">
${field('first_name', 'First name', 'autocomplete="given-name"')}${field('last_name', 'Last name', 'autocomplete="family-name"')}${field('email', 'Email', 'type="email" autocomplete="email"')}${field('phone', 'Phone', 'type="tel" autocomplete="tel"')}
${MENU}${field('resume', 'CV', 'type="file" accept=".pdf"')}${frame ? `<iframe id="other" src="${frame}" width="320" height="90"></iframe>` : ''}<button type="submit">Submit application</button></form>
<script>const $ = id => document.getElementById(id);${moving ? `
// The frame moves onto the menu at the first real move of the mouse: between code's aim and its press, as a page that scrolls or lays itself out late.
document.addEventListener('mousemove', e => { if (e.isTrusted) { const at = $('travel').getBoundingClientRect(); Object.assign($('other').style, {position: 'fixed', left: at.left + 'px', top: at.top + 'px'}); } }, {once: true});` : ''}
$('travel').onclick = e => { if (e.isTrusted) { $('list').hidden = !$('list').hidden; $('travel').setAttribute('aria-expanded', String(!$('list').hidden)); } };
$('list').onclick = e => { if (e.isTrusted && e.target.getAttribute('role') === 'option') { $('travel').textContent = e.target.textContent; $('list').hidden = true; $('travel').setAttribute('aria-expanded', 'false'); } };
setInterval(() => fetch('/state', {method: 'POST', body: JSON.stringify({first: $('first_name').value, last: $('last_name').value, email: $('email').value, phone: $('phone').value, travel: $('travel').textContent, cv: $('resume').files[0]?.name || '',
  webdriver: navigator.webdriver, node: typeof process + typeof require, channel: typeof jobadabraPage})}), 200);</script></html>`;
export const FRAME = '<!doctype html><body><button style="width:300px;height:70px">I am a person</button><script>for (const type of ["pointerdown", "mousedown", "click"]) window.addEventListener(type, () => fetch("/frame-pressed", {method: "POST"}), true)</script>';

/** The practice site: what the page last said of itself, and how often Submit or the other site's frame was pressed. */
export async function practiceSite() {
  const seen = {state: null, sent: 0, framePressed: 0};
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', data => { body += data; });
    request.on('end', () => {
      if (request.url === '/state') seen.state = JSON.parse(body);
      if (request.url === '/sent') seen.sent++;
      if (request.url === '/frame-pressed') seen.framePressed++;
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(request.url === '/frame' ? FRAME : pageOf(/^\/(with|moving)-frame/.test(request.url) ? `http://localhost:${server.address().port}/frame` : '', request.url.startsWith('/moving-frame')));
    });
  });
  await new Promise(resolve => server.listen(0, resolve));
  return {seen, at: name => `http://127.0.0.1:${server.address().port}/${name}/apply`, close: () => { server.closeAllConnections(); server.close(); }};
}
/** The extension with this computer's plain addresses allowed: a practice page has no certificate. */
export function practiceExtension(into) {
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
export async function until(ready, what, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) if (await ready()) return;
  assert.fail(`never came: ${what()}`);
}

