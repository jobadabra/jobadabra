// Our panel is out of the live view's picture only while the drawer shows the form (27, 23 Dec 2026): back when the view is over, and by itself when the app falls silent (a crash, a failed view, a quit).
// Real: lib/panel-away.js over a real CDP session and panel-yield.js in a headless Chromium. Stood in: the panel itself.
/* global window, document, MutationObserver */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {keepPanelAway} from '../../lib/panel-away.js';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';

const source = fs.readFileSync(new URL('../../../extension/panel-yield.js', import.meta.url), 'utf8');
const TEST_MS = 30000, TEST_CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
test('the panel is away while the drawer shows the page, and comes back when the view ends or goes silent', TEST_CAP, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const page = await browser.newPage(), cdp = await page.context().newCDPSession(page);
    const mount = async () => {
      await page.setContent('<form><input id="name"></form>');
      await page.addScriptTag({content: source});
      await page.evaluate(() => { window.changes = 0; new MutationObserver(list => { window.changes += list.length; }).observe(document.documentElement, {subtree: true, childList: true, attributes: true}); window.away = window.__jobadabraPanelAway(() => {}); });
    };
    const is = wanted => page.waitForFunction(value => window.away() === value, wanted);
    await mount();
    assert.equal(await page.evaluate(() => window.away()), false, 'nobody shows the page: the panel stays');
    at('the drawer shows it');
    let over = keepPanelAway(cdp);
    await is(true);
    at('a new page in the same view');
    await mount();
    await is(true);
    assert.equal(await page.evaluate(() => window.changes), 0, 'the beat changes nothing on the page: its watchers stay quiet');
    over();
    await is(false);
    at('the app goes silent without a word');
    over = keepPanelAway(cdp, {setTimer: () => null, clearTimer: () => {}});
    await is(true);
    await is(false);
  } finally { await browser.close(); }
}));
