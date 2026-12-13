// "Turn on Always on" in the quit pop-up (renderer/quit-turn-on.js): "on" only with the site's word, a limit on every call, and every other end said as it is. The window itself: integration/extension/quit-popup-keys.test.mjs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/quit-popup.js';
import {LIMIT_MS, turnOn} from '../../../renderer/quit-turn-on.js';

const run = ({answers, site = {known: false}, copiedAt = 'now', agree = true, limit = 15}) => {
  const said = [], late = [], given = [];
  const pilot = {hostedOn: async more => { given.push(more); const next = answers.shift(); return typeof next === 'function' ? next() : next; }, hostedState: async () => ({copiedAt})};
  return {said, late, given, done: turnOn({pilot, limit, ask: async () => agree, say: async word => { said.push(word); return word === 'check' ? site : {ok: true}; }, later: result => late.push(result)})};
};
const after = (ms, answer) => () => new Promise(resolve => setTimeout(resolve, ms, answer));

test('the site confirmed: on; its profile not sent yet: said so, not simply on', async () => {
  const ok = run({answers: [{ok: true}]});
  assert.deepEqual(await ok.done, {name: 'on'});
  assert.deepEqual(ok.said, ['turning', 'settled']);
  assert.deepEqual(await run({answers: [{ok: true, warning: 'On, but …'}], copiedAt: ''}).done, {name: 'profile'});
  assert.deepEqual(await run({answers: [{ok: true, warning: 'the old address'}]}).done, {name: 'on'}, 'a warning about the address only');
});

test('the question about the data comes first; a no turns nothing on', async () => {
  const no = run({answers: [{ok: false, needsConsent: 1}], agree: false});
  assert.deepEqual(await no.done, {name: 'refused'});
  assert.equal(no.given.length, 1);
  const yes = run({answers: [{ok: false, needsConsent: 1}, {ok: true}]});
  assert.deepEqual(await yes.done, {name: 'on'});
  assert.equal(yes.given[1].agreed, 1);
});

test('the site said no: its own words; no answer: the site is asked, and "unknown" is said when nobody can say', async () => {
  assert.deepEqual(await run({answers: [{ok: false, status: 402, error: 'Your trial is used up.'}]}).done, {name: 'failed', text: 'Your trial is used up.'});
  assert.deepEqual(await run({answers: [{ok: false, error: 'offline'}], site: {known: true, on: false}}).done, {name: 'failed'});
  assert.deepEqual(await run({answers: [{ok: false, error: 'offline'}]}).done, {name: 'unknown'});
  assert.deepEqual(await run({answers: [() => { throw new Error('gone'); }], site: {known: true, on: true, profile: true}}).done, {name: 'on'});
});

test('an answer after the limit: unknown first, then the real one', async () => {
  const w = run({answers: [after(40, {ok: true})]});
  assert.deepEqual(await w.done, {name: 'unknown'});
  assert.ok(!w.said.includes('settled'), 'still open: the next start asks again');
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(w.late, [{name: 'on'}]);
  assert.equal(LIMIT_MS, 10000);
});

test('every word in 7 languages, with the same places for the numbers and names', () => {
  const places = value => [...new Set(JSON.stringify(value).match(/\{[a-z]+\}/g) || [])].sort();
  assert.equal(Object.keys(messages).length, 7);
  for (const [locale, words] of Object.entries(messages)) for (const [key, value] of Object.entries(messages.en)) {
    assert.ok(words[key], `${locale} ${key}`);
    assert.deepEqual(places(words[key]), places(value), `${locale} ${key}`);
  }
});
