// Guard: safety — a press on the live view of a scrolled page lands where the person sees it (desktop/ready-fill/live.mjs, A226).
// Why (23 Dec 2026, owner: "click and typing is not working in the live preview"): the screencast's own scroll stayed 0, so all 25 presses on a scrolled page were refused.
// Chrome is started as the app starts it (new headless, the app's window size, a tab of its own, lib/cdp-session.js): Playwright's own launch reports the scroll right and hides the bug.
// A fictional local page, a throwaway profile; no network, no AI.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {openCdpSession} from '../../lib/cdp-session.js';
import {attachLive} from '../../ready-fill/live.mjs';

const PAGE = `<!doctype html><body style="margin:0;height:4000px"><input id="q" style="position:absolute;left:20px;top:1100px;width:300px;height:40px"><select id="s" aria-label="Permit" style="position:absolute;left:20px;top:1300px;width:300px;height:40px"><option value="">Choose</option><option value="y">Yes</option></select>`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (read, what) => { for (let i = 0; i < 200; i++) { const got = await read(); if (got) return got; await pause(50); } throw new Error(`never: ${what}`); };

test('A226: scroll, wait, click goes to the page and typing lands in the field', {timeout: 40000}, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-live-scroll-'));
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
  let input, shown, list = null, said = [];
  await attachLive({send: m => { if (m.kind === 'frame' || m.kind === 'first') shown = m; if (m.kind === 'select') list = m; }, onMessage: fn => { input = fn; }, onClose: () => {}}, cdp, {watchPress: () => why => said.push(why || 'sent')});
  await input({t: 'mouse', type: 'mouseWheel', x: 500, y: 350, deltaX: 0, deltaY: 900});
  await until(async () => await read('scrollY') === 900, 'the scroll');
  // The person waits to see the page: a press is made on a picture that knows its place (until then the app rightly refuses it). The old code never got one.
  await until(() => shown?.sy === 900, 'a picture of the scrolled page that knows its place');
  const at = {t: 'mouse', x: 100, y: 220, button: 'left', clickCount: 1, sx: shown.sx, sy: shown.sy};
  await input({...at, type: 'mousePressed', buttons: 1});
  await input({t: 'mouse', type: 'mouseReleased', x: 100, y: 220, button: 'left', clickCount: 1, buttons: 0});
  assert.deepEqual(said, ['sent']);
  for (const key of 'hi') { await input({t: 'key', type: 'keyDown', key, text: key}); await input({t: 'key', type: 'keyUp', key, up: true}); }
  await until(async () => await read('document.getElementById("q").value') === 'hi', 'the typed text');
  // Owner, 24 Dec 2026, his iPhone: a dropdown further down the page flashed open and shut, because its list was looked for as if the page had not been scrolled.
  const still = await until(() => shown?.sy === 900 && shown, 'a picture that knows its place after the typing');
  const down = {t: 'mouse', x: 100, y: 420, button: 'left', clickCount: 1, sx: still.sx, sy: still.sy};
  await input({...down, type: 'mousePressed', buttons: 1});
  await input({...down, type: 'mouseReleased', buttons: 0});
  assert.deepEqual([list?.label, list?.options.map(option => option.value)], ['Permit', ['', 'y']]);
  await input({t: 'choose', id: list.id, value: 'y'});
  await until(async () => await read('document.getElementById("s").value') === 'y', 'the chosen answer');
});
