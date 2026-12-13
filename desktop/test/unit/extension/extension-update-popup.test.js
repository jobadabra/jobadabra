// The pop-up "Your Chrome extension is behind", through the real page (renderer/pages/extension-update.js) with a stand-in window: it is shown on any page, once for each version, and its click opens the extensions page.
// Why (13 Dec 2026, owner: "It should detect and it should popup saying to update"): the tests checked the wait and the words, never that a person on another page is told.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {popUpDue, updateView} from '../../../renderer/extension-update-view.js';

test('the pop-up: once for each version to update to, and only where there is something to press', () => {
  const update = updateView({state: 'update', version: '0.9.786', target: '0.9.795'});
  assert.equal(popUpDue(update, ''), true);
  assert.equal(popUpDue(update, update.key), false, 'said already');
  assert.equal(popUpDue(updateView({state: 'update', version: '0.9.786', target: '0.9.800'}), update.key), true, 'a newer one came');
  assert.equal(popUpDue(updateView({state: 'on-way', version: '0.9.795', target: ''}), ''), false);
  assert.equal(popUpDue(null, ''), false);
});

test('the window\'s pop-up is shown once for each version to update to, and its click opens the extensions page', async t => {
  const kept = new Map(), toasts = [], elements = new Map(), atToast = [];
  let answer = {state: '', version: '', target: ''}, opened = 0;
  const element = () => ({addEventListener() {}, classList: {add() {}, remove() {}, toggle() {}}, dataset: {}, style: {}, setAttribute() {}, append() {}, replaceChildren() {}});
  const stubs = {
    window: {pilot: {state: async () => ({}), extensionUpdate: async () => answer, extensionPage: async () => { opened += 1; return {opened: true}; }}, addEventListener() {}},
    document: {getElementById: id => elements.get(id) || elements.set(id, element()).get(id), querySelector: () => null, querySelectorAll: () => [], createElement: element, addEventListener() {}, dispatchEvent() {}, documentElement: element(), body: element()},
    sessionStorage: {getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value)},
    localStorage: {getItem: () => null, setItem() {}, removeItem() {}},
  };
  const before = Object.keys(stubs).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(stubs)) Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => { for (const [name, old] of before) { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; } });
  t.mock.method(globalThis, 'setInterval', () => 0);   // the page's every-minute ask: the test asks itself

  const page = await import('../../../renderer/pages/extension-update.js');
  page.init({toast: (...args) => { toasts.push(args); atToast.push(kept.size); }});
  await page.refreshExtensionUpdate();
  assert.equal(toasts.length, 0, 'the extension is current');

  answer = {state: 'update', version: '0.9.786', target: '0.9.795'};
  await page.refreshExtensionUpdate();
  await page.refreshExtensionUpdate();
  assert.equal(toasts.length, 1, 'asked every minute, said once');
  assert.equal(atToast[0], 1, 'remembered before it is shown');
  const [said] = toasts[0];
  assert.match(said.title, /0\.9\.786.*0\.9\.795/);
  assert.equal(said.tone, 'warn');
  await said.action.run();
  assert.equal(opened, 1, 'the click opens the browser\'s extensions page');

  toasts.length = 0;
  answer = {...answer, target: '0.9.800'};
  await page.refreshExtensionUpdate();
  assert.equal(toasts.length, 1, 'a newer version is said again');
});
