// Guard: release — a step that closes the hidden browser goes on only once it is gone; "did not answer" taken for "gone" made the next press red ("The background browser still holds its profile").
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {closeHiddenBrowser} from '../../lib/background-proof.mjs';

/** A profile whose browser is the fake `answer(request number, response, end)`; `end` is its exit: the port closes and the profile lock goes. */
async function fakeBrowser(t, answer) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-close-')), folder = path.join(profile, 'background-browser', 'profile');
  const lock = path.join(folder, process.platform === 'win32' ? 'lockfile' : 'SingletonLock');
  fs.mkdirSync(folder, {recursive: true});
  if (process.platform === 'win32') fs.writeFileSync(lock, ''); else fs.symlinkSync(`host-${process.pid}`, lock);   // a live process holds it
  const seen = {asked: 0, exited: false};
  const server = http.createServer((request, response) => answer(++seen.asked, response, seen));
  const leave = () => { seen.exited = true; fs.rmSync(lock, {force: true}); };
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  fs.writeFileSync(path.join(folder, 'DevToolsActivePort'), `${server.address().port}\n/devtools/browser/x`);
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(profile, {recursive: true, force: true}); });
  return {profile, seen, leave, shut: () => { server.closeAllConnections(); server.close(); }};
}

test('a browser that does not answer once is asked again, never taken for gone', async t => {
  const browser = await fakeBrowser(t, (n, response) => {
    if (n >= 3) { browser.leave(); browser.shut(); }
    response.destroy();
  });
  assert.equal(await closeHiddenBrowser(browser.profile), true);
  assert.equal(browser.seen.exited, true, 'it said gone while the browser still ran');
});

test('a closed port is not gone while a live process holds the profile', async t => {
  const browser = await fakeBrowser(t, (n, response) => response.destroy());
  browser.shut();
  const closing = closeHiddenBrowser(browser.profile);
  const first = await Promise.race([closing.then(() => 'said gone'), new Promise(done => { setImmediate(() => setImmediate(() => done('waiting'))); })]);
  browser.leave();
  assert.equal(await closing, true);
  assert.equal(first, 'waiting');
});

test('no browser was started: gone at once', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-close-'));
  t.after(() => fs.rmSync(profile, {recursive: true, force: true}));
  assert.equal(await closeHiddenBrowser(profile), true);
});
