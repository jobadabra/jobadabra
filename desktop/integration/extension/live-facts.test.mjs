// The live view's count of what is left is the panel's: a list that shows its choice beside its own empty box is filled, and a box's grey hint is never its name (A244, 23 Dec 2026, seen live: "Ready to
// submit" beside "Finish the form", then "Start typing..." named as a field). The real page read (ready-fill/live.mjs pageFacts) and the extension's own page scripts in a headless Chromium; a made-up form.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {pageFacts} from '../../ready-fill/live.mjs';

const TEST_MS = 60000;   // a hang guard: the run takes a few seconds
const list = (id, title, chosen) => `<div class="field"><label>${title}</label><div class="box__control"><div class="box__value-container">${chosen ? `<div class="box__single-value">${chosen}</div>` : ''}
  <div class="box__input"><input id="${id}" role="combobox" aria-required="true" aria-expanded="false" aria-autocomplete="list" placeholder="Start typing..."></div></div></div></div>`;
const FORM = `<!doctype html><form>${list('heard', 'How did you hear about us?', 'Other')}${list('city', 'Which city suits you?', '')}
<fieldset><legend>Can you start in summer season?</legend><label><input type="radio" name="s" value="y" required> Yes</label><label><input type="radio" name="s" value="n" required> No</label></fieldset>
<div><input id="bare" required placeholder="Start typing..."></div></form>`;

test('the live view counts a list with a choice as filled, and names each field left by its question', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  at('the browser');
  const browser = await chromium.launch({headless: true});
  onHang(() => browser.close()); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(FORM);
  for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  const {left} = await pageFacts(await page.context().newCDPSession(page));
  assert.deepEqual(left.map(one => one.label), ['Which city suits you?', 'Can you start in summer season?', ''], 'a field with no name of its own has none: its hint is not one');
}));
