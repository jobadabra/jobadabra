// Integration test (extension layer): a choice picked in a menu the page draws counts as given in the app's own read of the open form (ready-fill/live.mjs pageFacts), the read behind the picture's marks, its bar,
// the drawer and Send; an empty menu, or text only typed in it, stays left. Real: the page scripts, trusted clicks in a headless Chromium. A made-up form; nothing is sent.
// Why (A259, 23 Dec 2026, met live on 0.9.104): the form's own report said 0 left while this read said "2 things left: Country, Location (City)", so a finished form could not be sent.
import assert from 'node:assert/strict';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {at, clocked} from '../../e2e/lib/test-clock.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {registerLiveViewHandlers} from '../../lib/live-view-handlers.js';
import {pageFacts} from '../../ready-fill/live.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';

const TEST_MS = 60000;   // a hang guard: the run takes a few seconds
const menu = (id, label, options) => `<div class="field"><label for="${id}">${label}*</label><div class="select__container"><div class="select__control"><div class="select__value"><div class="select__placeholder">Select...</div>
<input id="${id}" class="select__input" role="combobox" aria-required="true" aria-expanded="false" type="text"></div></div><div class="select__menu" role="listbox" hidden>${options.map(one => `<div role="option">${one}</div>`).join('')}</div></div></div>`;
// As react-select does: the search box opens the list, a choice empties the box and stands beside it.
const DRAWN = `for (const box of document.querySelectorAll('.select__container')) {
  const input = box.querySelector('input'), list = box.querySelector('[role=listbox]');
  const open = on => { list.hidden = !on; input.setAttribute('aria-expanded', String(on)); };
  input.addEventListener('mousedown', () => open(true)); input.addEventListener('input', () => open(true));
  for (const option of list.children) option.addEventListener('click', () => { box.querySelector('.select__single-value')?.remove(); input.value = ''; input.insertAdjacentHTML('beforebegin', '<div class="select__single-value">' + option.textContent + '</div>'); open(false); });
  input.addEventListener('keydown', event => { if (event.key === 'Backspace' && !input.value) box.querySelector('.select__single-value')?.remove(); });
}`;
const FORM = `<!doctype html><form><label>Name* <input required value="Sam Example"></label>${menu('country', 'Country', ['Switzerland', 'France'])}${menu('city', 'Location (City)', ['Geneva', 'Lyon'])}
<fieldset><legend>Is this your first session?</legend><label><input type="radio" name="first" required value="y">Yes</label><label><input type="radio" name="first" value="n">No</label></fieldset><button type="button" onmousedown="globalThis.sent = (globalThis.sent || 0) + 1">Send application</button><script>${DRAWN}</script></form>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open({reader = true, frame = false} = {}) {
  const page = await browser.newPage();
  await page.setContent(frame ? '<iframe title="form" width="900" height="600"></iframe>' : FORM);
  if (frame) { await page.locator('iframe').evaluate((el, html) => { el.srcdoc = html; }, FORM); await page.frameLocator('iframe').locator('#city').waitFor(); }
  const place = frame ? page.frames()[1] : page;   // the extension fills a frame in the frame's own page world (extension/fill-one.js)
  if (reader) for (const file of PAGE_FILES) await place.addScriptTag({path: path.join(EXTENSION_DIR, file)});
  const cdp = await page.context().newCDPSession(page);
  return {page, cdp, on: frame ? page.frameLocator('iframe') : page, left: async () => (await pageFacts(cdp)).left.map(({label, why}) => [label, why])};
}
const pick = async (on, id, name) => { await on.locator(`#${id}`).click(); await on.getByRole('option', {name}).click(); };
const FIRST = ['Is this your first session?', 'unticked'];

for (const [how, given] of [['the form on the page', {}], ['the form in a frame', {frame: true}]]) {
  test(`${how}: a menu is left until a choice is picked, and again when the choice is cleared or the site marks it wrong`, clocked(TEST_MS, async () => {
    const {page, on, left} = await open(given), city = on.locator('#city');
    at('nothing picked');
    assert.deepEqual(await left(), [['Country*', 'empty'], ['Location (City)*', 'empty'], FIRST], 'the words "Select..." in the box are no choice');
    await pick(on, 'country', 'Switzerland');
    at('one picked');
    assert.deepEqual(await left(), [['Location (City)*', 'empty'], FIRST], 'a choice in one menu says nothing of the next');
    await city.pressSequentially('Gen');
    at('only typed');
    assert.deepEqual(await left(), [['Location (City)*', 'typed'], FIRST], 'text typed in an open list is no choice');
    await on.getByRole('option', {name: 'Geneva'}).click();
    await on.getByRole('radio', {name: 'Yes'}).check();
    at('all given');
    assert.deepEqual(await left(), []);
    await city.evaluate(box => box.setAttribute('aria-invalid', 'true'));
    assert.deepEqual(await left(), [['Location (City)*', 'invalid']], 'the site refuses the choice');
    await city.evaluate(box => box.removeAttribute('aria-invalid'));
    at('cleared');
    await city.press('Backspace');
    assert.deepEqual(await left(), [['Location (City)*', 'empty']]);
    await page.close();
  }));
}

test('no form reader on the page, or one that fails: a menu is not filled, never a guess', clocked(TEST_MS, async () => {
  const {page, on, left} = await open({reader: false});
  await pick(on, 'country', 'Switzerland');
  await pick(on, 'city', 'Geneva');
  at('no reader');
  const both = [['Country*', 'empty'], ['Location (City)*', 'empty'], FIRST];
  assert.deepEqual(await left(), both);
  await page.evaluate(() => { globalThis.__jobadabraReadBack = {stateOf: () => { throw new Error('mid-redraw'); }}; });
  at('a reader that fails');
  assert.deepEqual(await left(), both);
  await page.close();
}));

test('Send presses nothing while the page shows a field left, though the form is said to be ready; with every choice picked it presses once', clocked(TEST_MS, async () => {
  const {page, cdp, on} = await open(), handles = new Map(), holds = [];
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, run) => handles.set(name, run)}, toWindow: () => {}, dialog: {}, page: async () => 'ws://127.0.0.1:9/devtools/page/A', formDone: () => true,
    submitControl: async (id, press) => (press ? (holds.push(id), press()) : 'Send application'), openCdp: async () => ({on: (...on1) => cdp.on(...on1), send: (...sent) => cdp.send(...sent), detach: async () => {}})});
  const send = () => handles.get('liveSubmit')(null, 's1'), sent = () => page.evaluate(() => globalThis.sent || 0);
  await on.getByRole('radio', {name: 'Yes'}).check();
  await pick(on, 'country', 'Switzerland');
  await on.locator('#city').pressSequentially('Gen');
  at('Send over a list only typed in');
  const refused = await send();
  assert.deepEqual([refused.ok, refused.left, holds, await sent()], [false, 1, [], 0]);
  await on.getByRole('option', {name: 'Geneva'}).click();
  at('Send with all picked');
  assert.deepEqual([(await send()).ok, await sent()], [true, 1]);
  await page.close();
}));
