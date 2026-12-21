// A box the site draws itself (<div role=checkbox aria-required=true>, a switch, a text box that is no input) says "required" on itself, with no starred title and often no label. Nothing listed it: the report
// and the panel said "0 left" while the check before Submit held the job for it (20 Dec 2026). It is listed now, by its own name or the words beside it; only listed, never ticked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';

const JSDOM = await loadJsdom(), skip = !JSDOM && 'jsdom is not installed';
const box = (role, rest = '', state = 'false') => `<div role="${role}" aria-checked="${state}" aria-required="true" tabindex="0" ${rest}></div>`;
const fillOf = async (html) => {
  const window = openPage(JSDOM, `<form><label for="n">First name *</label><input id="n" required>${html}<button type="submit">Send</button></form>`, { url: 'https://jobs.example.test/apply' });
  const summary = await window.__jobadabraExtensionFill([], { first_name: 'Test' }, null, '', false);
  return { window, rows: [...summary.trace].filter((row) => !['First name', 'CV'].includes(row.label)).map((row) => [row.label, row.outcome, row.required]) };
};

test('a required box drawn by the site is listed as left, by the words beside it or its own name', { skip }, async () => {
  const terms = [['I accept the terms', 'left', true]];
  assert.deepEqual((await fillOf(`<div>${box('checkbox')}<span>I accept the terms</span></div>`)).rows, terms, 'words beside it');
  assert.deepEqual((await fillOf(`<div>${box('checkbox', 'aria-labelledby="t"')}</div><p id="t">I accept the terms</p>`)).rows, terms, 'a name elsewhere on the page');
  assert.deepEqual((await fillOf(`<div>${box('switch', 'aria-label="I accept the terms"')}</div>`)).rows, terms, 'a switch');
  assert.deepEqual((await fillOf('<div><span>Your motto</span><div role="textbox" contenteditable="true" aria-required="true"></div></div>')).rows, [['Your motto', 'left', true]], 'a text box that is no input');
});

test('a see-through native input behind the drawn box is the same question', { skip }, async () => {
  const { rows } = await fillOf('<div><button type="button" role="checkbox" aria-checked="false" aria-required="true"></button><input type="checkbox" aria-hidden="true" tabindex="-1" required><span>I accept the terms</span></div>');
  assert.deepEqual(rows, [['I accept the terms', 'left', true]]);
});

test('the panel counts it as left too, until the person ticks it', { skip }, async () => {
  const window = openPage(JSDOM, `<form><label for="n">First name *</label><input id="n" required value="Test"><div>${box('checkbox')}<span>I accept the terms</span></div></form>`);
  window.eval(fs.readFileSync(new URL('../../extension/panel-form.js', import.meta.url), 'utf8'));
  const left = () => [...window.__jobadabraPanelForm.fields()].filter((field) => field.required && !field.filled).map((field) => field.label);
  assert.deepEqual(left(), ['I accept the terms']);
  window.document.querySelector('[role=checkbox]').setAttribute('aria-checked', 'true');
  assert.deepEqual(left(), []);
});

test('two boxes are two rows; a box with no words at all is still counted', { skip }, async () => {
  assert.deepEqual((await fillOf(`<div>${box('checkbox')}<span>I accept the terms</span></div><div>${box('checkbox')}<span>I have read the notice</span></div>`)).rows.map(([label]) => label), ['I accept the terms', 'I have read the notice']);
  assert.deepEqual((await fillOf(`<div>${box('checkbox')}</div>`)).rows, [['', 'left', true]]);
});

test('an answered one is no task, a box the page does not require is not listed, and nothing is ticked', { skip }, async () => {
  assert.deepEqual((await fillOf(`<div>${box('checkbox', '', 'true')}<span>I accept the terms</span></div>`)).rows.map(([label, outcome]) => [label, outcome]), [['I accept the terms', 'filled']]);
  assert.deepEqual((await fillOf('<div><div role="checkbox" aria-checked="false" tabindex="0"></div><span>Send me news</span></div>')).rows, []);
  const { window } = await fillOf(`<div>${box('checkbox')}<span>I accept the terms</span></div>`);
  assert.equal(window.document.querySelector('[role=checkbox]').getAttribute('aria-checked'), 'false');
  assert.equal(window.document.querySelectorAll('[data-jobadabra-unread]').length, 0, 'the check before Submit reads the box itself: ticked by the person, it holds nothing');
});

