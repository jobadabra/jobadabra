// Integration test (extension layer): press-traffic.js in a real headless browser, on the ways a page can send a form (A128). Only a local server of this test is reached.
/* global document, navigator, window */
import assert from 'node:assert/strict';
import http from 'node:http';
import {after, before, test} from 'node:test';
import {frameTraffic, trafficOf} from '../../../extension/press-traffic.js';
import {clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';

const SENDS = ['fetch', 'xmlhttprequest', 'beacon', 'iframe', 'other'];
let browser, page, server, home;
before(async () => {
  server = http.createServer((request, response) => {
    response.writeHead(request.url === '/refuse' ? 422 : 200, {'content-type': 'text/html'});
    response.end(request.url === '/' ? '<form method="post" action="/refuse"><input required><button>Send</button></form>' : 'answer');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  home = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({headless: true});
  page = await browser.newPage();
});
after(async () => { await browser?.close(); server?.close(); });

// lead 0: the page's own load just before the press would else count; `noted`: how long after the click the extension notes the press.
async function traffic(press, settled = async () => {}, {lead = 0, noted = 0} = {}) {
  await page.goto(home);
  const pressAt = await page.evaluate(() => Date.now()) + noted;   // clock: relative the browser compares its own requests with this moment
  await Promise.all([settled(), press()]);
  const frames = await Promise.all(page.frames().map(async frame => ({result: await frame.evaluate(([at, sends, early, code]) => new Function(`return (${code})`)()(at, sends, early), [pressAt, SENDS, lead, frameTraffic.toString()])})));
  return trafficOf(frames, {expected: page.frames().length});
}

test('a press the page holds back for a required field sends nothing', clocked(30_000, async () => {
  assert.deepEqual(await traffic(() => page.click('button')), {left: 'none', statuses: []});
}));
test('a form posted to a new page says how the site answered', clocked(30_000, async () => {
  assert.deepEqual(await traffic(() => page.evaluate(() => document.forms[0].submit()), () => page.waitForURL('**/refuse')), {left: 'some', statuses: [422]});
}));
test('a request made in the page says how the site answered', clocked(30_000, async () => {
  assert.deepEqual(await traffic(() => page.evaluate(() => window.fetch('/refuse', {method: 'POST', body: '1'}).then(reply => reply.text()).then(() => {}))), {left: 'some', statuses: [422]});
  assert.equal((await traffic(() => page.evaluate(() => { navigator.sendBeacon('/ok', '1'); return window.fetch('/ok').then(reply => reply.text()).then(() => {}); }))).left, 'some');
}));
test('a request the click sent before the press was noted is seen', clocked(30_000, async () => {
  const send = () => page.evaluate(() => window.fetch('/refuse', {method: 'POST', body: '1'}).then(reply => reply.text()).then(() => {}));
  assert.deepEqual((await traffic(send, undefined, {lead: 15_000, noted: 5_000})).statuses.at(-1), 422);
}));
