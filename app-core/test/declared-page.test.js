// Guard: safety — the page's side of a declaration about the person (app-core/src/declared-facts.js): a held one is left empty in all four kinds of control and marked 'held'; a stated one is
// filled; and the form read back for later says who answered and what was judged, so a reopened form never asks about the person's own answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadJsdom, openPage } from './helpers/page.js';
import { handoffOf } from '../../desktop/ready-fill/live.mjs';
import { answersFromSnapshot } from '../../desktop/lib/ready-handoff.js';

const JSDOM = await loadJsdom();
const FORM = `<form>
  <fieldset><legend>Are you a public official? *</legend><label><input type="radio" name="official" value="y" required>Yes</label><label><input type="radio" name="official" value="n">No</label></fieldset>
  <label for="menu">Do you have a conflict of interest? *</label><select id="menu" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
  <label for="tick">I have a relative at the company</label><input type="checkbox" id="tick">
  <label for="text">Are you bound by an agreement? *</label><input type="text" id="text" required></form>`;
const VALUES = { 'radio:official': 'No', menu: 'No', tick: 'checked', text: 'No' };
const state = (w) => [w.document.querySelector('[name=official]:checked')?.value || '', w.document.getElementById('menu').value, w.document.getElementById('tick').checked, w.document.getElementById('text').value];
const readBack = async (w) => {
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent; } });   // jsdom has none, and a radio is read by its label's words
  const held = await handoffOf({ send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: w.eval(expression) } } : { cookies: [] }) });
  return Object.fromEntries(answersFromSnapshot(held.snapshot.fields).map(({ field, answer }) => [field, [answer.value, answer.declares || '', !!answer.mine]]));
};

test('a held declaration is left in every kind of control and marked', { skip: !JSDOM && 'jsdom is not installed' }, async () => {
  const w = openPage(JSDOM, FORM);
  await w.__jobadabraExtensionFill(Object.keys(VALUES).map((field) => ({ field, value: '', category: 'knockout', use: 'kind', declares: 'held' })), {}, null, '', true);
  assert.deepEqual(state(w), ['', '', false, '']);
  assert.equal(w.document.querySelectorAll('[data-jobadabra-declares=held]').length, 4);
});

test('a stated one is filled, and reads back as judged; what the person answered reads back as theirs', { skip: !JSDOM && 'jsdom is not installed' }, async () => {
  const w = openPage(JSDOM, FORM);
  await w.__jobadabraExtensionFill(Object.entries(VALUES).map(([field, value]) => ({ field, value, category: 'knockout', use: 'fill', fact: 'other_saved', confidence: 'high', declares: 'stated', source: 'Claude (on the page)' })), {}, null, '', true);
  assert.deepEqual(state(w), ['n', 'No', true, 'No']);
  const changed = openPage(JSDOM, FORM), answersOf = (value) => Object.keys(VALUES).map((field) => ({ field, value: field === 'tick' ? 'checked' : value, category: 'knockout', use: 'fill', fact: 'other_saved', confidence: 'high', declares: 'stated', source: 'Claude (on the page)' }));
  await changed.__jobadabraExtensionFill(answersOf('No'), {}, null, '', true);
  changed.document.querySelector('[name=official]').checked = true; changed.document.getElementById('menu').value = 'Yes'; changed.document.getElementById('text').value = 'Yes';
  assert.deepEqual(await readBack(changed), { official: ['Yes', '', true], menu: ['Yes', '', true], text: ['Yes', '', true] }, 'changed after our fill: theirs, and no longer the judged value');
  const picked = openPage(JSDOM, FORM), menu = picked.document.getElementById('menu');
  menu.value = 'No'; menu.dataset.jobadabraGave = ''; menu.setAttribute('data-jobadabra-picked', 'no');
  assert.deepEqual((await readBack(picked)).menu, ['No', '', false], 'picked by us after the first pass: ours, so it is still checked');
  menu.value = 'Yes';
  assert.deepEqual((await readBack(picked)).menu, ['Yes', '', true]);
  // A search box shows its choice beside it and stays empty itself: an empty box is no sign that the person changed our pick. Read from the raw field: an empty value is no answer of the form.
  const box = openPage(JSDOM, '<form><label for="q">Conflict?</label><input id="q" role="combobox" data-jobadabra-picked="no" data-jobadabra-filled="" data-jobadabra-gave="" data-jobadabra-declares="held"></form>');
  Object.defineProperty(box.HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent; } });
  const { snapshot } = await handoffOf({ send: async (method, { expression } = {}) => (method === 'Runtime.evaluate' ? { result: { value: box.eval(expression) } } : { cookies: [] }) });
  assert.deepEqual([...snapshot.fields].filter(({ id }) => id === 'q').map(({ ours, declares }) => [ours, declares]), [[true, 'held']]);
  const own = openPage(JSDOM, FORM);
  own.document.querySelectorAll('[name=official]')[1].checked = true; own.document.getElementById('menu').value = 'No'; own.document.getElementById('text').value = 'No';
  assert.deepEqual(Object.values(await readBack(w)).map(([, declares, mine]) => [declares, mine]).filter(([declares, mine]) => declares !== 'stated' || mine), []);
  assert.deepEqual(Object.values(await readBack(own)).filter(([, declares, mine]) => declares || !mine), []);
});
