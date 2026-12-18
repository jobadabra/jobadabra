// The extension is behind the app: what the app says, for a store copy, a store that is behind too, and a copy loaded from a folder (lib/extension-update.js), and the words and buttons drawn from it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {GRACE_MS, STORE_CHECK, createExtensionUpdate, storeReader, storeVersionIn, updateOf} from '../../../lib/extension-update.js';
import {STORE_EXTENSION_ID} from '../../../lib/server-env.js';
import {inBrowser} from '../../../renderer/browser-words.js';
import {extensionsUrl} from '../../../lib/extension-install.js';
import {newestWords, updateView, versionWords} from '../../../renderer/extension-update-view.js';

const store = version => ({id: STORE_EXTENSION_ID, version});
// The store's real answer of 12 Dec 2026, shortened.
const ANSWER = `<?xml version="1.0" encoding="UTF-8"?><gupdate protocol="2.0"><app appid="${STORE_EXTENSION_ID}" status="ok"><updatecheck codebase="https://x/0_9_786_0.crx" size="1" status="ok" version="0.9.786"/></app></gupdate>`;

test('the published version is read from the store\'s answer, never from the XML header', () => {
  assert.equal(storeVersionIn(ANSWER), '0.9.786');
  assert.equal(storeVersionIn('<?xml version="1.0"?><gupdate><app status="error-unknownApplication"/></gupdate>'), '');
});

test('each case has its one state', () => {
  const at = (seen, latest, published) => updateOf({seen, latest, store: published});
  assert.deepEqual(at(store('0.9.700'), '0.9.786', '0.9.786'), {state: 'update', version: '0.9.700', target: '0.9.786', standing: 'update'});
  assert.equal(at(store('0.9.700'), '0.9.793', '0.9.786').target, '0.9.786', 'a beta app: what the store can give, not what the app ships');
  assert.equal(at(store('0.9.786'), '0.9.793', '0.9.786').state, 'on-way');
  assert.equal(at(store('0.9.793'), '0.9.793', '0.9.786').state, '', 'current');
  assert.equal(at(store('0.9.800'), '0.9.793', '0.9.786').state, '', 'newer than the app');
  assert.equal(at(store('0.9.700'), '0.9.793', '').state, '', 'the store did not answer: no claim');
  assert.equal(at({id: 'folder', version: '0.9.700'}, '0.9.793', '').state, 'reload');
  assert.equal(at(null, '0.9.793', '0.9.786').state, '', 'no extension: the install steps say it');
});

test('the store is asked once an hour, and again after 10 minutes when it did not answer', async () => {
  const asked = [];
  let ok = false;
  const read = storeReader(async url => { asked.push(url); return {ok, text: async () => ANSWER}; });
  assert.equal(await read(0), '');
  assert.equal(await read(9 * 60 * 1000), '');
  ok = true;
  assert.equal(await read(10 * 60 * 1000), '0.9.786');
  assert.equal(await read(69 * 60 * 1000), '0.9.786');
  ok = false;
  assert.equal(await read(70 * 60 * 1000), '0.9.786', 'a failed read keeps the last known version: the notice stays');
  assert.deepEqual(asked, [STORE_CHECK, STORE_CHECK, STORE_CHECK]);
});

test('nothing is said while the extension may still update itself, and it goes when the version matches', async () => {
  let now = 0, seen = store('0.9.700');
  const ask = createExtensionUpdate({seen: () => seen, latest: () => '0.9.786', readStore: async () => '0.9.786', now: () => now});
  assert.equal((await ask()).state, '');
  now = GRACE_MS - 1;
  assert.equal((await ask()).state, '');
  now = GRACE_MS;
  assert.equal((await ask()).state, 'update');
  seen = store('0.9.786');
  assert.equal((await ask()).state, '');
});

// Why (13 Dec 2026, owner: "somehow to make sure we're on the latest"): the card names the store's version in every state, so the person can compare it with the one Chrome shows.
test('the newest version in the store is named in every state, and left out when the store did not answer', async () => {
  for (const seen of [null, store('0.9.786'), store('0.9.700'), {id: 'folder', version: '0.9.700'}]) {
    assert.equal((await createExtensionUpdate({seen: () => seen, latest: () => '0.9.786', readStore: async () => '0.9.786', now: () => 0})()).newest, '0.9.786');
  }
  assert.equal((await createExtensionUpdate({seen: () => null, latest: () => '0.9.786', readStore: async () => '', now: () => 0})()).newest, '');
  assert.equal(newestWords('0.9.795'), 'Newest in the Chrome Web Store: 0.9.795');
  assert.equal(newestWords(''), '');
  assert.equal(newestWords(undefined), '', 'an app older than the window sends none');
});

