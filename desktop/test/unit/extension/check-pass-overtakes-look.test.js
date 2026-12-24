// A look at a held form whose answer arrives after the person's pass: it must not hand the passed form over again.
// Why (24 Dec 2026, CI runs 51541338060 and #5376's, via coordinator 27): "Check again" took the pass, and a look begun while the form was still held then held it again for the check
// it had been told of: the person's press did nothing. The order is forced here: the judge's answer is kept back, the pass lands, the answer is let go.
// A fictional chrome, page and app; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const SESSION = 'cp12345678', tab = {id: 9, windowId: 3, url: `https://jobs.example.test/apply#jobpilotto-fill=${SESSION}`};
const PAGE = {url: 'https://jobs.example.test/apply', title: 'Apply', headings: [], controls: [], buttons: ['Submit'], texts: [], frames: ['check.example.org'], seal: 's1', requiredComplete: true, safe: true};
const pick = (store, keys) => Object.fromEntries([].concat(keys).filter(name => name in store).map(name => [name, store[name]]));
const turns = async (n = 80) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };
let local = {}, session = {};
const chromeFake = {
  runtime: {getManifest: () => ({version: 'test'})},
  storage: {local: {get: async keys => pick(local, keys), set: async value => { Object.assign(local, structuredClone(value)); }},
    session: {get: async keys => pick(session, keys), set: async value => { Object.assign(session, value); }, remove: async () => {}}},
  tabs: {get: async id => (id === 9 ? tab : null), sendMessage: async () => {}},
  windows: {update: async () => ({})},
  // The page's own reader finds no check to solve, only the badge (checkFactsIn); every other read gets the page.
  scripting: {executeScript: async ({func}) => [{result: String(func).includes('jobpilottoFill') ? false : func?.name === 'checkFactsIn' ? {check: false, badge: true, open: 0} : structuredClone(PAGE)}]},
};
const CHECK = {answer: 'needs_person', step: 'final', confidence: 0.9, botCheck: true, background: {proof: 'p1', signature: 'a'}};
const NONE = {answer: 'ready', step: 'final', submitControl: 'Submit', confidence: 0.95, botCheck: false, check: 'none', background: {proof: 'p2', signature: 'a'}};

test('a look begun while the form was held, answered after the pass: it gets its second look and hands nothing over', async t => {
  local = {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional',
    backgroundApplySessions: {[SESSION]: {session: SESSION, mode: 'fill', tab: 9, window: 3, url: tab.url, manualRequired: true, manualReason: 'captcha_runtime'}}};   // words-ok: our own hand-off reason id
  session = {'session:9': SESSION};
  const had = globalThis.chrome;
  globalThis.chrome = chromeFake; t.after(() => { globalThis.chrome = had; });
  const asked = [], told = [];
  let letGo;
  const keptBack = new Promise(resolve => { letGo = resolve; });
  const json = body => ({ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body)});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (String(url).includes('/extension/account-judge')) { asked.push(body.again || 'first'); if (!body.again) await keptBack; return json(body.again ? NONE : CHECK); }
    if (String(url).includes('/extension/background-apply')) { told.push(body); return json(body.action === 'ready' ? {ok: true, review: true} : {ok: true}); }
    return json({ok: true});
  });
  const ready = await import('../../../../extension/form-ready.js?pass-overtakes');
  ready.forgetJudged(9);
  const look = ready.formNext(tab, 0, 'report');   // begins while the form is held
  await turns();
  assert.deepEqual(asked, ['first'], 'the judge is asked, and its answer is kept back');
  Object.assign(local.backgroundApplySessions[SESSION], {manualRequired: false, manualReason: '', resumedAt: 1});   // the person's pass lands   // clock: none, a fixed mark
  letGo();
  await look; await turns();
  assert.deepEqual(asked, ['first', 'check'], 'the form is no longer held when the answer comes: the check it names is looked at again');
  assert.deepEqual([told.filter(each => each.action === 'manual'), local.backgroundApplySessions[SESSION].manualRequired], [[], false], 'the passed form is not handed over again');
});
