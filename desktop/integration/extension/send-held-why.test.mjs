/* global document */
// Guard: data — the check before a send (extension/background-submit.js) says which of its reasons holds the button, as a fixed word, so a form that is full and still not offered can be explained from the log.
// Why (23 Dec 2026, owner's app): every required field filled, the judge sure, "safe": false and no name; the form was a dead end and the log could not say why. Real headless Chrome on a fictional page; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {submissionPage} from '../../../extension/background-submit.js';
import {pressText} from '../../ready-fill/live.mjs';

const page_ = body => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title></head><body><form><label for="first">First name *</label><input id="first" required value="Test">${body}</form></body></html>`;
const BUTTON = '<button type="submit" id="send">Send application</button>';
const OVER = id => `<div id="${id}" style="position:fixed;inset:0;background:#fff"></div>`;
// Our own card as the panel draws it: a click-through host whose card takes clicks (extension/review.js).
const CARD = '<div id="jobadabra-review-host" style="position:fixed;inset:0;pointer-events:none"><div style="position:absolute;inset:0;background:#fff;pointer-events:auto"></div></div>';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const CASES = [
  ['', page_(BUTTON), 'Send application'],
  ['not_named', page_(BUTTON), ''],
  ['not_found', page_(BUTTON), 'Submit'],
  ['two_or_more', page_(BUTTON + BUTTON.replace('send', 'again')), 'Send application'],
  ['disabled', page_(BUTTON.replace('<button', '<button aria-disabled="true"')), 'Send application'],
  ['covered', page_(BUTTON + OVER('banner')), 'Send application'],
  ['', page_(BUTTON + CARD), 'Send application', 'our own card over the button does not hold the send'],
];
for (const [why, body, control, name] of CASES) {
  test(name || (why ? `a send held back says ${why}` : 'a button that can be pressed says nothing'), async () => {
    const page = await browser.newPage();
    try {
      await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body}));
      await page.goto('https://jobs.example.com/apply');   // a secure address: the check seals the form with crypto.subtle
      const seen = await page.evaluate(`(${submissionPage})('inspect', ${JSON.stringify({control})})`);
      assert.equal(seen.send, why);
      assert.equal(seen.safe, why === '');
    } finally { await page.close(); }
  });
}

const PRESS = cover => page_(`<button type="button" onclick="document.body.dataset.pressed='1'">Send application</button>${cover}`);
for (const [name, cover, ok] of [['the person\'s Send reaches the button under our own card', CARD, true], ['the person\'s Send does not press through the page\'s own layer', OVER('banner'), false]]) {
  test(name, async () => {
    const page = await browser.newPage();
    try {
      await page.setContent(PRESS(cover));
      const cdp = await page.context().newCDPSession(page);
      assert.equal((await pressText(cdp, 'Send application')).ok, ok);
      assert.equal(await page.evaluate(() => document.body.dataset.pressed === '1'), ok);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('[id^=jobadabra]')].some(el => el.inert)), false, 'our card takes clicks again');
    } finally { await page.close(); }
  });
}
