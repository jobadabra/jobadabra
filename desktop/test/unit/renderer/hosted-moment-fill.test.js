// The light Always on question after the first search, and once after an update (renderer/pages/hosted-moment.js fill): the address in one line or one small field, and Turn on is the yes.
// Owner, 15 Dec 2026, asked via AskUserQuestion: "Pop-up after first search", then "Ship it (Recommended)" on its render.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
for (const name of ['setInterval', 'setTimeout']) { const real = globalThis[name]; globalThis[name] = (...args) => { const timer = real(...args); timer.unref?.(); return timer; }; }   // the pages' own clocks must not keep this process open
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => found(id) || (() => { const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; })();   // the page's elements, made on first use
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});   // the pages it imports read the app at load
globalThis.window.dispatchEvent = () => true;
const {fill} = await import('../../../renderer/pages/hosted-moment.js');
const {firstWords, updateWords} = await import('../../../renderer/hosted-words.js');
const body = () => doc.getElementById('hosted-moment-body');
const dialog = {close() {}};

test('the CV gave an address: one line with it and "change", no field; "change" swaps in the field', () => {
  fill({moment: {moment: 'first'}, words: firstWords({count: 23, latest: true}), email: 'alex@example.com', dialog});
  assert.equal(doc.getElementById('hosted-moment-text').textContent, 'Found 23 matches. Keep finding them while your computer is off?');
  assert.match(body().textContent, /We e-mail them to alex@example\.com · change/);
  assert.equal(body().querySelector('input'), null);
  body().querySelector('a').dispatch('click');
  assert.ok(body().querySelector('input[type="email"]'), 'the field, to type another address');
  assert.equal(doc.getElementById('hosted-moment-go').disabled, true, 'nothing to send to until one is typed');
});

test('no address: one small field and no label line; the update question is as light', () => {
  for (const [moment, words] of [['first', firstWords({count: 3, latest: true})], ['update', updateWords()]]) {
    fill({moment: {moment}, words, email: '', dialog});
    assert.ok(body().querySelector('input[type="email"]'));
    assert.equal(body().querySelector('label'), null, moment);
    assert.match(body().textContent, /Turning it on copies your profile to our servers, encrypted, and means you agree\./);
  }
});

test('Turn on is the yes: the consent version is answered by that press, with no second dialog', async () => {
  const asked = [];
  globalThis.window.pilot = new Proxy({hostedOn: async given => { asked.push(given); return asked.length === 1 ? {ok: false, needsConsent: 4} : {ok: true}; }},
    {get: (all, key) => all[key] || (async () => null)});
  fill({moment: {moment: 'first'}, words: firstWords({count: 23, latest: true}), email: 'alex@example.com', dialog});
  await doc.getElementById('hosted-moment-go').onclick();
  assert.deepEqual(asked, [{email: 'alex@example.com'}, {email: 'alex@example.com', agreed: 4}]);
});
