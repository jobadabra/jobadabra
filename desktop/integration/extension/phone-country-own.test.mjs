/* global window */
// Integration test (extension layer): a phone's country that the page picks by itself from the typed number is reported filled, not "answer given, but the field did not take it"
// (31 Dec 2026, live: a public form showed the right country while the fill's report listed it as left for the person).
// Real: the page scripts in a headless Chromium, and the whole page fill. Stand-in: the form (a country menu the page fills from the number) and the AI's answers.
import assert from 'node:assert/strict';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

// The markup of the live form (31 Dec 2026), class names kept only where a reader goes by them: one "Phone" label over a country button and the number.
const FORM = `<!doctype html><form>
  <div class="formField"><label class="fieldLabel" for="phone">Phone<span aria-hidden="true"> *</span></label>
    <div class="phoneRow"><div class="g-select" tabindex="-1"><div class="g-select-control" role="group">
      <button class="g-select-control__button" type="button" tabindex="0" id="phone-country" role="combobox" aria-haspopup="listbox" aria-expanded="false"><span class="g-select-control__option-text"></span></button>
    </div></div><span class="g-text-input"><input id="phone" type="tel"></span></div></div>
  <div class="formField"><label for="email">Email</label><input id="email" type="email"></div>
  <script>document.getElementById('phone').addEventListener('input', event => {
    if (event.target.value.startsWith('+41')) document.querySelector('#phone-country span').textContent = 'Switzerland +41';
  });</script></form>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('a country the page picked from the number is the fill\'s own choice in the report', async () => {
  const page = await browser.newPage();
  await page.setContent(FORM);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const result = await page.evaluate(() => window.__jobadabraExtensionFill(
    [{field: 'phone-country', value: 'Switzerland +41', source: 'kit'}], {phone: '+41795550123', email: 'ada@example.test'}));
  assert.equal(result.error, undefined);
  const rows = result.trace.filter(row => /country|\+41/i.test(row.label));
  assert.equal(await page.locator('#phone').inputValue(), '+41795550123', 'the number went in');
  assert.ok(rows.length, `the country menu is in the report: ${JSON.stringify(result.trace.map(row => row.label))}`);
  for (const row of rows) assert.equal(row.outcome, 'filled', `${row.label}: ${row.reason}`);
});
