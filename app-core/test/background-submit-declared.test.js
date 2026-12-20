// Guard: safety — Full automation never sends a declaration about the person (a public official, a conflict of interest) that our fill wrote and nothing they saved states.
// The person's own answer, a stated one, and a held one left empty are sent as before. Made-up form, in every kind of control.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
import {loadJsdom, openPage} from './helpers/page.js';
import {submissionPage} from '../../extension/background-submit.js';

const JSDOM = await loadJsdom(), skip = !JSDOM && 'jsdom is not installed';
const CONTROLS = {
  radio: '<fieldset><label><input type="radio" name="q" value="y">Yes</label><label><input type="radio" name="q" value="n">No</label></fieldset>',
  menu: '<select name="q"><option value="">Choose</option><option>Yes</option><option>No</option></select>',
  tick: '<input type="checkbox" name="q">',
  text: '<input type="text" name="q">',
};
const heldBy = async (kind, {answer = true, ours = true, stamp = ours, declares = 'held', change = false, mode = 'auto'} = {}) => {
  const window = openPage(JSDOM, `<form>${CONTROLS[kind]}<button type="submit">Send application</button></form>`, {url: 'https://jobs.example.test/apply'});
  Object.defineProperty(window, 'crypto', {value: webcrypto});
  window.TextEncoder = TextEncoder;
  const {document} = window, all = [...document.querySelectorAll('[name=q]')], el = all.at(-1), box = ['radio', 'checkbox'].includes(el.type);
  document.elementFromPoint = () => document.querySelector('button');
  all[0].dataset.jobadabraDeclares = declares;
  if (answer) { if (box) el.checked = true; else el.value = 'No'; }
  if (ours) el.setAttribute('data-jobadabra-filled', '');
  if (stamp) for (const each of all) each.dataset.jobadabraGave = box ? String(each.checked) : each.value;
  if (change) { if (el.type === 'radio') all[0].checked = true; else el.value = 'Yes'; }
  const {held, safe} = await window.eval(`(${submissionPage})`)('inspect', {control: 'Send application', mode});
  window.close();
  return [held.includes('declared_without_fact'), safe];
};

// Menus the site draws itself: the choice is shown beside an empty search box, in the button's own words, or in the box. Picked after the first pass, so the box carries our pick, not a stamp of the choice.
const chip = (text) => `<div class="select__container"><div class="select__value-container"><div class="select__single-value">${text}</div><input id="q" role="combobox" aria-expanded="false" value=""></div></div>`;
const MENUS = { 'a search box with its choice beside it': chip, 'a button menu': (text) => `<button type="button" id="q" role="combobox" aria-expanded="false">${text}</button>`,
  'a box that holds its choice': (text) => `<input id="q" role="combobox" aria-expanded="false" value="${text}">` };
const menuHeld = async (html, { picked = 'no', stamp, filled = false, several = false } = {}) => {
  const window = openPage(JSDOM, `<form>${html}<button type="submit">Send application</button></form>`, {url: 'https://jobs.example.test/apply'});
  Object.defineProperty(window, 'crypto', {value: webcrypto});
  window.TextEncoder = TextEncoder;
  const {document} = window, el = document.getElementById('q');
  document.elementFromPoint = () => document.querySelector('[type=submit]');
  el.dataset.jobadabraDeclares = 'held';
  if (picked) el.setAttribute('data-jobadabra-picked', picked);
  if (stamp !== undefined) el.dataset.jobadabraGave = stamp;
  if (filled) el.setAttribute('data-jobadabra-filled', '');
  if (several) el.setAttribute('data-jobadabra-several', '1');
  const {held} = await window.eval(`(${submissionPage})`)('inspect', {control: 'Send application', mode: 'auto'});
  window.close();
  return held.includes('declared_without_fact');
};
for (const [name, html] of Object.entries(MENUS)) test(`${name}: our pick on a declaration nothing states stops the send; another choice is the person's (Codex review on #5004)`, {skip}, async () => {
  assert.equal(await menuHeld(html('No')), true, 'our pick');
  assert.equal(await menuHeld(html('No'), {stamp: '', filled: true}), true, 'stamped empty before the pick');
  assert.equal(await menuHeld(html('No'), {picked: '', filled: true}), true, 'ours, with no note of the pick');
  assert.equal(await menuHeld(html('Yes')), false, 'changed by the person');
  assert.equal(await menuHeld(html('No'), {picked: ''}), false, 'the person\'s own');
  assert.equal(await menuHeld(html('No, Yes'), {several: true}), true, 'one of several choices is ours');
});

for (const kind of Object.keys(CONTROLS)) {
  test(`${kind}: our value on a declaration nothing states is never sent by itself`, {skip}, async () => {
    assert.deepEqual(await heldBy(kind), [true, false]);
    assert.deepEqual(await heldBy(kind, {stamp: false}), [true, false], 'a fill that left no stamp counts as ours');
  });
  test(`${kind}: the person's own answer, a stated one, an empty one, and a send the person presses are not stopped`, {skip}, async () => {
    for (const over of [{ours: false}, {declares: 'stated'}, {answer: false}, {mode: 'background'}, ...(kind === 'tick' ? [] : [{change: true}])]) assert.deepEqual((await heldBy(kind, over))[0], false, JSON.stringify(over));
  });
}
