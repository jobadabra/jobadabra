// Guard: safety — a Cancel on Chrome's debugging bar ends only the forms of the browser it was pressed in; the app's Stop reaches every browser, whichever reports first.
// Why (owner, 19 Dec 2026, asked in session fa: "Only that browser (Recommended)"): one Cancel in the person's Chrome marked 17 forms stopped, the hidden browser's included, and the hidden
// browser, never told, went on filling. When the app cannot tell which browser it was, everything stops.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';
import * as terminals from '../../../lib/terminals.js';
import {createStopAsk, stopFrom} from '../../../lib/stop-all.js';

const HIDDEN = {browser: 'hidden-1', owned: true}, CHROME = {browser: 'chrome-1', owned: false};
function forms() {
  terminals._reset();
  terminals.startForm({id: 'mine', url: 'https://jobs.example.test/mine', company: 'A'});
  for (const id of ['bg1', 'bg2']) { terminals.startForm({id, url: `https://jobs.example.test/${id}`, company: 'B'}); terminals.record(id).background = {mode: 'auto', state: 'filling'}; }
}
const stopped = () => ['mine', 'bg1', 'bg2'].filter(id => terminals.get(id).stuck === 'stopped');

test('Cancel on Chrome\'s bar ends only the forms of the browser it was pressed in', () => {
  forms();
  assert.deepEqual(stopFrom(terminals, {source: 'browser', ...CHROME}), {marked: ['mine'], everywhere: false});
  assert.deepEqual(stopped(), ['mine'], 'the hidden browser\'s forms go on');
  forms();
  assert.deepEqual(stopFrom(terminals, {source: 'browser', ...HIDDEN}).marked, ['bg1', 'bg2']);
  assert.deepEqual(stopped(), ['bg1', 'bg2'], 'the person\'s own tab goes on');
});

test('two Chrome profiles: Cancel in one leaves the form open in the other; one whose tab no live browser holds ends with it', () => {
  forms();
  review._reset?.();
  terminals.startForm({id: 'other', url: 'https://jobs.example.test/other', company: 'C'});
  terminals.startForm({id: 'nowhere', url: 'https://jobs.example.test/nowhere', company: 'D'});
  review.noteTabs({ids: [1], boot: 'run-1', browser: 'chrome-1', sessions: {1: 'mine'}});
  review.noteTabs({ids: [1], boot: 'run-2', browser: 'chrome-2', sessions: {1: 'other'}});   // Chrome numbers tabs per profile: the same tab id in both
  const cancel = browser => stopFrom(terminals, {source: 'browser', browser, owned: false}, false, review.inOtherBrowser);
  assert.deepEqual(cancel('chrome-1').marked.sort(), ['mine', 'nowhere']);
  assert.notEqual(terminals.get('other').stuck, 'stopped', 'the other profile goes on filling, so its card must not say Stopped');
  assert.deepEqual(cancel('chrome-2').marked, ['other']);
});

test('a browser the app cannot tell, or any Stop button, ends everything', () => {
  for (const event of [{source: 'browser'}, {source: 'browser', browser: 'x'}, {source: 'browser', owned: 'no'}, {source: 'user', ...CHROME}, {source: 'unknown', ...CHROME}, {}]) {
    forms();
    assert.equal(stopFrom(terminals, event).everywhere, true, JSON.stringify(event));
    assert.deepEqual(stopped(), ['mine', 'bg1', 'bg2'], JSON.stringify(event));
  }
});

test('a browser that answers the app\'s Stop ends only its own forms: what the person started elsewhere meanwhile goes on', () => {
  forms();
  assert.deepEqual(stopFrom(terminals, {source: 'user', ...HIDDEN}, true), {marked: ['bg1', 'bg2'], everywhere: false});
  assert.deepEqual(stopped(), ['bg1', 'bg2']);
});

for (const order of [[HIDDEN, CHROME], [CHROME, HIDDEN]]) {
  test(`the app's Stop waits for every browser: ${order[0].browser} reports first`, () => {
    let at = 1000;
    const ask = createStopAsk({now: () => at});
    const id = ask.request([HIDDEN, CHROME]);
    for (const each of [HIDDEN, CHROME]) assert.equal(ask.askedOf(each), id);
    assert.equal(ask.heard(order[0]), true, 'an answer to the app\'s Stop');
    assert.equal(ask.askedOf(order[0]), '', 'heard: not asked again');
    assert.equal(ask.askedOf(order[1]), id, 'the other browser is still asked');
    assert.equal(ask.heard(order[1]), true);
    assert.equal(ask.asked(), '', 'both heard: over');
    assert.equal(ask.heard(order[1]), false, 'a later stop is its own, not an answer');
    at += 1;
    assert.notEqual(ask.request([HIDDEN]), id);
  });
}

test('the app\'s Stop: a browser that came later is not asked, it ends after two minutes, an old extension with no id answers for the person\'s browsers only', () => {
  let at = 1000;
  const ask = createStopAsk({now: () => at});
  const id = ask.request([HIDDEN, CHROME]);
  assert.equal(ask.askedOf({browser: 'late', owned: false}), '', 'it was not running when Stop was pressed');
  assert.equal(ask.heard({}), true);
  assert.equal(ask.askedOf(HIDDEN), id, 'the hidden browser still has to hear it');
  at += 2 * 60 * 1000;
  assert.equal(ask.asked(), '');
  ask.request([]);
  assert.notEqual(ask.asked(), '', 'no browser known: whoever reports first hears it, as before');
  ask.heard({});
  assert.equal(ask.asked(), '');
});
