// Which applications our servers go on with at a quit (lib/cloud-quit.js; owner, 23 Dec 2026, A265: say "on our servers" only where it is true).
// Guard: safety (a quit never promises, or hands over, an application our servers do not take: no yes, no Pro, a lock to named jobs, the site's no or its silence).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CONSENT_VERSION} from '../../../lib/cloud-consent.js';
import {goingOn, serversTake} from '../../../lib/cloud-quit.js';

const now = () => Date.now();   // clock: relative, the plan answer is "fresh" against the real clock the plan itself reads
const store = ({plan = 'pro', on = false, email = 'a@example.test', repo = '', yes = true} = {}) => ({settings: () => ({...(yes ? {cloudConsent: {version: CONSENT_VERSION, at: '2026-12-13T10:00:00Z'}} : {}), plan: {at: now(), status: {plan, mode: 'live'}}, hostedSearch: {on}, notifyEmail: email, emailConsent: {at: '2026-11-01T00:00:00Z'}, ...(repo ? {cloud: {repo}} : {})})});
const auto = {background: {mode: 'auto', state: 'filling'}}, fill = {background: {mode: 'fill', state: 'filling'}};
const here = {real: () => true, ownFile: () => false}, ready = given => store({on: true, ...given});
const more = (storage, extra) => ({settings: () => ({...storage.settings(), ...extra})});

test('a Pro install with Always on on our servers and the yes: its Full automation applications before their press, and no other', () => {
  const sent = {background: {mode: 'auto', state: 'submitting'}}, own = {...auto, url: 'https://jobs.example.test/own'};
  assert.deepEqual(goingOn(ready(), [auto, fill, {}, sent, own], {...here, ownFile: url => url === own.url}), [auto], 'not Background, not Chrome, not one already pressed, not one with a file chosen by hand');
});

test('nothing goes on there without each condition; the lock to named jobs is one (the old question promised a hand-over there that never happened)', () => {
  for (const [name, storage] of Object.entries({'Always on off': store(), 'no yes': ready({yes: false}), 'their own GitHub': ready({repo: 'me/jobadabra'}), Free: ready({plan: 'free'}), 'named jobs only': more(ready(), {cloudOnly: true}),
    'today\'s night started': more(ready(), {cloudAuto: {night: new Date().toISOString().slice(0, 10), started: true}})})) assert.deepEqual(goingOn(storage, [auto], here), [], name);   // clock: relative, compared with the real UTC day
  assert.deepEqual(goingOn(ready(), [auto], {...here, real: () => false}), [], 'a test, the twin or the demo');
  assert.deepEqual(goingOn(more(ready(), {cloudAuto: {night: '2020-01-01', started: true}}), [auto], here), [auto], 'an earlier day does not count');
});

test('the site has the last word: every part of its answer has to say yes; an error, silence or a late answer is a no', async () => {
  const yes = {open: true, auto: true, agreed: true, refused: ''}, said = (answer, storage = ready()) => serversTake(storage, {ask: async () => answer, ms: 20});
  assert.equal(await said(yes), true);
  for (const no of [{open: false}, {auto: false}, {auto: undefined}, {agreed: false}, {refused: 'credit'}, {refused: 'named'}, {refused: 'unknown'}]) assert.equal(await said({...yes, ...no}), false, JSON.stringify(no));
  assert.equal(await said(yes, more(ready(), {cloudOnly: true})), false, 'the lock, kept from this very answer');
  assert.equal(await said(null), false);
  assert.equal(await serversTake(ready(), {ask: async () => { throw new Error('offline'); }, ms: 20}), false);
  assert.equal(await serversTake(ready(), {ask: () => new Promise(() => {}), ms: 5}), false);
});
