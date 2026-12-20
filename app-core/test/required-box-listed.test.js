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

test('a question that is read already is never a second row', { skip }, async () => {
  assert.deepEqual((await fillOf(`<div><label for="c">I accept the terms</label><input type="checkbox" id="c" required>${box('checkbox', 'aria-labelledby="x"')}<span id="x">I accept the terms</span></div>`)).rows.map(([label]) => label), ['I accept the terms'], 'a native box behind a drawn one');
  assert.deepEqual((await fillOf(`<fieldset><legend>I accept the terms *</legend>${box('checkbox')}</fieldset>`)).rows.map(([label]) => label), ['I accept the terms'], 'a starred title over it');
});
