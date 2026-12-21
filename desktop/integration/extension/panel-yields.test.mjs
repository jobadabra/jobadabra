// The open panel card never sits on what the person was sent to: "Show on form", a field they tab into, a human check while the page waits for them (A113, 21 Dec 2026).
// The real panel-form.js flash() and panel-yield.js in a headless Chromium, with a stand-in card placed as ours is (bottom right, 372 px).
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';

const PAGE = `<body style="margin:0;height:2400px">
  <input id="left" style="position:absolute;left:20px;top:1500px;width:200px">
  <input id="under" style="position:absolute;right:30px;top:1500px;width:200px">
  <iframe id="check" style="position:fixed;right:40px;bottom:40px;width:300px;height:80px;border:0"></iframe>
  <div id="jobadabra-review-host" style="position:fixed;right:18px;bottom:18px;z-index:2147483646"></div>
  <script>
    const root = document.getElementById('jobadabra-review-host').attachShadow({mode: 'open'});
    root.innerHTML = '<div class="card" style="width:372px;height:640px;background:#fff"><div class="verify" hidden>Your action needed</div><textarea class="draft"></textarea></div>';
  </script></body>`;
const source = name => fs.readFileSync(new URL(`../../../extension/${name}`, import.meta.url), 'utf8');

const TEST_MS = 30000, TEST_CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
test('the card folds for the field it would cover, and stays for one it does not', TEST_CAP, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 700}});
    await page.setContent(PAGE);
    for (const name of ['panel-form.js', 'panel-yield.js']) await page.addScriptTag({content: source(name)});
    await page.evaluate(() => {
      const card = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.card');
      window.__jobadabraPanelYields({card, fold: () => { card.hidden = true; }, wake: () => { window.woken = (window.woken || 0) + 1; card.hidden = false; }});
      window.cardOpen = () => !card.hidden;
      window.reopen = () => { card.hidden = false; };
    });
    const after = async (act, arg) => { await page.evaluate(() => window.reopen()); await page.evaluate(act, arg); return page.evaluate(() => window.cardOpen()); };
    const show = id => window.__jobadabraPanelForm.flash(document.getElementById(id));
    at('Show on form');
    assert.equal(await after(show, 'left'), true, 'a field beside the card: it stays');
    assert.equal(await after(show, 'under'), false, 'a field that would be under it: it folds');
    at('words being written in the card itself are never folded away');
    const draft = act => page.evaluate(action => {
      const box = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.draft');
      window.reopen(); document.activeElement.blur();
      if (action === 'cursor') { box.value = ''; box.focus(); }
      if (action === 'words') { box.value = 'half an answer'; box.blur(); }
      window.__jobadabraPanelYield(document.getElementById('under'));
      const kept = [window.cardOpen(), box.value]; box.value = ''; box.blur(); return kept;
    }, act);
    assert.deepEqual(await draft('cursor'), [true, '']);
    assert.deepEqual(await draft('words'), [true, 'half an answer'], 'nothing typed is lost');
    assert.equal(await after(show, 'left'), true, 'clear of the field, it never folds');
    assert.equal(await after(show, 'under'), false);
    at('a field the person tabs into, not one the app moves the cursor to');
    await page.evaluate(() => document.activeElement.blur());
    assert.equal(await after(() => document.getElementById('under').focus({preventScroll: true})), true, 'the fill moves the cursor itself');
    await page.evaluate(() => { window.reopen(); document.getElementById('left').focus({preventScroll: true}); });
    await page.keyboard.press('Tab');
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, window.cardOpen()]), ['under', false]);
    at('the page waits for the person with a check under the card');
    await page.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); });
    await page.evaluate(() => window.reopen());
    await page.evaluate(() => { document.documentElement.setAttribute('data-jobadabra-needs', 'captcha'); document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.verify').hidden = false; });
    await page.waitForFunction(() => !window.cardOpen());
    at('a folded card is woken when the page says it needs the person');
    await page.evaluate(() => { document.getElementById('check').remove(); const verify = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.verify'); verify.hidden = true; document.documentElement.removeAttribute('data-jobadabra-needs'); window.woken = 0; });
    await page.evaluate(() => { document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.card').hidden = true; document.documentElement.setAttribute('data-jobadabra-needs', 'captcha'); });
    await page.waitForFunction(() => window.woken === 1 && window.cardOpen());
    at('the person opens a card that folded for a check: it stays open, whatever the page draws again');
    await page.evaluate(() => { const root = document.getElementById('jobadabra-review-host').shadowRoot, frame = document.createElement('iframe'); frame.id = 'check'; frame.style.cssText = 'position:fixed;right:40px;bottom:40px;width:300px;height:80px'; document.body.append(frame); root.querySelector('.verify').hidden = true; root.querySelector('.verify').hidden = false; });
    await page.waitForFunction(() => !window.cardOpen());
    await page.evaluate(() => document.getElementById('jobadabra-review-host').dispatchEvent(new window.MouseEvent('mousedown', {bubbles: true})));   // the person presses the pill
    await page.evaluate(() => { window.reopen(); const verify = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.verify'); verify.hidden = true; verify.hidden = false; });
    assert.equal(await after(() => {}), true);
  } finally { await browser.close(); }
}));
