/* global window */
// Guard: privacy — what the page reader hands the app after a fill (extension/page/fill-read.js __jobadabraFieldValues): the value of each filled control, never a password, a one-time code or a card.
// Real Chrome on a made-up form; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const FORM = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title></head><body><form>
<label for="name">Full name</label><input id="name" value="Alex Martin"><label for="empty">Website</label><input id="empty">
<label for="country">Country</label><select id="country"><option value="">Choose</option><option value="ch" selected>Switzerland</option></select>
<fieldset><legend>Right to work?</legend><label><input type="radio" name="work" checked> Yes</label><label><input type="radio" name="work"> No</label></fieldset>
<label><input type="checkbox" id="news" checked> Send me news</label>
<label for="pw">Password</label><input id="pw" type="password" value="hunter2"><label for="code">Code</label><input id="code" autocomplete="one-time-code" value="481516">
<label for="card">Card</label><input id="card" autocomplete="cc-number" value="4111"></form></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('each filled control gives its value; secrets and empty boxes give none', clocked(90000, async () => {
  const page = await browser.newPage();
  onHang(() => page.close());
  page.setDefaultTimeout(capOf(30000));
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM}));
  await page.goto('https://jobs.example.com/apply');
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  const values = await page.evaluate(() => window.__jobadabraFieldValues());
  assert.deepEqual(values.map(each => each.value), ['Alex Martin', 'Switzerland', 'Yes', 'Yes']);
  assert.ok(values[2].label.includes('Right to work'), values[2].label);
  await page.close();
}));
