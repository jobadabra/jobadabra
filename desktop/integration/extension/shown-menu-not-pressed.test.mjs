// Integration test (extension layer): a button menu that already shows the asked answer is not armed, so nothing presses it again (A260, met live 23 Dec 2026).
// Why: a phone widget's country button already showed the right country (set by the typed +41). The fill pressed it anyway, the press landed on a neighbour, and that country's shorter format cut the number.
// Real: the page scripts in a headless Chromium. The shape: a button combobox beside a phone box.
/* global window, document */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import path from 'node:path';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const PAGE = `<!doctype html><html lang="en"><body>
<label for="phone">Phone</label>
<div role="group"><button type="button" id="country" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-label="Country code">Switzerland +41</button>
<input type="tel" id="phone" value="+41 44 000 00 00"></div>
</body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('a menu already showing the answer is left alone, another answer is still armed', clocked(60000, async () => {
  const page = await browser.newPage();
  await page.setContent(PAGE);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const arm = answer => page.evaluate(value => {
    const armed = window.__jobadabraFillKit.armCombo('country', value), button = document.getElementById('country');
    return {armed, waiting: 'jobadabraArmed' in button.dataset, picked: button.dataset.jobadabraPicked || ''};
  }, answer);
  assert.deepEqual(await arm('Switzerland +41'), {armed: 'shown', waiting: false, picked: 'switzerland41'});
  assert.deepEqual(await arm('Austria +43'), {armed: true, waiting: true, picked: 'switzerland41'});
}));
