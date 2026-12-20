// A phone country picker lists "Switzerland +41" and, once picked, shows only a flag and "+41" (the pool's "Country given up after retype" on five Greenhouse rows, 13 Oct 2026: it WAS
// set; the fill compared "+41" with "Switzerland", called it another choice, retyped it and recorded a false left). Every place that compares a shown value with the fill's answer
// agrees: value-class.js fits (the fill's pick record), read-back.js pickedOther (the panel, the audit, the judges' sketch), and flow.js reads the pick's own verdict.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadJsdom, openPage} from './helpers/page.js';

const JSDOM = await loadJsdom();

test('the answer shows in another writing: a country by its bare calling code, a calling code by its country; a different country never', {skip: !JSDOM}, () => {
  const window = openPage(JSDOM, '<form></form>');
  const fits = window.__jobadabraValueClass.fits;
  assert.equal(fits('Switzerland', '+41'), true, 'the chip shows the code only');
  assert.equal(fits('Switzerland', 'Switzerland +41'), true);
  assert.equal(fits('Switzerland', '+49'), false, 'another country');
  assert.equal(fits('+41', 'Switzerland'), true);
  assert.equal(fits('Germany', '+41'), false);
  window.close();
});

test('a picker that shows the picked option\'s calling code only is that option; another code is another choice', {skip: !JSDOM}, () => {
  const window = openPage(JSDOM, `<div class="select__container"><div class="select__value-container"><div class="select__single-value">+41</div><input id="cc" role="combobox"></div></div>`);
  const input = window.document.getElementById('cc');
  input.setAttribute('data-jobadabra-picked', 'switzerland41');
  assert.equal(window.__jobadabraReadBack.stateOf(input), 'committed');
  input.setAttribute('data-jobadabra-picked', 'germany49');
  assert.equal(window.__jobadabraReadBack.stateOf(input), 'mismatch', 'the chip shows another country\'s code');
  input.setAttribute('data-jobadabra-picked', 'switzerland');
  assert.equal(window.__jobadabraReadBack.stateOf(input), 'mismatch', 'a code that is no part of the picked option is another choice');
  window.close();
});

test('flow.js takes the pick\'s own verdict (same), never its own exact compare of the asked text with the clicked option', () => {
  const read = file => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
  assert.match(read('extension/flow.js'), /last\.same/);
  assert.match(read('extension/page/fill-menus.js'), /same:/);
});

// A menu drawn as a button that shows only the calling code of its choice (20 Dec 2026, three held jobs of one form): the right country was picked, and the fill reported that the field did not take it.
// takes: what a press on the option does to the page. selected: the list marks its choice.
const codeMenu = (options, {shown = '+33', takes = (option) => option.match(/[+]\d+/)[0], selected = false} = {}) => {
  const window = openPage(JSDOM, `<form><label id="l">Phone country</label><button type="button" id="cc" role="combobox" aria-haspopup="listbox" aria-labelledby="l" aria-expanded="false">${shown}</button><label for="n">Phone</label><input id="n"></form>`, {url: 'https://jobs.example.test/apply'});
  const {document} = window, button = document.getElementById('cc');
  let list = null;
  const close = () => { list?.remove(); list = null; button.setAttribute('aria-expanded', 'false'); };
  button.addEventListener('click', () => {
    if (list) { close(); return; }
    list = document.body.appendChild(document.createElement('div'));
    list.setAttribute('role', 'listbox');
    button.setAttribute('aria-expanded', 'true');
    for (const text of options) {
      const option = list.appendChild(document.createElement('div'));
      option.setAttribute('role', 'option');
      option.textContent = text;
      option.addEventListener('click', () => { button.textContent = takes(text); button.dataset.chose = text; if (selected) option.setAttribute('aria-selected', 'true'); else close(); });
    }
  });
  return {window, button, pick: async value => { const {ok} = await window.__jobadabraControls.setCustomSelect(button, value, document); return [ok, button.dataset.chose || '']; }};
};
const EUROPE = ['France (+33)', 'Germany (+49)', 'Switzerland (+41)'], SHARED = ['Canada (+1)', 'France (+33)', 'United States (+1)'];

test('a button menu that shows only the code of the country it took is answered, and the fill does not report it', {skip: !JSDOM}, async () => {
  const menu = codeMenu(EUROPE);
  assert.deepEqual(await menu.pick('Switzerland'), [true, 'Switzerland (+41)']);
  assert.equal(menu.window.__jobadabraReadBack.ownPick(menu.button), true, 'our pick, for the check before Submit');
  assert.deepEqual(await codeMenu(EUROPE, {shown: '+41'}).pick('Switzerland'), [true, 'Switzerland (+41)'], 'it was right already');
  assert.deepEqual(await codeMenu(EUROPE, {takes: () => '\u{1F1E8}\u{1F1ED} +41'}).pick('Switzerland'), [true, 'Switzerland (+41)'], 'a flag beside the code');
  const filled = codeMenu(EUROPE);
  await filled.window.__jobadabraExtensionFill([{field: 'cc', value: 'Switzerland', use: 'fill', category: 'normal', confidence: 'high'}], {}, null, '', false);
  assert.deepEqual([filled.button.dataset.chose, filled.button.hasAttribute('data-jobadabra-nottaken')], ['Switzerland (+41)', false]);
});

test('a menu that shows another country\'s code after the pick is still reported', {skip: !JSDOM}, async () => {
  assert.equal((await codeMenu(EUROPE, {takes: () => '+33'}).pick('Switzerland'))[0], false, 'it kept the old one');
  assert.equal((await codeMenu(EUROPE, {takes: () => '+49'}).pick('Switzerland'))[0], false, 'it took another one');
  assert.equal((await codeMenu(['Russia (+7)', 'Uzbekistan (+998)'], {takes: () => '+99'}).pick('Uzbekistan'))[0], false, 'half a code');
  assert.equal((await codeMenu(EUROPE, {takes: () => ''}).pick('Switzerland'))[0], false, 'it shows nothing');
});

test('a code two countries share proves the pick only when it changed, or when the list marks our country', {skip: !JSDOM}, async () => {
  assert.equal((await codeMenu(SHARED).pick('Canada'))[0], true, 'from +33 to +1');
  assert.equal((await codeMenu(SHARED, {shown: '+1'}).pick('Canada'))[0], false, '+1 before and after: whose?');
  assert.equal((await codeMenu(SHARED, {shown: '+1', selected: true}).pick('Canada'))[0], true);
});

test('a calling code as the answer finds its country; one that two countries share is never guessed', {skip: !JSDOM}, async () => {
  assert.deepEqual(await codeMenu(EUROPE).pick('+41'), [true, 'Switzerland (+41)']);
  assert.deepEqual(await codeMenu(['+33 France', '+41 Switzerland']).pick('Switzerland'), [true, '+41 Switzerland']);
  assert.deepEqual(await codeMenu(SHARED).pick('+1'), [false, '']);
});
