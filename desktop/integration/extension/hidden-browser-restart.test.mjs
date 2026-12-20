// Exercises the app's hidden-browser restart on a disposable profile and fictional loopback forms.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {endBrowser} from '../../e2e/lib/browser-end.mjs';
import {evaluate} from '../../e2e/lib/cdp-evaluate.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {pollUntil, stepTimeLeft} from '../../e2e/lib/wait-on-state.mjs';
import {createBackgroundBrowser} from '../../lib/background-browser.js';

const TEST_MS = 60000;
const endings = ['clean close', 'SIGTERM', 'SIGKILL'];

for (const ending of endings) test(`the first application window after ${ending} leaves the old tab closed`,
  {skip: process.platform === 'win32' && ending !== 'clean close', timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-hidden-restart-'));
  const storage = {path: name => path.join(folder, name)};
  const profile = storage.path(path.join('background-browser', 'profile'));
  const cleanup = () => endBrowser({profile});
  onHang(cleanup);
  let signedIn;
  const server = http.createServer((request, response) => {
    if (request.url === '/sign-in') response.setHeader('set-cookie', 'sign_in=fictional; Max-Age=3600; Path=/; HttpOnly');
    if (request.url === '/old-form') response.setHeader('set-cookie', 'visit=temporary; Path=/');
    if (request.url === '/new-form') signedIn = (request.headers.cookie || '').split('; ').includes('sign_in=fictional');
    response.writeHead(200, {'content-type': 'text/html'});
    response.end('<!doctype html><label>Name <input></label>');
  }).listen(0, '127.0.0.1');
  onHang(() => server.close());
  try {
    await once(server, 'listening');
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;
    let child;
    const app = (options = {}) => createBackgroundBrowser(storage, {find: () => chromium.executablePath(), reaper: () => {},
      spawn: (file, args, spawnOptions) => (child = spawn(file, [...args, '--no-sandbox', '--use-mock-keychain', '--password-store=basic',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'], spawnOptions)), ...options});
    const launch = async browser => {
      const live = await browser.start({port, token: 'fictional-token'});
      const response = await fetch(`http://127.0.0.1:${live.port}/json/list`);
      const worker = (await response.json()).find(target => target.type === 'service_worker' && target.url.endsWith('/background-owned.js'));
      return expression => evaluate(worker.webSocketDebuggerUrl, expression);
    };
    const open = (run, url) => run(`chrome.windows.create({url: ${JSON.stringify(url)}, focused: false}).then(window => window.id)`);
    const tabs = async browser => (await browser.send('Target.getTargets')).targetInfos.filter(target => target.type === 'page').map(target => target.url);
    const cookies = async browser => (await browser.send('Storage.getCookies')).cookies.map(cookie => cookie.name).sort();
    const waitFor = async (read, accepts, what) => {
      const {value} = await pollUntil(read, accepts, {capMs: stepTimeLeft(), what});
      assert.ok(accepts(value), `${what}; last seen ${JSON.stringify(value)}`);
      return value;
    };

    at('saving a sign-in to the profile before the browser can be interrupted');
    const seed = app(), setup = await launch(seed);
    await open(setup, `${base}/sign-in`);
    await waitFor(() => cookies(seed), names => names.includes('sign_in'), 'the sign-in cookie was stored');
    assert.equal(await seed.quit(), true, 'the sign-in browser exited cleanly');

    at('opening a fictional form and writing state to the profile');
    const first = app(), before = await launch(first);
    await before('chrome.storage.local.set({restartTest: "kept"})');
    await open(before, `${base}/old-form`);
    await waitFor(() => tabs(first), urls => urls.includes(`${base}/old-form`), 'the old form opened');
    await waitFor(() => cookies(first), names => names.length === 2, 'the old form set both cookies');
    if (ending === 'clean close') assert.equal(await first.quit(), true, 'the first browser exited before restart');
    else {
      at('waiting for Chromium to save the old tab before interrupting it');
      const sessions = path.join(profile, 'Default', 'Sessions');
      await waitFor(() => fs.existsSync(sessions) && fs.readdirSync(sessions).filter(name => name.startsWith('Session_'))
        .some(name => fs.readFileSync(path.join(sessions, name)).includes(`${base}/old-form`)), Boolean, 'Chromium saved the old tab');
      const exited = once(child, 'exit');
      assert.ok(child.kill(ending), `sent ${ending} to the disposable browser`);
      await exited;
      await cleanup();
    }

    at('opening the first application window after restart');
    const second = app(), after = await launch(second);
    const keptCookies = await cookies(second);
    t.diagnostic(`Cookies after restart: ${keptCookies.join(', ') || 'none'}`);
    await open(after, `${base}/new-form`);
    const urls = await waitFor(() => tabs(second), addresses => addresses.includes(`${base}/new-form`), 'the new form opened');
    const opened = urls.filter(url => url?.startsWith(base)).map(url => new URL(url).pathname).sort();
    assert.deepEqual(opened, ['/new-form'], 'only the new form should be open after restart');
    assert.deepEqual(await after('chrome.storage.local.get("restartTest")'), {restartTest: 'kept'}, 'the extension storage survived');
    assert.ok(keptCookies.includes('sign_in'), 'the durable sign-in cookie survived');
    assert.equal(await waitFor(() => signedIn, received => received !== undefined, 'the new form answered'), true, 'the new form received the sign-in cookie');
    if (ending === 'clean close') {
      assert.ok(keptCookies.includes('visit'), 'the session-only cookie survived a clean close');
      at('refusing to launch over a running browser whose debugging port is unavailable');
      const silent = app({fetchImpl: () => { throw new Error('debugging port unavailable'); }, spawn: () => assert.fail('the profile still has a browser')});
      await assert.rejects(silent.start({port, token: 'fictional-token'}), /still holds its profile/);
    }
  } finally {
    server.close();
    await cleanup();
    fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5});
  }
}));
