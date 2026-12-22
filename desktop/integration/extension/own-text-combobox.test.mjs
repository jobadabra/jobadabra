// Integration test (extension layer): a search box that shows its chosen option as its own text reads as filled, whether the fill picked it, the person picked it, or the
// person pressed "Use" after the fill's own tries were used up; typed text that was not chosen stays empty (A203 / A204, 22 Dec 2026).
// Why (met live on 0.9.97): a correctly picked Location was told as not kept, and "Use" was refused.
// Real: the page scripts, a trusted click and key press in a headless Chromium. Fictional page: e2e/recorded/search-box-own-text-1.
/* global window, document */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const FORM = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../e2e/recorded/search-box-own-text-1/form.html'), 'utf8');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const open = async () => {
  const page = await browser.newPage();
  await page.setContent(FORM);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  return page;
};
const state = page => page.evaluate(() => window.__jobadabraReadBack.stateOf(document.getElementById('city')));
const committed = page => page.waitForFunction(() => window.__jobadabraReadBack.stateOf(document.getElementById('city')) === 'committed', null, {timeout: capOf(10000)});

test('a city the person clicks reads as filled; text they only typed does not', clocked(60000, async () => {
  const page = await open();
  await page.locator('#city').pressSequentially('Zur');
  assert.equal(await state(page), 'empty');
  await page.getByRole('option', {name: 'Zurich, Zurich, Switzerland'}).click({timeout: capOf(10000)});
  await committed(page);
  await page.close();
}));

test('a city the person chooses with Enter reads as filled', clocked(60000, async () => {
  const page = await open();
  await page.locator('#city').pressSequentially('Belg');
  await page.keyboard.press('Enter');
  await committed(page);
  await page.close();
}));

test('Enter on a bare search text that picks nothing does not read as filled', clocked(60000, async () => {
  const page = await open();
  await page.locator('#city').pressSequentially('Zur');
  await page.evaluate(() => document.addEventListener('keydown', event => {   // a site that takes no bare search: Enter closes its list and leaves the text
    if (event.key !== 'Enter') return;
    event.stopPropagation();
    document.querySelector('[role=listbox]').remove();
    document.getElementById('city').setAttribute('aria-expanded', 'false');
  }, true));
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<ul role="listbox"><li role="option">Zur</li></ul>'));   // another open list on the page: not this box's
  await page.clock.install();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#city').inputValue(), 'Zur');
  await page.clock.runFor(1000);   // past the 300 ms after which a pick is marked
  assert.equal(await page.locator('#city').getAttribute('data-jobadabra-picked'), null);
  assert.equal(await state(page), 'empty');
  await page.close();
}));

test('"Use" picks the city again after the fill\'s own tries were used up', clocked(60000, async () => {
  const page = await open();
  await page.evaluate(() => {
    const box = document.getElementById('city');
    box.setAttribute('data-jobadabra-tried', JSON.stringify(Array(3).fill({k: 'pick@empty::1', ok: false})));
    box.setAttribute('data-jobadabra-gaveup', 'tries');
  });
  const used = await page.evaluate(() => window.__jobadabraFillOne('Location', 'Zurich, Zurich, Switzerland'));
  assert.equal(used.armed, true);
  const spot = await page.evaluate(() => window.__jobadabraNextCombo([]));
  assert.ok(spot, 'the menu is offered for the click');
  await page.mouse.click(spot.x, spot.y);
  await committed(page);
  assert.equal(await page.evaluate(() => document.getElementById('application').dataset.city), 'Zurich, Zurich, Switzerland');
  await page.close();
}));
