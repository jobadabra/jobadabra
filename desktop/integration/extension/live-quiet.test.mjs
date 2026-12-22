// A108: the read behind "the live view froze" (lib/live-quiet.js), on a real headless page. Guard: privacy — only a hash leaves the page.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {watchPictures} from '../../lib/live-quiet.js';

const TEST_MS = 60000;   // a hang guard: the run takes a few seconds
const FORM = '<form><label>Email <input id="email" value="a@example.test"></label><input type="password" id="secret" value=""></form>';

test('a still page reads the same; a typed field or a new line reads as changed; a password does not', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('the browser');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close()); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(FORM);
  const session = await page.context().newCDPSession(page);
  const seen = [];
  const cdp = {on: () => {}, send: async (method, params) => { const out = await session.send(method, params); seen.push(out?.result?.value); return out; }};
  const changedAfter = async (what, act) => {
    at(what);
    const watch = watchPictures(cdp, {delay: 0});   // its first read is the baseline
    await page.waitForTimeout(100);
    await act();
    const {pageChanged} = await watch.check(20000);
    watch.stop();
    return pageChanged;
  };
  assert.equal(await changedAfter('nothing happens', () => {}), false);
  assert.equal(await changedAfter('a password typed', () => page.fill('#secret', 'hunter2')), false);
  assert.equal(await changedAfter('a field typed', () => page.fill('#email', 'b@example.test')), true);
  assert.equal(await changedAfter('a new line', () => page.evaluate(() => globalThis.document.body.append('Thank you for applying'))), true);
  assert.ok(seen.every(value => /^-?\d+:\d+$/.test(value)), `only a hash leaves the page: ${seen}`);
}));