test('a list is answered by its chosen option, a slider by its value, a text box by its text; words drawn inside a box are no answer (Codex review on #5010)', { skip }, async () => {
  const outcome = async (html) => (await fillOf(`<div><span>Your region</span>${html}</div>`)).rows.map(([, how]) => how);
  const list = (...states) => `<div role="listbox" aria-required="true" aria-label="Your region">${states.map((state, i) => `<div role="option"${state}>Region ${i}</div>`).join('')}</div>`;
  assert.deepEqual(await outcome(list(' aria-selected="false"', ' aria-selected="false"')), ['left']);
  assert.deepEqual(await outcome(list('', '')), ['left'], 'no option says anything');
  assert.deepEqual(await outcome(list(' aria-selected="false"', ' aria-selected="true"')), ['filled']);
  assert.deepEqual(await outcome(list('', ' aria-checked="true"')), ['filled'], 'a list that ticks its options');
  assert.deepEqual(await outcome('<div role="checkbox" aria-required="true" tabindex="0">Region 1</div>'), ['left'], 'a box that does not say whether it is ticked');
  assert.deepEqual(await outcome('<div role="slider" aria-required="true" aria-label="Your region" aria-valuenow="3">0 to 10</div>'), ['filled']);
  assert.deepEqual(await outcome('<div role="slider" aria-required="true" aria-label="Your region">0 to 10</div>'), ['left']);
  assert.deepEqual(await outcome('<div role="textbox" contenteditable="true" aria-required="true" aria-label="Your region">North</div>'), ['filled']);
});

test('a switch, a radio group and a menu that are no inputs: one row each, left until their own state says answered', { skip }, async () => {
  const outcome = async (html) => (await fillOf(`<div>${html}</div>`)).rows.map(([, how]) => how);
  const radios = (state) => `<div role="radiogroup" aria-required="true" aria-label="Your region"><div role="radio" aria-checked="${state}" tabindex="0">North</div><div role="radio" aria-checked="false" tabindex="0">South</div></div>`;
  const menu = (shown, mark = '') => `<label id="r">Your region</label><button type="button" role="combobox" aria-haspopup="listbox" aria-required="true" aria-labelledby="r" aria-controls="o"${mark}>${shown}</button><div role="listbox" id="o" hidden><div role="option">North</div><div role="option">South</div></div>`;
  assert.deepEqual([await outcome(box('switch', 'aria-label="Your region"')), await outcome(box('switch', 'aria-label="Your region"', 'true'))], [['left'], ['filled']], 'switch');
  assert.deepEqual([await outcome(radios('false')), await outcome(radios('true'))], [['left'], ['filled']], 'radio group');
  assert.deepEqual([await outcome(menu('Choose')), await outcome(menu('North', ' data-jobadabra-picked="north"')), await outcome(menu('North'))], [['left'], ['filled'], ['left']], 'a menu: our own pick answers it; other words may be a placeholder (page/read-back.js answered)');
});

test('a drawn text box holding a filled input is answered by that input (#5017)', { skip }, async () => {
  const box = async (html) => (await fillOf(`<div>${html}</div>`)).rows.filter(([label]) => label === 'Nickname').map(([, how]) => how);
  assert.deepEqual(await box('<div role="textbox" aria-required="true" aria-label="Nickname"><input aria-label="nick" value="Ada"></div>'), ['filled']);
  assert.deepEqual(await box('<div role="textbox" aria-required="true" aria-label="Nickname"><input aria-label="nick" value=""></div>'), ['left']);
  for (const inner of ['<input type="checkbox">', '<input type="hidden" value="token">', '<input type="button" value="Go">'])
    assert.deepEqual(await box(`<div role="textbox" aria-required="true" aria-label="Nickname">${inner}</div>`), ['left'], `${inner}: no typed answer (Claude review on #5022)`);
});

test('a question that is read already is never a second row', { skip }, async () => {
  assert.deepEqual((await fillOf(`<div><label for="c">I accept the terms</label><input type="checkbox" id="c" required>${box('checkbox', 'aria-labelledby="x"')}<span id="x">I accept the terms</span></div>`)).rows.map(([label]) => label), ['I accept the terms'], 'a native box behind a drawn one');
  assert.deepEqual((await fillOf(`<fieldset><legend>I accept the terms *</legend>${box('checkbox')}</fieldset>`)).rows.map(([label]) => label), ['I accept the terms'], 'a starred title over it');
});
