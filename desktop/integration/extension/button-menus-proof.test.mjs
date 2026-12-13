/* global window, document */
// Guard: safety — a required menu drawn as a button (<button role=combobox>, no input, the star only in its label) that is still empty or shows its placeholder never passes the check before an
// automatic send (extension/background-submit.js), and the form judge's sketch (extension/account-fill.js) never calls it filled. Why (13 Dec 2026, seen live): a form with four such menus empty
// read as complete, because both readers looked only at input, select and textarea. Real Chrome, the fill's own menu step; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {functionSource} from '../../e2e/ladder-capture.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {submissionPage} from '../../../extension/background-submit.js';

// Hand-made after the structure of a design library's select: an empty menu holds nothing or a placeholder, an answered one its option and a clear button beside it; they differ by class names only.
const menu = (id, label, inside = '', attributes = '') => `<div class="field"><label for="${id}">${label}</label><div class="sel" tabindex="-1"><div role="group">
  <button type="button" id="${id}" role="combobox" aria-haspopup="listbox" aria-expanded="false" ${attributes}>${inside}</button><svg aria-hidden="true" width="8" height="8"></svg></div></div></div>`;
const form = fields => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title><style>[role=combobox]{min-width:160px;min-height:24px}</style></head><body><h1>Apply</h1>
<form onsubmit="return false"><label for="first">First name *</label><input id="first" required value="Test">${fields}<button type="submit">Send application</button></form><script>
document.addEventListener('click', event => {
  const option = event.target.closest('[role=option]'), trigger = event.target.closest('[role=combobox]');
  if (option) { const own = document.getElementById(option.parentElement.dataset.of); own.innerHTML = '<span class="text"></span>'; own.firstChild.textContent = option.textContent; own.setAttribute('aria-expanded', 'false'); option.parentElement.remove(); return; }
  if (!trigger) return;
  document.querySelector('[role=listbox]')?.remove(); trigger.setAttribute('aria-expanded', 'true');
  document.body.insertAdjacentHTML('beforeend', '<div role="listbox" data-of="' + trigger.id + '"><div role="option">Geneva</div><div role="option">Zurich</div></div>');
});</script></body></html>`;
const CITY = 'Location<span> * (required)</span>', PLACEHOLDER = '<span class="hint">Select your city</span>';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** Our fill's own pick, through its operator for such menus (page/controls.js). */
const pick = (field, value) => page => page.evaluate(answer => window.__jobadabraControls.fill([answer]), {field, question: 'Location', value});
/** The page with `fields`, then `act`. -> {complete, state: the menu's row in the judge's sketch} */
async function look(fields, act = async () => {}) {
  const page = await browser.newPage();
  onHang(() => page.close());
  try {
    page.setDefaultTimeout(capOf(30000));
    at('opening the form');
    await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: form(fields)}));
    await page.goto('https://jobs.example.com/apply');
    for (const file of PAGE_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
    at('the menu\'s choice');
    await act(page);
    at('the check and the sketch');
    const {requiredComplete} = await page.evaluate(`(${submissionPage})('inspect', {control: 'Send application'})`);
    const sketch = await page.evaluate(functionSource('account-fill.js', 'export function accountSketch'));
    const row = sketch.controls.find(item => /Location/.test(item.label));
    return {complete: requiredComplete, row: row && [row.required, row.state]};
  } finally { await page.close(); }
}
const LIMIT = 60000;
const timed = (name, body) => test(name, {timeout: LIMIT + 15000}, clocked(LIMIT, body));

timed('empty, or showing its placeholder: not complete, and never "filled" to the judge', async () => {
  assert.deepEqual(await look(menu('city', CITY)), {complete: false, row: [true, 'empty']});
  assert.deepEqual(await look(menu('city', CITY, PLACEHOLDER)), {complete: false, row: [true, '']}, 'words nobody can vouch for are not known, never "filled"');
});

timed('answered by our fill and still shown: complete, and "filled" to the judge', async () => {
  assert.deepEqual(await look(menu('city', CITY, PLACEHOLDER), pick('city', 'Geneva')), {complete: true, row: [true, 'filled']});
});

timed('changed after our pick, or only proposed by us: not complete', async () => {
  const other = async page => { await pick('city', 'Geneva')(page); await page.click('#city'); await page.click('[role=option]:text-is("Zurich")'); };
  assert.equal((await look(menu('city', CITY), other)).complete, false);
  assert.equal((await look(menu('city', CITY, PLACEHOLDER, 'data-jobadabra-suggested="1" data-jobadabra-guess="1"'))).complete, false);
});

timed('the fill sees a placeholder as still to answer, and never changes a choice the site made', async () => {
  const filled = page => page.evaluate(async () => (await window.__jobadabraDescribeForm(true)).find(row => row.field === 'city').filled);
  const text = page => page.evaluate(() => document.getElementById('city').textContent);
  await look(menu('city', CITY, PLACEHOLDER), async page => {
    assert.equal(await filled(page), false, 'a placeholder is no answer');
    await pick('city', 'Geneva')(page);
    assert.deepEqual([await text(page), await filled(page)], ['Geneva', true]);
  });
  const preset = await look(menu('city', CITY, '<span class="text">Zurich</span>'), async page => {
    const [result] = await pick('city', 'Geneva')(page);
    assert.deepEqual([result.ok, result.kept, await text(page), await filled(page)], [false, true, 'Zurich', true]);
  });
  assert.deepEqual(preset, {complete: false, row: [true, 'filled']}, 'a real choice to the judge, still not ours to the send check');
});

timed('a hidden value beside the menu is no answer', async () => {
  const token = menu('city', CITY, PLACEHOLDER).replace('<svg', '<input type="hidden" name="token" value="abc"><svg');
  let filled;
  const seen = await look(token, async page => { filled = await page.evaluate(async () => (await window.__jobadabraDescribeForm(true)).find(row => row.field === 'city').filled); });
  assert.deepEqual([seen, filled], [{complete: false, row: [true, '']}, false]);
});

timed('a required menu the reader does not list (one in a toolbar) is not let through by its words', async () => {
  assert.equal((await look(`<div role="toolbar">${menu('city', 'Location', PLACEHOLDER, 'aria-required="true"')}</div>`)).complete, false);
});

timed('a given text box beside a required menu does not answer it; our own pick does', async () => {
  const beside = menu('city', CITY, PLACEHOLDER).replace('<svg', '<input aria-label="Street" value="Main street 1"><svg');
  assert.equal((await look(beside)).complete, false);
  assert.equal((await look(beside, pick('city', 'Geneva'))).complete, true);
});

timed('required by aria-required, or by a starred title the page does not link to it: the same rule', async () => {
  assert.equal((await look(menu('city', 'Location', PLACEHOLDER, 'aria-required="true"'))).complete, false);
  const unlinked = menu('city', 'Location *', PLACEHOLDER).replace('<label for="city">', '<div class="form-label">').replace('</label>', '</div>');
  assert.equal((await look(unlinked)).complete, false);
});

timed('an optional menu left alone never holds a finished form, nor does a picker beside a text box that is given', async () => {
  assert.equal((await look(menu('city', 'Location', PLACEHOLDER))).complete, true);
  const phone = '<div class="field"><label for="tel">Phone *</label><div class="tel"><button type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-label="Country code">+41</button><input id="tel" value="+41 79 000 00 00"></div></div>';
  assert.equal((await look(phone)).complete, true);
});
