// Integration test (extension layer): a menu that holds one text twice. A list that pins an entry twice is pressed as before; twins under different headings or with different values are the person's (23 Dec 2026, via coordinator 27).
// Real: the page scripts and a trusted click in a headless Chromium. Stood in: the app's answer (the page's own need protocol).
/* global window */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import path from 'node:path';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const option = (text, value = '') => `<div role="option"${value ? ` data-value="${value}"` : ''}>${text}</div>`;
const pageWith = list => `<!doctype html><html lang="en"><body>
<p id="q">Country</p>
<button type="button" id="country" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="q">Choose</button>
<template id="options">${list}</template>
<script>
const button = document.getElementById('country');
button.addEventListener('mousedown', () => {
  if (document.getElementById('popup')) return;
  const popup = document.body.appendChild(document.createElement('div'));
  popup.id = 'popup'; popup.setAttribute('role', 'listbox'); popup.append(document.getElementById('options').content.cloneNode(true));
  for (const item of popup.querySelectorAll('[role=option]')) item.addEventListener('click', () => { window.pressed = [...popup.querySelectorAll('[role=option]')].indexOf(item); button.textContent = item.textContent; button.setAttribute('aria-expanded', 'false'); popup.remove(); });
  button.setAttribute('aria-controls', 'popup'); button.setAttribute('aria-expanded', 'true');
});
</script></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** Arms the menu, clicks it, answers its question with `chosen`. -> which option was pressed (its place in the list), or null. */
async function pick(list, chosen) {
  const page = await browser.newPage();
  await page.setContent(pageWith(list));
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  await page.evaluate(() => window.__jobadabraFillKit.armCombo('country', 'Swiss'));
  await page.click('#country', {timeout: capOf(10000)});
  await page.waitForFunction(() => window.__jobadabraNeed, null, {timeout: capOf(20000)});
  await page.evaluate(text => { window.__jobadabraNeedDone = text; }, chosen);
  await page.waitForFunction(() => window.__jobadabraLastPick, null, {timeout: capOf(20000)});
  const pressed = await page.evaluate(() => window.pressed ?? null);
  await page.close();
  return pressed;
}

test('an entry pinned on top and listed again is pressed, as before', clocked(90000, async () => {
  assert.equal(await pick(option('Switzerland') + '<hr>' + option('Austria') + option('Switzerland'), 'Switzerland'), 0);
}));

test('twins under different group headings are left to the person', clocked(90000, async () => {
  const group = name => `<div role="group" aria-label="${name}">${option('Springfield')}</div>`;
  assert.equal(await pick(group('Illinois') + group('Missouri'), 'Springfield'), null);
  assert.equal(await pick(`<div>Illinois</div>${option('Springfield')}<div>Missouri</div>${option('Springfield')}`, 'Springfield'), null);
}));

test('twins that carry different values are left to the person', clocked(90000, async () => {
  assert.equal(await pick(option('Other', 'school') + option('Other', 'employer'), 'Other'), null);
}));
