// The panel's field list carries each choice field's own option names (panel-form.js fields() → review-payload.js `choices`): the owner's 0.9.71 retest (A07)
// saw Geneva offered for a yes/no office question because the app never knew the question's choices. Guard for panel-form.js fields().
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadJsdom, openPage } from './helpers/page.js';
import { evalPanel } from './helpers/panel.js';

const read = (path) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const JSDOM = await loadJsdom();

const FORM = `<form>
  <label for="a">First name *</label><input id="a" required value="Ada">
  <fieldset><legend>Are you able to work from our Geneva office five days a week? *</legend>
    <label><input type="radio" name="office" value="y" required> Yes</label><label><input type="radio" name="office" value="n"> No</label></fieldset>
  <label for="m">Current country *</label><select id="m" required><option value="">Select…</option><option>Switzerland</option><option>France</option></select>
  <label for="c">City *</label><input id="c" required>
  <label for="n">Nationality *</label><select id="n" required><option value="">Select…</option>${Array.from({length: 310}, (_, at) => `<option>Land ${at}</option>`).join('')}</select>
  <fieldset><legend>Which statement fits you? *</legend>
    <label><input type="radio" name="fit" value="a" required> I have read the whole policy and I agree with every part of it as it is written today, first</label><label><input type="radio" name="fit" value="b"> I have read the whole policy and I agree with every part of it as it is written today, second</label></fieldset>
</form>`;

test('a radio group and a menu carry their option names; a text field carries none', { skip: !JSDOM }, async () => {
  const { window } = openPage(JSDOM, FORM);
  window.chrome = { runtime: { id: 'test', getManifest: () => ({ version: 'test' }), sendMessage: async (message) => (message.type === 'panelAllowed' ? { ok: true } : {}), onMessage: { addListener() {} } } };
  window.eval(read('extension/page/skeleton.js'));
  window.document.documentElement.setAttribute('data-jobadabra-page', 'form');
  evalPanel(window);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const byLabel = Object.fromEntries(window.__jobadabraPanelForm.fields().map((field) => [field.label, field.choices ? [...field.choices] : null]));   // the page's arrays live in its own realm
  window.close();
  const office = Object.keys(byLabel).find((label) => /office/.test(label));
  assert.deepEqual(byLabel[office], ['Yes', 'No']);
  assert.deepEqual(byLabel[Object.keys(byLabel).find((label) => /country/i.test(label))], ['Switzerland', 'France'], 'a menu\'s placeholder is not a choice');
  assert.equal(byLabel[Object.keys(byLabel).find((label) => /^City/.test(label))], null);
  assert.equal(byLabel[Object.keys(byLabel).find((label) => /statement/.test(label))], null, 'names longer than the length sent report no choices: two would read the same');
  assert.equal(byLabel[Object.keys(byLabel).find((label) => /^Nationality/.test(label))], null, 'a menu longer than the list sent reports no choices, so no proposal is refused for being past a cut');
});

// Why (20 Dec 2026, Codex on #4973): a required CV beside a filled box with its own name was dropped from what is left, so a form without its CV read as complete.
test('a text box beside an empty upload hides that upload only when it is the same question', { skip: !JSDOM }, async () => {
  const upload = (id, box) => `<div><label for="${id}">${id} *</label><input type="file" id="${id}" required>${box}</div>`;
  const { window } = openPage(JSDOM, `<form>${upload('Letter', '<textarea>Dear team</textarea>')}${upload('Resume', '<textarea aria-label="Additional information">Hello</textarea>')}</form>`);
  window.chrome = { runtime: { id: 'test', getManifest: () => ({ version: 'test' }), sendMessage: async (message) => (message.type === 'panelAllowed' ? { ok: true } : {}), onMessage: { addListener() {} } } };
  window.eval(read('extension/page/skeleton.js'));
  window.document.documentElement.setAttribute('data-jobadabra-page', 'form');
  evalPanel(window);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const rows = [...window.__jobadabraPanelForm.fields()].map((field) => [field.label, field.filled]);
  window.close();
  assert.deepEqual(rows, [['Letter', true], ['Resume', false], ['Additional information', true]]);
});
