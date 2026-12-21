/* global window, document */
// Guard: data — the check before a send (extension/background-submit.js) looks at the Submit button without leaving the held page scrolled to it; the live view the person reads shows the place they were at.
// Why (21 Dec 2026, A79/A80 met live on 0.9.81): the check scrolled the button to the middle of the screen on every run and never scrolled back, so the page jumped to Submit each time the window was
// covered or looked at again, and a ready form was shown at its end (an optional survey, empty). Real headless Chrome on a fictional page, with a second scroll box; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {submissionPage} from '../../../extension/background-submit.js';

const FORM = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title><style>.gap{height:2400px}.box{height:200px;overflow:auto}.inner{height:900px}</style></head><body>
<form><label for="first">First name *</label><input id="first" required value="Test"><div class="gap"></div>
<div class="box" id="box"><div class="inner"></div><button type="submit">Send application</button></div><div class="gap"></div></form></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('the check finds Submit and leaves every scroll place where the person had it', async () => {
  const page = await browser.newPage();
  try {
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    await page.evaluate(() => { window.scrollTo(0, 300); document.getElementById('box').scrollTop = 120; });
    const places = () => page.evaluate(() => [window.scrollX, window.scrollY, document.getElementById('box').scrollTop]);
    const before = await places();
    const seen = await page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`);
    assert.ok(seen.seal, `the one Submit button was found and shown on top: ${JSON.stringify(seen)}`);
    assert.deepEqual(await places(), before, 'the page and the box are where they were');
  } finally { await page.close(); }
});
