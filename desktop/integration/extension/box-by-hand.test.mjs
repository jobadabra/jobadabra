/* global window, document */
// Guard: safety — only the person's own click or key counts as their answer to a box, in a real Chromium (jsdom makes no trusted click): lib/kept-boxes.js lets a box they cleared go only then.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const CAP_MS = 60000;   // hang guard only: the test takes seconds
let browser, page;
before(async () => {
  browser = await chromium.launch(); page = await browser.newPage();
  await page.setContent(`<form>${['mouse', 'label', 'key', 'script', 'driver', 'changed'].map(id => `<p><input type="checkbox" id="${id}"><label for="${id}">Send me news by ${id}</label></p>`).join('')}</form><div id="host"></div>`);
  await page.evaluate(() => {
    document.getElementById('host').attachShadow({mode: 'open'}).innerHTML = '<label><input type="checkbox" id="inner"> Send me news from inside</label>';
    window.__jobadabraNoGuard = true;
  });
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
});
after(async () => { await browser?.close(); });

test('a click on the box, on its words or the space bar is the person\'s; a script\'s click and the driver\'s are not', {timeout: CAP_MS + 5000}, clocked(CAP_MS, async () => {
  page.setDefaultTimeout(capOf(CAP_MS));
  const box = name => page.getByRole('checkbox', {name}), byHand = name => box(name).evaluate(el => [el.checked, window.__jobadabraFillKit.setByHand(el)]);
  await box('news by mouse').click();
  await page.getByText('Send me news by label').click();
  await box('news by key').press('Space');
  await box('from inside').click();
  for (const name of ['news by mouse', 'news by label', 'news by key', 'from inside']) assert.deepEqual(await byHand(name), [true, true], name);
  await box('news by mouse').click();
  assert.deepEqual(await byHand('news by mouse'), [false, true], 'ticked and cleared again');
  await box('news by script').evaluate(el => el.click());
  await page.evaluate(() => document.documentElement.setAttribute('data-jobadabra-driving', '1'));
  await box('news by driver').click();
  await page.evaluate(() => document.documentElement.removeAttribute('data-jobadabra-driving'));
  await box('news by changed').click();
  await box('news by changed').evaluate(el => { el.labels[0].textContent = 'Send me news by changed partners'; });
  for (const name of ['news by script', 'news by driver', 'news by changed']) assert.deepEqual(await byHand(name), [true, false], name);
}));
