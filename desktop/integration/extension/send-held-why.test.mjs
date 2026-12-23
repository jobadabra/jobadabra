// Guard: data — the check before a send (extension/background-submit.js) says which of its reasons holds the button, as a fixed word, so a form that is full and still not offered can be explained from the log.
// Why (23 Dec 2026, owner's app): every required field filled, the judge sure, "safe": false and no name; the form was a dead end and the log could not say why. Real headless Chrome on a fictional page; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {submissionPage} from '../../../extension/background-submit.js';

const page_ = body => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title></head><body><form><label for="first">First name *</label><input id="first" required value="Test">${body}</form></body></html>`;
const BUTTON = '<button type="submit" id="send">Send application</button>';
const OVER = id => `<div id="${id}" style="position:fixed;inset:0;background:#fff"></div>`;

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
  ['covered_by_ours', page_(BUTTON + OVER('jobadabra-panel')), 'Send application'],
];
for (const [why, body, control] of CASES) {
  test(why ? `a send held back says ${why}` : 'a button that can be pressed says nothing', async () => {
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
