// Guard: a live view whose connection to the hidden browser closes comes back by itself, on the page as it stands (lib/live-back.js, lib/live-view-handlers.js).
// Why (A288, owner live on 0.9.107, 23 Dec 2026): the lid was closed, the computer's sleep ended the connection, and the picture stayed gone while the form was still open.
// The sleep itself is not played: the same connection is cut. A fictional local page, a throwaway profile, a Chrome started as the app starts it; no network, no AI.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {openCdpSession} from '../../lib/cdp-session.js';
import {registerLiveViewHandlers} from '../../lib/live-view-handlers.js';


const PAGE = `<!doctype html><body style="margin:0;height:4000px"><input id="q" style="position:absolute;left:20px;top:1100px;width:300px;height:40px">`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (read, what) => { for (let i = 0; i < 200; i++) { const got = await read(); if (got) return got; await pause(50); } throw new Error(`never: ${what}`); };

test('A288: the connection is cut, and the picture comes back with the page where it was and the person\'s keys reaching it', {timeout: 40000}, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-live-back-'));
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(PAGE); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const chrome = spawn(chromium.executablePath(), [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-port=0', '--no-startup-window', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1440,900', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], {stdio: 'ignore', detached: process.platform !== 'win32'});
  const gone = new Promise(resolve => chrome.on('close', resolve));
  // Chrome's children write to the profile after the browser itself is gone (CI, 23 Dec 2026: ENOTEMPTY): the whole group is ended, and a leftover temp folder fails no test.
  t.after(async () => {
    if (process.platform === 'win32') chrome.kill(); else try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* Why: the group may already be gone, then there is nothing to end */ }
    await gone; server.close();
    try { fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}); } catch { /* Why: a leftover temp folder fails no test; the system clears it */ }
  });
  const port = await until(() => { try { return fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { return ''; } }, 'the debugging port');
  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?http://127.0.0.1:${server.address().port}/`, {method: 'PUT'})).json();
  const cdp = await openCdpSession(tab.webSocketDebuggerUrl);
  const read = async expression => (await cdp.send('Runtime.evaluate', {expression, returnByValue: true})).result?.value;
  await until(() => read('!!document.getElementById("q")'), 'the page');
  await read('scrollTo(0, 900); document.getElementById("q").focus(); document.getElementById("q").value = "ha"; 1');
  const sockets = [], seen = [], calls = new Map();
  class Socket extends WebSocket { constructor(url) { super(url); sockets.push(this); } }
  registerLiveViewHandlers({storage: {path: name => path.join(profile, name)}, ipcMain: {handle: (name, fn) => calls.set(name, fn)}, dialog: {}, page: async () => tab.webSocketDebuggerUrl,
    toWindow: (_, {message}) => seen.push(message), openCdp: url => openCdpSession(url, {WebSocketClass: Socket})});
  const call = (name, ...args) => calls.get(name)({sender: {}}, 's1', ...args), pictures = () => seen.filter(message => ['first', 'frame'].includes(message.kind));
  assert.deepEqual(await call('liveOpen', {keepPlace: true}), {ok: true});
  await until(() => pictures().length, 'the first picture');
  const before = pictures().length, cut = [...sockets];
  for (const socket of cut) socket.close();
  await until(() => sockets.length > cut.length && pictures().length > before, 'a picture after the cut');
  assert.equal(seen.some(message => message.kind === 'closed'), false, 'the window was not told that the page is hidden');
  assert.deepEqual(await read('[scrollY, document.getElementById("q").value]'), [900, 'ha'], 'the page as it stood');
  // The view stands once main says so; until then a key goes nowhere, so it is pressed on the new connection only.
  await until(async () => { await call('liveInput', {t: 'key', type: 'keyDown', key: 'x', text: 'x'}); await call('liveInput', {t: 'key', type: 'keyUp', key: 'x', up: true}); return (await read('document.getElementById("q").value')).includes('x'); }, 'a typed key');
  await call('liveClose');
  await cdp.detach();
});
