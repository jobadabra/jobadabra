// Integration test (extension layer): a consent menu offers the AI its own choices only, whatever other list is on screen, and "Yes, I consent." is picked (A163, via coordinator 27, 22 Dec 2026).
// Why (met live on 0.9.93): a two-choice menu was asked about with six "choices", other lists' lines among them, and the AI picked none.
// Real: the page scripts and a trusted click in a headless Chromium. Stood in: the AI's answer (the page's own need protocol). The shape: a button combobox whose list is drawn at the end of the page, named by aria-controls.
/* global window, document */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import path from 'node:path';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const PAGE = `<!doctype html><html lang="en"><body>
<div class="other-list" role="listbox"><div role="option" class="suggest-option">Yes</div><div role="option" class="suggest-option">Another list's line</div></div>
<p id="q">Do you consent to us retaining your data for future openings?</p>
<button type="button" id="keep" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="q">Choose</button>
<script>
const button = document.getElementById('keep');
button.addEventListener('mousedown', () => {
  if (document.getElementById('popup')) return;
  const list = document.body.appendChild(document.createElement('div'));
  list.id = 'popup'; list.setAttribute('role', 'listbox');
  for (const text of ['Yes, I consent.', 'No, I do not consent.']) {
    const option = list.appendChild(document.createElement('div'));
    option.setAttribute('role', 'option'); option.textContent = text;
    option.addEventListener('click', () => { button.textContent = text; button.setAttribute('aria-expanded', 'false'); list.remove(); });
  }
  button.setAttribute('aria-controls', 'popup'); button.setAttribute('aria-expanded', 'true');
});
</script></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('the AI is offered this menu\'s two choices and its consent is picked', clocked(60000, async () => {
  const page = await browser.newPage();
  await page.setContent(PAGE);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  assert.equal(await page.evaluate(() => window.__jobadabraFillKit.armCombo('keep', 'Accept this privacy notice or application terms', {consent: true})), true);
  await page.click('#keep', {timeout: capOf(10000)});
  const need = await page.waitForFunction(() => window.__jobadabraNeed, null, {timeout: capOf(15000)}).then(handle => handle.jsonValue());
  assert.deepEqual(need.choices, ['Yes, I consent.', 'No, I do not consent.']);
  await page.evaluate(() => { window.__jobadabraNeedDone = 'Yes, I consent.'; });
  await page.waitForFunction(() => document.getElementById('keep').textContent === 'Yes, I consent.', null, {timeout: capOf(15000)});
}));
