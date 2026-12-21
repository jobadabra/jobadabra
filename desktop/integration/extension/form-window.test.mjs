// Show in a window moves a held form into a new window of Jobadabra's own browser: a real Chromium (headless here, never a visible window on a developer's
// screen), the app's own lib/form-window.js, a fictional local form. The address, the cookie, the origin's storage and the answers arrive; the profile is gone after.
// Stood in: the hand-off (the shape live.mjs handoffOf reads from the hidden tab) and the page. Nothing here reaches the owner's app, profile or a real site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {evaluate} from '../../e2e/lib/cdp-evaluate.mjs';
import {createFormWindow} from '../../lib/form-window.js';

const TEST_MS = 45000;   // a hang guard: the browser starts in ~1 s and the move takes ~2 s
const FORM = `<!doctype html><title>Apply</title><form>
<label for="first">First name</label><input id="first">
<label for="mail">Email</label><input id="mail" type="email">
<label><input id="terms" type="checkbox"> I agree</label>
<label for="country">Country</label><select id="country"><option value="">Choose</option><option value="CH">Switzerland</option></select>
<fieldset><legend>Work setup</legend>
<label><input name="setup" type="radio" value="office" checked> Office</label>
<label><input name="setup" type="radio" value="remote"> Remote</label>
</fieldset>
<fieldset><legend>Tools</legend>
<label><input name="tools" type="checkbox" value="1" checked> SQL</label>
<label><input name="tools" type="checkbox" value="2"> Excel</label>
<label><input name="tools" type="checkbox" value="3"> Python (pandas, NumPy)</label>
</fieldset>
<label for="pw">Password</label><input id="pw" type="password">
</form>`;

test('the held form arrives in the window with its cookie, storage and answers, and its profile goes when the window closes', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(FORM); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close());
  t.after(() => { if (server.listening) server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/apply`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-form-window-'));
  const storage = {path: name => path.join(dir, name)};
  at('opening the window');
  const opened = await createFormWindow(storage, {find: () => chromium.executablePath(), headless: true,
    // Why (21 Dec 2026, #5060): the Linux runner refuses a raw Chrome sandbox; Playwright's launches already disable it. This fixture-only launch uses the same flag and keeps startup errors visible.
    spawn: (file, args, options) => spawn(file, [...args, '--no-sandbox'], {...options, stdio: ['ignore', 'ignore', 'inherit']})}).open();
  assert.equal(opened.ok, true, opened.error);
  onHang(() => opened.close());
  t.after(() => opened.close());
  const handoff = {url, storage: {cookies: [{name: 'sid', value: 'abc', domain: '127.0.0.1', path: '/', secure: false, httpOnly: false, size: 6, session: true}],
      origins: [{origin: new URL(url).origin, localStorage: [{name: 'draft', value: 'step-2'}]}]}, sessionStorage: {seen: '1'},
    snapshot: {fields: [{id: 'first', type: 'text', value: 'Ada'}, {id: 'mail', type: 'email', value: 'ada@example.test'}, {id: 'terms', type: 'checkbox', value: true},
      {id: 'country', type: 'select-one', value: 'CH', picked: true}, {name: 'setup', type: 'radio', shown: 'Remote', value: true},
      ...[['SQL', false], ['Excel', true], ['Python (pandas, NumPy)', true]].map(([label, value]) => ({name: 'tools', type: 'checkbox', label, value})), {id: 'pw', type: 'password', value: 'never'}], files: []}};
  at('moving the form');
  const moved = await opened.move(handoff);
  assert.deepEqual({ok: moved.ok, kept: moved.kept, of: moved.of}, {ok: true, kept: 7, of: 7}, 'every answer, never the password');
  at('reading the window');
  const profile = fs.readdirSync(storage.path('form-windows')).map(name => path.join(storage.path('form-windows'), name))[0];
  const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(target => target.type === 'page');
  const seen = await evaluate(page.webSocketDebuggerUrl, `JSON.stringify({url: location.href, cookie: document.cookie, draft: localStorage.getItem('draft'), seen: sessionStorage.getItem('seen'),
    first: first.value, mail: mail.value, terms: terms.checked, country: country.value, setup: [...document.getElementsByName('setup')].map(radio => radio.checked), tools: [...document.getElementsByName('tools')].map(box => box.checked), pw: pw.value})`);
  assert.deepEqual(JSON.parse(seen), {url, cookie: 'sid=abc', draft: 'step-2', seen: '1', first: 'Ada', mail: 'ada@example.test', terms: true, country: 'CH', setup: [false, true], tools: [false, true, true], pw: ''}, 'each pick on its own option, and the one left empty is empty');
  at('closing the window');
  opened.close();
  for (const end = Date.now() + 10000; fs.existsSync(profile) && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(fs.existsSync(profile), false, 'its cookies and storage leave with the window');
  server.close();
}));
