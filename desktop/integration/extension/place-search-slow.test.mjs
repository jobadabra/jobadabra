// Integration test (extension layer): a place box that asks its server for the places is picked when the answer is slow, and its "Loading..." and "No results" lines are never taken for choices.
// Why (2 Jan 2027, users' reports "dropdown clicked, but no option matched" on a Location): with places 5 s away the AI was asked to choose "Loading..." and the box was left empty.
// Real: the page scripts, combo-click.js, a trusted click and real typing in a headless Chromium. Fictional page: fixtures/place-search-slow.html.
/* global window */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {clickCombo} from '../../../extension/combo-click.js';
import {PAGE_FILES} from '../../../extension/page-files.js';

const FORM = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/place-search-slow.html'), 'utf8');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

// The fill and its real clicks, as flow.js does them; the AI's pick stands in (the Swiss one of what it is shown).
async function pick(answer, placesWait = 100, {places = null, ai = true} = {}) {
  const page = await browser.newPage(), asked = [];
  try {
  await page.setContent(FORM);
  await page.evaluate(([ms, list]) => { window.placesWait = ms; window.placesList = list; }, [placesWait, places]);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const fill = answers => page.evaluate(list => window.__jobadabraExtensionFill(list, {}, null, '', false), answers);
  await fill([]);   // the reader names the box, which has no id of its own
  await fill([{field: await page.locator('[role=combobox]').getAttribute('id'), value: answer}]);
  const inPage = (func, args = []) => page.evaluate(({f, a}) => new Function(`return (${f})`)()(...a), {f: func.toString(), a: args});
  const out = await clickCombo({page: inPage, click: (x, y) => page.mouse.click(x, y), spot: await inPage(n => window.__jobadabraNextCombo(n), [0]),
    type: async text => { await page.locator('[role=combobox]').fill(''); await page.locator('[role=combobox]').pressSequentially(text); },
    choose: async need => { asked.push(...need.choices); return ai ? need.choices.find(one => one.includes('Switzerland')) || '' : ''; }});
  const value = await page.locator('[role=combobox]').inputValue();
  return {picked: out.picked, value, asked};
  } finally { await page.close(); }
}

test('places that arrive after 5 s are still picked, and "Loading..." is never offered as a choice', clocked(90000, async () => {
  assert.deepEqual(await pick('Zurich', 5000), {picked: true, value: 'Zürich, Zurich, Switzerland', asked: ['Zürich, Zurich, Switzerland', 'Zurich, Kansas, United States']});   // "Zurich" fits two places
}));

test('a search that finds nothing offers no choice and leaves the box empty', clocked(90000, async () => {
  assert.deepEqual(await pick('Atlantis', 100), {picked: false, value: '', asked: []});
}));

// No AI (not signed in: 2 Jan 2027's report): a saved place written otherwise than the list writes it is picked only when one place fits; several, or another language, stay with the person.
const ZURICH = 'Zürich, Zurich, Switzerland';
for (const [saved, places, want] of [
  ['Zürich, Switzerland', null, ZURICH],
  ['Zurich (Switzerland)', null, ZURICH],
  ['Zurich Switzerland', null, ZURICH],
  ['Zurich', null, ''],
  ['Belgrade', null, ''],
  ['Zurich, Switzerland', ['Zürich Flughafen, Zurich, Switzerland', ZURICH.replace('Zürich,', 'Zürich Altstadt,')], ''],
  ['Genève, Suisse', ['Geneva, Switzerland', 'Geneva, Illinois, United States'], ''],
  // Every word held is not the same answer: a word more can turn it round. And one text with two values is two choices.
  ['I do require sponsorship', ['I do not require sponsorship', 'I do not know'], ''],
  ['New York City', ['New York City|ny', 'New York City|other'], ''],
]) test(`without the AI, "${saved}" ${want ? 'is picked' : 'stays with the person'}`, clocked(90000, async () => {
  assert.equal((await pick(saved, 100, {places, ai: false})).value, want);
}));
