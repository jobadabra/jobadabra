// A type-to-search box with no chip and no hidden key shows its choice as its own text (A203, 22 Dec 2026: a Location picked correctly read as empty, so the fill told the
// person the site had not kept it, spent the box's tries and then refused their "Use"). Fictional values.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadJsdom, openPage} from './helpers/page.js';

const JSDOM = await loadJsdom();
const BOX = '<form><label for="city">Location</label><div><input id="city" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false"></div></form>';

test("a box holding the option the fill picked is filled; typed or changed text is not", {skip: !JSDOM}, () => {
  const window = openPage(JSDOM, BOX, {url: 'https://jobs.example.com/apply'});
  const box = window.document.getElementById('city'), state = () => window.__jobadabraReadBack.stateOf(box);
  box.value = 'Zurich';
  assert.equal(state(), 'empty', 'typed search text is no choice');
  box.setAttribute('data-jobadabra-picked', 'zurichzurichswitzerland');   // the fill's own pick (page/fill-menus.js)
  assert.equal(state(), 'empty', 'the box does not show the picked option');
  box.value = 'Zurich, Zurich, Switzerland';
  assert.equal(state(), 'committed');
  box.setAttribute('aria-expanded', 'true');
  assert.equal(state(), 'empty', 'its list is open: still being chosen');
  box.setAttribute('aria-expanded', 'false'); box.value = '';
  assert.equal(state(), 'empty', 'the site cleared it');
  window.close();
});
