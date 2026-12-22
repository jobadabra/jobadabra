// Guard: privacy — the live view's press line (desktop/lib/press-log.js) says the control under the click and whether a list opened, never the page's words or what was typed.
// Why (A207, 22 Dec 2026): a list that would not open could not be told apart from a dropped click. Real headless Chrome through attachLive; no network, no AI.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {attachLive} from '../../ready-fill/live.mjs';
import {watchPress} from '../../lib/press-log.js';

const PAGE = `<!doctype html><html lang="en"><body style="margin:0"><button type="button" role="combobox" aria-expanded="false" id="c" style="width:300px;height:40px"
  onclick="this.setAttribute('aria-expanded','true'); document.getElementById('l').hidden=false">Do you need sponsorship, Alex Example?</button><div role="listbox" id="l" hidden><div role="option">Yes</div></div></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('a click through the live view leaves one line: the combobox, closed before, a list opened', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    let input, said;
    const line = new Promise(done => { said = done; });
    await attachLive({send: () => {}, onMessage: fn => { input = fn; }, onClose: () => {}}, await page.context().newCDPSession(page),
      {watchPress: (cdp, message) => watchPress(cdp, message, said)});
    input({t: 'mouse', type: 'mousePressed', x: 100, y: 20, button: 'left', buttons: 1, clickCount: 1});
    input({t: 'mouse', type: 'mouseReleased', x: 100, y: 20, button: 'left', buttons: 0, clickCount: 1});
    const got = await line;
    assert.deepEqual([got.sent, got.tag, got.role, got.expanded, got.expandedAfter, got.listOpened], [true, 'button', 'combobox', 'false', 'true', true]);
    assert.doesNotMatch(JSON.stringify(got), /sponsorship|Alex|Yes/);
  } finally { await page.close(); }
});
