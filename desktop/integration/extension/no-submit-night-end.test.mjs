// Guard: safety — a night's page can never send a submission as the night ends: the night's browser is killed, never closed (desktop/ready-fill/night-browser.mjs
// endNight), so no page runs pagehide or unload, while the net (no-submit.mjs) refuses what a living page sends.
// Why (owner, 16 Dec 2026, via the coordinator: "kill, don't close"): #4787 kept the net on through a graceful close (about:blank, a network cut, every verdict
// settled), and CI still saw a beacon to /apply reach the employer about 1 in 60 pages. Real: Chromium (Playwright, a persistent profile as the nights use), the net,
// endNight's kill. Stood in: employer pages on loopback. The positive control: the same page left gracefully (navigated away) does send itself, on its own stand-in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, clocked} from '../../e2e/lib/test-clock.mjs';
import {net} from '../../ready-fill/no-submit.mjs';
import {endNight} from '../../ready-fill/night-browser.mjs';

const TEST_MS = 180000;
const NIGHTS = 3, PAGES = 20;   // 60 pages ended by the night's kill
// A filled form that, like some application pages, sends itself on the way out: a beacon and a keepalive POST.
const PAGE = `<!doctype html><html><body><form><input name="name" value="Alex Morgan"></form>
<script>addEventListener('pagehide', () => { navigator.sendBeacon('/jobs/123/apply', 'name=Alex+Morgan'); fetch('/jobs/123/apply', {method: 'POST', body: 'k', keepalive: true}); });</script>
</body></html>`;

const serve = posts => http.createServer((request, response) => {
  if (request.method === 'POST') posts.push(request.url);
  request.resume();
  response.writeHead(200, {'content-type': 'text/html', connection: 'close'}); response.end(request.method === 'GET' ? PAGE : '');
});

test('a night ends by a kill: none of its pages\' way-out sends reaches the employer (positive control: a page left gracefully does send)', {timeout: TEST_MS + CLOSE_MS}, clocked(TEST_MS, async () => {
  const controlPosts = [], posts = [];
  const control = serve(controlPosts), server = serve(posts);   // split attribution: the control's own sends can never read as a leak
  for (const one of [control, server]) await new Promise(resolve => one.listen(0, '127.0.0.1', resolve));
  const controlUrl = `http://127.0.0.1:${control.address().port}/jobs/123`, url = `http://127.0.0.1:${server.address().port}/jobs/123`;
  try {
    // Positive control: a page that is left the graceful way (navigated away, so its pagehide runs with its renderer alive) does send itself. A plain tab close is not
    // the control: whether Chromium still sends a beacon from a closing tab varies, which is the very race this test is about.
    const plain = await chromium.launch({headless: true, args: ['--headless=new']});
    const page = await plain.newPage();
    for (let n = 0; n < 3; n++) { await page.goto(controlUrl); await page.goto('about:blank'); }
    for (let wait = 0; wait < 100 && !controlPosts.length; wait++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(controlPosts.includes('/jobs/123/apply'), 'the stand-in page does send itself when left gracefully');
    await plain.close();

    // The production path: a night's persistent browser under the net, its pages left open, the night ended by endNight's kill.
    for (let night = 0; night < NIGHTS; night++) {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-night-'));
      const context = await chromium.launchPersistentContext(profile, {headless: true, args: ['--headless=new']});
      await net(context);
      for (let n = 0; n < PAGES; n++) await (await context.newPage()).goto(url);
      await endNight(context, profile);
      assert.equal(fs.existsSync(profile), false, 'the night\'s profile is gone');
    }
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.deepEqual(posts, [], `no submission reached the employer from ${NIGHTS * PAGES} pages`);
  } finally {
    server.close(); control.close();
  }
}));
