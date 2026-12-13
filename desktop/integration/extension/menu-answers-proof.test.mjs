/* global window, document */
// Guard: safety — the check before an automatic send (extension/background-submit.js requiredComplete) on a menu that shows its answer beside an empty search box. It may call the menu answered only
// for the choice our own fill made and the page still shows. Why (13 Dec 2026, the practice app): every finished form with such a required menu went back to the person ("incomplete_or_uncertain").
// Real Chrome, the real react-select 5.8.0, the fill's own menu step and a real mouse; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {inlineVendor} from '../../e2e/lib/page-replay.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {submissionPage} from '../../../extension/background-submit.js';

const CV = {data: Buffer.from('%PDF cv').toString('base64'), name: 'cv.pdf', type: 'application/pdf'};
const recorded = name => inlineVendor(fs.readFileSync(new URL(`../../e2e/recorded/${name}/form.html`, import.meta.url), 'utf8'));
const FORM = recorded('react-select-real-library-1'), CODE_PICKER = recorded('country-picker-shows-code-1');
const CLEARABLE = FORM.replace('required: true}', 'required: true, isClearable: true}');
const TWO_CHOICES = FORM.replace('required: true}', 'required: true, isMulti: true}'), PRESET = FORM.replace('required: true}', 'required: true, defaultValue: options[1]}');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** Our fill's own pick: the menu is armed with its answer, opened by a real click, and the option is chosen by page/fill-menus.js. */
async function fillMenu(page, answer, field = 'country') {
  const spot = await page.evaluate(([id, value]) => { window.__jobadabraFillKit.armCombo(id, value); return window.__jobadabraNextCombo(); }, [field, answer]);
  await page.mouse.click(spot.x, spot.y);
  const option = await page.waitForFunction(() => window.__jobadabraPickSpot || window.__jobadabraArmedCount() === 0);   // a menu that ignores a scripted click asks for a real one, as flow.js gives it
  const place = await option.jsonValue();
  if (place?.x) await page.mouse.click(place.x, place.y);
  await page.waitForFunction(() => window.__jobadabraArmedCount() === 0 && !window.__jobadabraPicking);
}
/** The second choice of a menu that takes several: the fill arms the same menu again by itself. */
async function fillRest(page) {
  const spot = await page.evaluate(() => window.__jobadabraNextCombo());
  await page.mouse.click(spot.x, spot.y);
  await page.waitForFunction(() => document.querySelectorAll('[class*=multi-value__label]').length === 2 && window.__jobadabraArmedCount() === 0 && !window.__jobadabraPicking);
}
/** A choice made by hand, as a person does it: no mark of ours. */
async function chooseByHand(page, answer) {
  await page.click('.select__control');
  await page.click(`.select__option:text-is("${answer}")`);
}
const inspect = page => page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`);

/** The form with everything but the menu given, then `act`. -> requiredComplete */
async function complete(act, html = FORM) {
  const page = await browser.newPage();
  onHang(() => page.close());
  try {
    page.setDefaultTimeout(capOf(30000));   // every click and wait below ends with the test's own clock
    at('opening the form');
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    await page.fill('#first', 'Test');
    await page.fill('#mail', 'test.candidate@example.com');
    if (await page.locator('#resume').count()) await page.evaluate(file => window.__jobadabraUpload.fill({resume: file}), CV);
    at('the menu\'s choice');
    await act(page);
    at('the check before Submit');
    return (await inspect(page)).requiredComplete;
  } finally { await page.close(); }
}
const LIMIT = 90000;   // up to four pages a test, 1-2 s each; 7 s was seen on a Mac at load 60
const timed = (name, body) => test(name, {timeout: LIMIT + 15000}, clocked(LIMIT, body));

timed('a required menu our fill answered, and that still shows the answer, is complete', async () => {
  assert.equal(await complete(page => fillMenu(page, 'Switzerland')), true);
});

timed('a required menu nobody answered, or that only shows its placeholder, is not complete', async () => {
  assert.equal(await complete(async () => {}), false);
});

timed('a menu whose shown choice is not the one our fill made is not complete', async () => {
  assert.equal(await complete(async page => { await fillMenu(page, 'Switzerland'); await chooseByHand(page, 'Germany'); }), false, 'changed afterwards');
  assert.equal(await complete(page => chooseByHand(page, 'Switzerland')), false, 'never ours');
});

timed('a choice the site made by itself is never taken for our answer', async () => {
  assert.equal(await complete(async () => {}, PRESET), false);
});

timed('a menu that is open again, or that lost its answer, is not complete', async () => {
  assert.equal(await complete(async page => { await fillMenu(page, 'Switzerland'); await page.click('.select__control'); }), false, 'open');
  assert.equal(await complete(async page => { await fillMenu(page, 'Switzerland'); await page.focus('#country'); await page.keyboard.press('Backspace'); }, CLEARABLE), false, 'cleared');
});

timed('a menu that takes several choices: our one choice is complete, a second one goes to the person', async () => {
  assert.equal(await complete(page => fillMenu(page, 'Switzerland'), TWO_CHOICES), true);
  assert.equal(await complete(async page => { await fillMenu(page, 'Switzerland'); await chooseByHand(page, 'Germany'); }, TWO_CHOICES), false, 'one of ours, one added');
  assert.equal(await complete(page => fillMenu(page, 'Switzerland && Germany').then(() => fillRest(page)), TWO_CHOICES), false, 'two of ours');
});

timed('a country menu that shows only the calling code of our choice is complete; another code is not', async () => {
  const show = code => page => fillMenu(page, 'Switzerland', 'cc').then(() => page.evaluate(text => { if (text) document.querySelector('.select__single-value').textContent = text; }, code));
  assert.equal(await complete(show(''), CODE_PICKER), true);
  assert.equal(await complete(show('+49'), CODE_PICKER), false);
  assert.equal(await complete(show('+1'), CODE_PICKER), false, '"+1" is the end of "+41", not the same code');
  assert.equal(await complete(async () => {}, CODE_PICKER), false, 'nothing chosen');
});

timed('a choice changed between the check and the press is never pressed, an unchanged one is readied', async () => {
  for (const changed of [false, true]) {
    await complete(async page => {
      await fillMenu(page, 'Switzerland');
      const {seal} = await inspect(page);
      if (changed) await chooseByHand(page, 'Germany');
      const now = await inspect(page);
      assert.equal(now.seal === seal, !changed, 'the seal holds the shown choice');
      const press = await page.evaluate(`(${submissionPage})('press', {control: 'Send application', seal: ${JSON.stringify(seal)}})`);
      assert.equal(press.ready, !changed);
    });
  }
});
