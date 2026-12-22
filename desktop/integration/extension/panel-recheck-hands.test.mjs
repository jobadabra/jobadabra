// The panel's re-check after the person's own edit waits until they have let go of the page (A176, live on 0.9.93: it came over the page while they typed a city).
// The real panel-recheck.js in a headless Chromium with real (trusted) keys and clicks; what it would run is counted.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';

const PAGE = `<body style="height:2400px">
  <input id="city" autocomplete="off">
  <div id="consent" role="combobox" tabindex="0" aria-expanded="false">Choose</div>
  <ul role="listbox" hidden><li role="option">Yes, I consent</li></ul>
  <p id="text">A posting</p>
  <script>
    const box = document.getElementById('consent'), list = document.querySelector('[role=listbox]');
    box.onclick = () => { box.setAttribute('aria-expanded', 'true'); list.hidden = false; };
    list.firstElementChild.onclick = () => { box.textContent = 'Yes, I consent'; box.setAttribute('aria-expanded', 'false'); list.hidden = true; };
  </script></body>`;
const source = fs.readFileSync(new URL('../../../extension/panel-recheck.js', import.meta.url), 'utf8');
const WAIT = 300;

const TEST_MS = 30000, TEST_CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
test('nothing is judged while a box has the cursor or a menu is open; a pick from a page menu is judged once they are done', TEST_CAP, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const page = await browser.newPage();
    await page.clock.install();
    await page.setContent(PAGE);
    await page.addScriptTag({content: source});
    await page.evaluate(wait => {
      window.runs = 0;
      const listen = window.__jobadabraRecheckAfterEdit({run: () => { window.runs++; }, waiting: () => true, busy: () => false, wait});
      for (const kind of listen.events) document.addEventListener(kind, listen, {capture: true, passive: true});
    }, WAIT);
    const later = async () => { await page.clock.runFor(WAIT * 4); return page.evaluate(() => window.runs); };
    at('typing a city, the cursor stays in the box');
    await page.locator('#city').pressSequentially('Zur');
    assert.equal(await later(), 0);
    at('they click away');
    await page.locator('#text').click();
    assert.equal(await later(), 1);
    at('a menu left open holds it');
    await page.locator('#consent').click();
    assert.equal(await later(), 1, 'opening a menu sets nothing');
    at('the option is picked');
    await page.locator('[role=option]').click();
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await later(), 2);
  } finally { await browser.close(); }
}));
