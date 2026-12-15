// Guard: safety — a night's page must never send a submission on its way out: the net (desktop/ready-fill/no-submit.mjs) stays on until the page has gone.
// Job: assert state
// Why (15 Dec 2026, #4787: the LinkedIn messages read let a write out as its tab closed): Chrome lets a paused request go on when its tab closes or its client detaches, so a
// filled application page closed straight away could send a submission on pagehide (an "apply" beacon) with no verdict. The nights close pages and their context with
// no-submit.mjs leave / leaveAll: the page goes to about:blank under the net, every verdict settles, and only then it closes. Positive control: the same page closed straight
// away does reach the stand-in with its beacon, so this test can see the hole. Real: Chromium (Playwright), the net, leave. Stood in: an employer page on loopback.
import assert from 'node:assert/strict';
import http from 'node:http';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, clocked} from '../../e2e/lib/test-clock.mjs';
import {leave, leaveAll, net} from '../../ready-fill/no-submit.mjs';

const TEST_MS = 60000;
// A filled form that, like some application pages, sends itself on the way out.
const PAGE = `<!doctype html><html><body><form><input name="name" value="Alex Morgan"></form>
<script>addEventListener('pagehide', () => navigator.sendBeacon('/jobs/123/apply', 'name=Alex+Morgan'));</script></body></html>`;

test('a night\'s page leaves with the net on: its beacon to /apply on pagehide never reaches the employer (positive control: closed straight away, it does)', {timeout: TEST_MS + CLOSE_MS}, clocked(TEST_MS, async () => {
  const posts = [];
  const server = http.createServer((request, response) => {
    if (request.method === 'POST') posts.push(request.url);
    request.resume();
    response.writeHead(200, {'content-type': 'text/html'}); response.end(request.method === 'GET' ? PAGE : '');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/jobs/123`;
  const browser = await chromium.launch({headless: true, args: ['--headless=new']});
  try {
    // Positive control: without a net, closing the page sends the beacon.
    const open = await browser.newContext();
    const plain = await open.newPage();
    await plain.goto(url);
    await plain.close({runBeforeUnload: true});
    for (let wait = 0; wait < 40 && !posts.length; wait++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(posts, ['/jobs/123/apply'], 'the stand-in page does send itself on the way out');
    await open.close();
    posts.length = 0;

    const context = await browser.newContext();
    const guard = await net(context);
    for (let again = 0; again < 5; again++) {   // under repeats: one page closed by leave, then several left by leaveAll as the context ends
      const page = await context.newPage();
      await page.goto(url);
      await leave(page, guard);
      assert.equal(page.isClosed(), true);
    }
    for (let again = 0; again < 3; again++) await (await context.newPage()).goto(url);
    await leaveAll(context, guard);
    assert.equal(context.pages().length, 0);
    await context.close();
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.deepEqual(posts, [], 'no submission reached the employer');
    assert.equal(guard.blocked.length, 8, 'each page\'s way-out send was refused and counted');
  } finally {
    await browser.close();
    server.close();
  }
}));
