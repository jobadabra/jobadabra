// What became of a pressed "Sign in" is judged on the page the site answered with, never on the page as we pressed it (extension/account-step.js accountOutcome).
// Why (24 Dec 2026, main's e2e applyflows run 51553976481): a look 34 ms after the press read the old page as "account created"; the refusal was never seen and the person never told.
import assert from 'node:assert/strict';
import {beforeEach, mock, test} from 'node:test';

const NOW = Date.UTC(2026, 11, 24, 9, 0, 0), HOST = 'jobs.example.test', URL_ = `https://${HOST}/signin`;
mock.timers.enable({apis: ['Date'], now: NOW});
const store = {}, asked = [], events = [];
let page, presses, onStill, onJudge;
const answered = {doc: 'answered', texts: ['The email or password is wrong'], value: 'empty'}, signIn = {doc: 'pressed', texts: [], value: 'empty'};
const sketch = () => ({controls: [{type: 'email', label: 'Email', state: 'committed'}, {type: 'password', label: 'Password', state: page.value}], buttons: ['Sign in'], texts: page.texts, frames: []});
const inPage = {
  accountSketch: sketch,
  passwordWork: () => ({boxes: 1, empty: page.value === 'empty' ? 1 : 0, pending: false}),
  fillAccountBoxes: () => { page = {...page, value: 'committed'}; return 1; },
  fillAccountEmail: () => true,
  pressAccountButton: () => { presses += 1; return 'pressed'; },
  // The page's own wait: the clock moves on, and the site may answer meanwhile.
  stillInPage: () => { mock.timers.setTime(Date.now() + 4000); onStill?.(); return {still: false, ms: 4000}; },
};
const noop = () => {}, listeners = {addListener: noop};
globalThis.chrome = {
  runtime: {id: 'x', getManifest: () => ({version: 'test'}), onMessage: listeners, sendMessage: async () => ({}), getURL: path => path},
  storage: {
    local: {get: async () => ({workerUrl: 'http://127.0.0.1:47111', token: 't'}), set: async () => {}, remove: async () => {}},
    session: {
      get: async keys => (keys == null ? {...store} : Object.fromEntries([].concat(keys).filter(key => key in store).map(key => [key, store[key]]))),
      set: async items => { Object.assign(store, structuredClone(items)); }, remove: async keys => { for (const key of [].concat(keys)) delete store[key]; },
    },
    onChanged: listeners,
  },
  tabs: {get: async id => ({id, url: URL_, status: 'complete'}), sendMessage: async () => ({}), query: async () => [], onUpdated: listeners, onRemoved: listeners},
  scripting: {executeScript: async ({func}) => [{documentId: page.doc, frameId: 0, result: func ? (inPage[func.name] || sketch)() : undefined}]},
};
const json = body => new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}});
globalThis.fetch = async (address, init = {}) => {
  const path = new URL(address).pathname, body = init.body ? JSON.parse(init.body) : {};
  if (path === '/extension/account-judge') {
    if (body.phase === 'ready') return json({answer: 'ready', botCheck: false});
    const seen = body.sketch.texts.join(' ');
    asked.push(seen);
    onJudge?.();
    return json({answer: /wrong/.test(seen) ? 'refused' : 'created'});   // the word a page without the refusal got in the red run
  }
  if (path === '/extension/page-kind') return json({kind: 'account', role: 'account', accountStep: 'sign_in', accountButton: 'Sign in', confidence: 0.95});
  if (path === '/extension/site-password') return json({ok: true, password: 'made-up', email: 'jane@example.test', mode: 'sign-in', automation: 'full'});
  if (path === '/extension/event') events.push(body);
  return json({ok: true});
};
const {accountOutcome, accountStep} = await import('../../extension/account-step.js');
let id = 0;
const tab = () => ({id, url: URL_});
const memo = () => store[`accountForm:${id}`];
const said = () => events.filter(event => event.type === 'account-pressed').map(event => event.state);
const settle = () => new Promise(resolve => { setTimeout(resolve, 20); });
beforeEach(() => {
  id += 1; page = {...signIn}; presses = 0; onStill = onJudge = null; asked.length = events.length = 0;
  for (const key of Object.keys(store)) delete store[key];
  store[`armed:${id}`] = 'test';
});

test('the site answers with a new page: the refusal is read there, and "Sign in" is pressed once', async () => {
  onStill = () => { if (presses) page = {...answered}; };
  await accountStep(tab(), 0); await settle();
  assert.equal(presses, 1);
  assert.deepEqual(asked, [answered.texts[0]]);
  assert.deepEqual(said(), ['refused']);
});

test('another look at the page we pressed, before the site answered, judges nothing; one at the answered page does', async () => {
  let early;
  onStill = () => { if (presses && !early) { early = accountOutcome(tab()); } };
  let waits = 0;
  const wait = onStill;
  onStill = () => { wait(); if (presses && ++waits === 3) page = {...answered}; };
  await accountStep(tab(), 0); await early; await settle();
  assert.deepEqual(asked, [answered.texts[0]], 'never asked about the page as it was pressed');
  assert.deepEqual(said(), ['refused']);
  assert.equal(presses, 1);
});

test('a site that answers in the same page is judged once it did', async () => {
  onStill = () => { if (presses) page = {...answered, doc: 'pressed'}; };
  await accountStep(tab(), 0); await settle();
  assert.deepEqual(said(), ['refused']);
  assert.equal(presses, 1);
});

test('no answer at all is never "account created"; a refusal that comes later, in the same page, is still read', async () => {
  await accountStep(tab(), 0); await settle();
  assert.deepEqual(said(), [], 'nothing is claimed while the page is as we pressed it');
  assert.equal(memo()?.pressed, true, 'the press is still waiting for its answer');
  mock.timers.setTime(Date.now() + 60000);
  page = {...answered, doc: 'pressed'};
  await accountStep(tab(), 0); await settle();
  assert.deepEqual(said(), ['refused']);
  assert.equal(presses, 1, 'and never pressed again');
});

test('a page that moved on while the AI read it is read again: the word about the old page is dropped', async () => {
  store[`accountForm:${id}`] = {host: HOST, at: Date.now(), path: '/signin', pressed: true, signin: true, doc: 'pressed', frame: 0, shown: 'x', form: ''};
  page = {doc: 'between', texts: ['Loading'], value: 'committed'};
  onJudge = () => { page = {...answered}; };
  await accountOutcome(tab()); await settle();
  assert.deepEqual(asked, ['Loading', answered.texts[0]]);
  assert.deepEqual(said(), ['refused']);
});

test('called signed in, and the same sign-in page is back: not pressed again, handed to the person', async () => {
  onStill = () => { if (presses) page = {doc: 'next', texts: ['Welcome'], value: 'committed'}; };
  await accountStep(tab(), 0); await settle();
  assert.deepEqual(said(), ['confirmed']);
  page = {doc: 'again', texts: [], value: 'empty'};
  events.length = 0;
  await accountStep(tab(), 0); await settle();
  assert.equal(presses, 1);
  assert.ok(events.some(event => event.why === 'account' || event.stuck === 'account'), JSON.stringify(events));
});
