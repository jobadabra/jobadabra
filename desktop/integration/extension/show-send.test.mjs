/* global document, window */
// Guard: data — "Review and submit" on a full form brings the page's own sending button into view (desktop/ready-fill/live-show.mjs) and presses nothing.
// Why (23 Dec 2026, owner's app): the drawer offered only "Finish in live preview" with nothing to finish, and the button was far down the page. Real headless Chrome on a fictional page; no network, no AI.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {showSend} from '../../ready-fill/live-show.mjs';

const PAGE = `<!doctype html><html lang="de"><body><form id="search"><input name="q"><button>Suchen</button></form>
<form><input name="first" value="a"><input name="mail" value="b@example.com"><div style="height:3000px"></div><button type="button">Anhang</button>
<button onclick="document.body.dataset.pressed='1'; return false">Bewerbung absenden</button></form><div style="height:2000px"></div></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('the page scrolls to the sending button of the application form, in any language, and nothing is pressed', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    assert.equal(await showSend(await page.context().newCDPSession(page)), true);
    const seen = await page.evaluate(() => { const box = [...document.querySelectorAll('button')].at(-1).getBoundingClientRect(); return {inView: box.top >= 0 && box.bottom <= window.innerHeight, pressed: document.body.dataset.pressed || ''}; });
    assert.deepEqual(seen, {inView: true, pressed: ''});
  } finally { await page.close(); }
});
test('a page with no form to send stays where it is', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent('<form><input name="q"><button>Search</button></form><div style="height:3000px"></div>');
    assert.equal(await showSend(await page.context().newCDPSession(page)), false);
  } finally { await page.close(); }
});