test('"Open in Chrome" opens the page of the copy the app talks to, or the list when there is none', () => {
  assert.equal(extensionsUrl('Google Chrome', 'abc'), 'chrome://extensions/?id=abc');
  assert.equal(extensionsUrl('Microsoft Edge', 'abc'), 'edge://extensions/?id=abc');
  assert.equal(extensionsUrl('Google Chrome'), 'chrome://extensions');
});

test('the card: a button only where there is something to do; the Jobs bar only then', () => {
  const update = updateView({state: 'update', version: '0.9.700', target: '0.9.786'});
  assert.match(update.title, /0\.9\.700.*0\.9\.786/);
  assert.match(update.step, /Developer mode.*Update/);
  assert.ok(update.button && update.short);
  const reload = updateView({state: 'reload', version: '0.9.700', target: '0.9.793'});
  assert.ok(reload.button);
  assert.notEqual(reload.step, update.step);
  const onWay = updateView({state: 'on-way', version: '0.9.786', target: ''});
  assert.equal(onWay.title, 'A newer extension is on its way from the Chrome Web Store');
  assert.equal(onWay.button, '');
  assert.equal(onWay.short, '');
  for (const view of [update, reload, onWay]) assert.match(view.still, /still/i);
  assert.equal(updateView({state: ''}), null);
  assert.equal(updateView(null), null);
});

test('the server is told the store\'s version at every ask, and \'\' when the store did not answer', async () => {
  const told = [];
  for (const version of ['0.9.795', '']) await createExtensionUpdate({tell: v => told.push(v), seen: () => null, latest: () => '0.9.786', readStore: async () => version, now: () => 0})();
  assert.deepEqual(told, ['0.9.795', '']);
});

test('in Edge the words name Edge and its page, and the store keeps its name', () => {
  assert.equal(inBrowser('A newer extension is on its way from the Chrome Web Store', 'Microsoft Edge'), 'A newer extension is on its way from the Chrome Web Store');
  assert.equal(inBrowser('Your Chrome extension: chrome://extensions', 'Microsoft Edge'), 'Your Edge extension: edge://extensions');
});

test('the settings row: the version, and whether it is the newest when that is known', () => {
  assert.equal(updateOf({seen: store('0.9.786'), latest: '0.9.786', store: ''}).standing, 'current');
  assert.equal(updateOf({seen: store('0.9.700'), latest: '0.9.786', store: ''}).standing, '');
  assert.equal(versionWords('0.9.786', 'current'), 'v0.9.786 · up to date');
  assert.equal(versionWords('0.9.700', 'reload'), 'v0.9.700 · update available');
  assert.equal(versionWords('0.9.786', 'on-way'), 'v0.9.786 · newer one on its way');
  assert.equal(versionWords('0.9.700', ''), 'v0.9.700');
  assert.equal(versionWords('', 'current'), '');
});

// Why (owner, 18 Dec 2026, via coordinator 27, "All three"): a beta app ships an extension the store gets only with the next stable release; "on its way" promised it for days.
test('on a beta (or test) channel, a newer extension than the store\'s is said to come with the next stable release, and filling works with the one you have', async () => {
  const ask = channel => createExtensionUpdate({seen: () => store('0.9.810'), latest: () => '0.9.815', readStore: async () => '0.9.810', now: () => 0, channel: () => channel})();
  assert.deepEqual(await ask('beta'), {state: 'next-stable', version: '0.9.810', target: '', standing: 'next-stable', ahead: '0.9.815', newest: '0.9.810'});
  assert.equal((await ask('test')).state, 'next-stable');
  assert.equal((await ask('stable')).state, 'on-way', 'a stable app ahead of the store: the store is reviewing it, so it is on its way');
  const view = updateView(await ask('beta'));
  assert.equal(view.title, '0.9.815 comes with the next stable release');
  assert.equal(view.step, 'You have 0.9.810, the newest in the Chrome Web Store. Chrome updates it by itself then.');
  assert.match(view.still, /^Filling forms still works with your version\./);
  assert.deepEqual([view.button, view.short], ['', ''], 'nothing to press');
  assert.equal(versionWords('0.9.810', 'next-stable'), 'v0.9.810 · newer one with the next stable');
});
