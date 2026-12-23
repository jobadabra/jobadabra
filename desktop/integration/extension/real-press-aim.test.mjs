/* global window, document */
// Integration test (extension layer): a real press hits what it was meant for, and a value another field shows is no choice of this menu (23 Dec 2026, live: a city menu was given the phone's "Switzerland +41";
// the country list it opened lay over its own button, the next press took "St. Helena +290" there, and the number was cut).
// Real: the page scripts in a headless Chromium on the recorded form neighbour-menu-value-1, and the worker's own menu presser (extension/combo-click.js) with a trusted mouse. Stand-in: the AI's pick.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {clickCombo} from '../../../extension/combo-click.js';
import {PAGE_FILES} from '../../../extension/page-files.js';

const FORM = fs.readFileSync(new URL('../../e2e/recorded/neighbour-menu-value-1/form.html', import.meta.url), 'utf8');
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function form() {
  const page = await browser.newPage();
  await page.setContent(FORM);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  return page;
}
const inPage = page => (func, args = []) => page.evaluate(([source, list]) => (0, eval)(`(${source})`)(...list), [String(func), args]);
// flow.js click: the press is made only where the measured control still is.
const press = page => async (x, y) => { if (await page.evaluate(([px, py]) => window.__jobadabraAim?.hits(px, py) !== false, [x, y])) await page.mouse.click(x, y); };
const shown = page => page.evaluate(() => ({city: document.getElementById('city').dataset.value || '', country: document.getElementById('phone-country').textContent, phone: document.getElementById('phone').value}));
const openCountries = page => page.evaluate(() => document.getElementById('phone-country').click());

test('the city gets its own choice, and the phone beside it keeps its country and its whole number', clocked(90000, async () => {
  const page = await form(), offered = [];
  await page.fill('#phone', '+41 44 000 00 00');
  await page.evaluate(() => { window.__jobadabraFillKit.armCombo('city', 'Zurich, Switzerland'); window.__jobadabraFillKit.armCombo('phone-country', 'Switzerland +41'); });
  const type = async text => { await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.insertText(text); };
  const choose = async ({choices}) => { offered.push(...choices); return choices.find(choice => /Switzerland/.test(choice)) || ''; };
  const skip = [];
  for (let spot = await page.evaluate(ids => window.__jobadabraNextCombo(ids), skip); spot; spot = await page.evaluate(ids => window.__jobadabraNextCombo(ids), skip)) {
    const {picked} = await clickCombo({page: inPage(page), click: press(page), spot, skip, type, choose});
    if (!picked) skip.push(spot.id);
  }
  assert.ok(!offered.some(choice => /\+41/.test(choice)), `the city was offered the phone's country: ${offered.join(' | ')}`);
  assert.deepEqual(await shown(page), {city: 'Zürich, Zurich, Switzerland', country: 'Switzerland +41', phone: '+41 44 000 00 00'});
}));

test('a press meant for a button is not made while a list lies over it, and is made once the list is gone', clocked(60000, async () => {
  const page = await form();
  const aim = () => page.evaluate(() => { const button = document.getElementById('phone-country'), at = window.__jobadabraAim.at(button); return {...at, hits: window.__jobadabraAim.hits(at.x, at.y), over: document.elementFromPoint(at.x, at.y).textContent}; });
  await openCountries(page);
  const covered = await aim();
  assert.match(covered.over, /\+\d/, 'the list lies over its button in this form');
  assert.equal(covered.hits, false);
  await openCountries(page);
  assert.equal((await aim()).hits, true);
}));

test('the page scrolls at once, so the point is right the moment it is measured; a row drawn again with other words is not pressed', clocked(60000, async () => {
  const page = await form();
  const out = await page.evaluate(() => {
    document.body.style.paddingTop = '3000px';   // the form is far down a page that scrolls smoothly
    const button = document.getElementById('city'), at = window.__jobadabraAim.at(button), box = button.getBoundingClientRect();
    return {y: at.y, middle: Math.round(box.top + box.height / 2), inView: at.y > 0 && at.y < window.innerHeight, hits: window.__jobadabraAim.hits(at.x, at.y)};
  });
  assert.deepEqual(out, {y: out.middle, middle: out.middle, inView: true, hits: true});
  await openCountries(page);
  const row = await page.evaluate(() => {
    const option = [...document.querySelectorAll('[role=option]')].find(item => item.textContent === 'Switzerland +41'), at = window.__jobadabraAim.at(option, {block: 'nearest'});
    const before = window.__jobadabraAim.hits(at.x, at.y);
    option.firstChild.textContent = 'St. Helena +290';
    return {before, after: window.__jobadabraAim.hits(at.x, at.y)};
  });
  assert.deepEqual(row, {before: true, after: false});
}));

test('a box around its own list keeps its choices; a control that is not drawn is never pressed; old points are forgotten', clocked(60000, async () => {
  const page = await form();
  const out = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="box" role="combobox"><input><div class="option">Bern</div></div><button id="gone" style="display:none">x</button>');
    const {shownValue} = window.__jobadabraControls, aim = window.__jobadabraAim, own = document.querySelector('#box .option');
    const open = shownValue(own);
    document.getElementById('box').setAttribute('aria-expanded', 'false');
    const closed = shownValue(own), undrawn = [aim.at(document.getElementById('gone')), aim.hits(-1, -1)];
    const city = document.getElementById('city'), first = aim.at(city);
    document.getElementById('city').style.visibility = 'hidden';
    const covered = document.createElement('button');
    covered.style.cssText = `position:fixed;left:${first.x - 5}px;top:${first.y - 5}px;width:10px;height:10px;padding:0`;
    document.body.append(covered);
    const before = aim.hits(first.x, first.y);
    for (let left = 1; left <= 20; left += 1) aim.at(document.getElementById('phone'), {left});
    return {open, closed, undrawn, before, after: aim.hits(first.x, first.y)};
  });
  assert.deepEqual(out, {open: false, closed: true, undrawn: [null, false], before: false, after: true});
}));
