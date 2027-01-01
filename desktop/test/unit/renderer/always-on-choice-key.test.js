// Settings → Always on, "On our servers" with no key on this install (owner, 13 Dec 2026): picking the card gets the free key itself and shows the card; a failure says why, with Retry, and changes nothing.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
let answer, asked;
window.pilot = new Proxy({hostedKey: () => { asked += 1; return answer(); }}, {get: (known, name) => known[name] || (async () => ({}))});
const {shared} = await import('../../../renderer/pages/shared.js');
const card = await import('../../../renderer/pages/always-on-choice.js');
const NO_KEY = {on: false, available: true, open: true, canRun: false, canGetKey: true};
const $ = id => document.getElementById(id);
const ours = () => [...$('aon-choices').querySelectorAll('button')].find(button => button.dataset.choice === 'ours');
const picked = () => ours().getAttribute('aria-current') === 'true';   // opened: the tick is only for what runs (always-on-data-row.test.js)

beforeEach(() => {
  document.body.replaceChildren();
  for (const id of ['setting-cloud', 'setting-hosted']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
  asked = 0;
  shared.hosted = {...NO_KEY}; shared.state = {settings: {}};
  card.mountChoice();
  card.pick('own');
});

test('one click on the card gets the key and picks it', async () => {
  let arrive;
  answer = () => new Promise(resolve => { arrive = resolve; });
  assert.equal(ours().disabled, false, 'not greyed');
  const done = card.pick('ours');
  assert.match($('aon-key-step').textContent, /free key/, 'says what it is doing');
  assert.equal(picked(), false);
  arrive({ok: true, open: true});
  await done;
  assert.deepEqual([asked, picked(), $('setting-hosted').hidden, $('aon-key-step').hidden], [1, true, false, true]);
});

test('a failed key: the reason and Retry, the card as it was; Retry works', async () => {
  answer = async () => ({ok: false, error: 'No answer. Check your connection.'});
  await card.pick('ours');
  assert.match($('aon-key-step').textContent, /Check your connection/);
  assert.deepEqual([picked(), $('setting-cloud').hidden], [false, false]);
  answer = async () => ({ok: true, open: true});
  await $('aon-key-retry').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([asked, picked(), $('aon-key-step').hidden], [2, true, true]);
});

test('picking their own accounts meanwhile wins: the late key does not move them', async () => {
  let arrive;
  answer = () => new Promise(resolve => { arrive = resolve; });
  const done = card.pick('ours');
  card.pick('own');
  arrive({ok: true, open: true});
  await done;
  assert.deepEqual([picked(), $('aon-key-step').hidden, shared.hosted.canRun], [false, true, true]);
});

test('the key arrives but our servers are not open yet: the card says so', async () => {
  answer = async () => ({ok: true, open: false});
  await card.pick('ours');
  assert.deepEqual([ours().disabled, picked()], [true, false]);
  assert.match(ours().textContent, /Not open yet/);
});
