// Integration test (extension layer): a held permit question is answered in a real page once its Location is picked, and again when the place changes (A157, via coordinator 27, 22 Dec 2026).
// Real: a headless Chromium, the page scripts' own single-field fill and read-back, the re-ask logic (extension/permit-wait.js). Stood in: the answer call (the table's answer per place).
/* global window, document */
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import path from 'node:path';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {clearOne, markStale, permitWait} from '../../../extension/permit-wait.js';

const Q = 'Will you require employer sponsorship?';
const select = (id, label, options) => `<p><label for="${id}">${label}</label> <select id="${id}" name="${id}"><option value="">Select…</option>${options.map(o => `<option>${o}</option>`).join('')}</select></p>`;
const PAGE = `<!doctype html><html lang="en"><body><form>${select('location', 'Location', ['Zurich', 'London'])}${select('sponsor', Q, ['Yes', 'No'])}</form></body></html>`;
let browser, ran = 0;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); assert.equal(ran, 2, 'both tests ran their bodies'); });   // clocked() returns the test's function: wrapped once more, a body never runs and the test passes empty

test('Location open: held. Zurich: No. London: Yes. The person\'s own answer stays', clocked(60000, async () => {
  ran += 1;
  const page = await browser.newPage();
  await page.setContent(PAGE);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const kept = {};
  const wait = permitWait({
    read: (_tab, ids) => page.evaluate(list => Object.fromEntries(list.map(id => [id, window.__jobadabraReadBack.shownFor(id)])), ids),
    ask: async (_tab, body) => ({answers: [{field: 'sponsor', use: 'fill', computed: 'work_table', value: body.filled_fields[0].value === 'Zurich' ? 'No' : 'Yes'}]}),
    fill: (_tab, label, value) => page.evaluate(([l, v]) => window.__jobadabraFillOne(l, v), [label, value]),
    clear: (_tab, field) => page.evaluate(clearOne, field),
    replace: async () => false,
    hold: (_tab, field, on) => page.evaluate(([f, v]) => { const D = window.__jobadabraDeep; D.byId(f).toggleAttribute('data-jobadabra-stale', v); }, [field, on]),
    typing: async () => false,
    store: {get: async key => kept[key], set: async (key, value) => { kept[key] = value; }},
  });
  const sponsor = () => page.locator('#sponsor').inputValue({timeout: capOf(10000)});
  await wait.note({id: 1}, [{field: 'sponsor', use: 'kind', value: '', waits_on: 'location'}], [{field: 'sponsor', label: Q, type: 'select', options: ['Yes', 'No']}], {location: 'Location'});
  await wait.again({id: 1});
  assert.equal(await sponsor(), '');
  await page.selectOption('#location', 'Zurich');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'No');
  await page.selectOption('#location', 'London');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'Yes', 'our own answer follows the place');
  await page.selectOption('#sponsor', 'No');
  await page.selectOption('#location', 'Zurich');
  await page.selectOption('#location', 'London');
  await wait.again({id: 1});
  assert.equal(await sponsor(), 'No', 'the person\'s answer is never changed');
}));

// Nebius's sponsorship question is a menu of the page's own (a button with its list drawn elsewhere, named by aria-controls): it cannot be emptied, so the other choice is picked in it.
const MENU = `<!doctype html><html lang="en"><body><form>${select('location', 'Location', ['Zurich', 'London'])}<p id="q">${Q}</p>
<button type="button" id="sponsor" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="q"></button></form>
<script>
const button = document.getElementById('sponsor');
button.addEventListener('mousedown', () => {
  if (window.stuck || document.getElementById('popup')) return;
  const list = document.body.appendChild(document.createElement('div'));
  list.id = 'popup'; list.setAttribute('role', 'listbox');
  for (const text of ['Yes', 'No']) {
    const option = list.appendChild(document.createElement('div'));
    option.setAttribute('role', 'option'); option.textContent = text;
    option.addEventListener('click', () => { button.textContent = text; button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-controls'); list.remove(); });
  }
  button.setAttribute('aria-controls', 'popup'); button.setAttribute('aria-expanded', 'true');
});
</script></body></html>`;

test('a menu of the page\'s own: London replaces our No with Yes; when it cannot, the question is open and held, never sent as it was', clocked(60000, async () => {
  ran += 1;
  const page = await browser.newPage();
  await page.setContent(MENU);
  for (const file of PAGE_FILES) await page.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  await page.addScriptTag({path: path.join(EXTENSION_DIR, 'panel-form.js')});   // the panel's and the report's own reading of the form
  await page.addScriptTag({content: `window.__markStale = ${markStale.toString()}`});
  const kept = {};
  const pick = async (field, value) => {
    if (!await page.evaluate(([f, v]) => window.__jobadabraFillKit.armCombo(f, v), [field, value])) return false;
    await page.click(`#${field}`, {timeout: capOf(10000)});
    await page.waitForFunction(() => !window.__jobadabraPicking && !document.getElementById('popup'), null, {timeout: capOf(15000)}).catch(error => { if (!String(error).includes('Timeout')) throw error; });
    return await page.evaluate(f => window.__jobadabraReadBack.shownFor(f), field) === value;
  };
  const wait = permitWait({
    read: (_tab, ids) => page.evaluate(list => Object.fromEntries(list.map(id => [id, window.__jobadabraReadBack.shownFor(id)])), ids),
    ask: async (_tab, body) => ({answers: [{field: 'sponsor', use: 'fill', computed: 'work_table', value: body.filled_fields[0].value === 'Zurich' ? 'No' : 'Yes'}]}),
    fill: async (_tab, _label, value) => ({ok: await pick('sponsor', value)}),
    clear: (_tab, field) => page.evaluate(clearOne, field),
    replace: (_tab, field, value) => pick(field, value),
    hold: (_tab, field, on) => page.evaluate(([f, v]) => window.__markStale(f, v), [field, on]),
    typing: async () => false,
    store: {get: async key => kept[key], set: async (key, value) => { kept[key] = value; }},
  });
  const shown = () => page.locator('#sponsor').textContent({timeout: capOf(10000)});
  const open = () => page.evaluate(q => window.__jobadabraPanelForm.fields().find(f => f.label.includes(q))?.filled === false, 'sponsorship');
  await wait.note({id: 1}, [{field: 'sponsor', use: 'kind', value: '', waits_on: 'location'}], [{field: 'sponsor', label: Q, type: 'combobox', options: ['Yes', 'No']}], {location: 'Location'});
  await page.selectOption('#location', 'Zurich');
  await wait.again({id: 1});
  assert.equal(await shown(), 'No');
  await page.selectOption('#location', 'London');
  await wait.again({id: 1});
  assert.equal(await shown(), 'Yes');
  assert.equal(await open(), false);
  await page.evaluate(() => { window.stuck = true; });   // the menu no longer opens
  await page.selectOption('#location', 'Zurich');
  await wait.again({id: 1});
  assert.equal(await shown(), 'Yes', 'the menu would not take it');
  assert.equal(await open(), true, 'and it is open, not silently answered');
  assert.equal(await page.locator('#sponsor[data-jobadabra-stale]').count(), 1, 'what the Submit gate holds on');
}));
