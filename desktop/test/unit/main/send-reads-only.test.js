// Guard: safety — the account's copy is for reading only: with a yes kept and given, every Send path asks our site exactly what it asks with no yes, so no job is sent twice or held by a record that is not ready.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {jobCode} from '../../../lib/job-code.js';
import {bindJobKey, createSendOwner} from '../../../lib/send-owner.js';
import {WORDS_VERSION} from '../../../lib/store-consent.js';

const URL_ = 'https://jobs.example.test/one', OTHER = 'https://jobs.example.test/two';
const YES = {storeConsent: {yes: {version: WORDS_VERSION, at: '2027-01-01T00:00:00.000Z'}, known: true}};

/** Every Send path of one computer through the real sender (only the job's link and the clock are made up). -> what reached the site, and what the sender answered. */
async function everyPath(kept, {key = async (_, url) => url} = {}) {
  const asked = [], said = [];
  let silent = false, at = 1_000_000;
  const settings = {hostedSearch: {on: true}, ...structuredClone(kept)};
  // A job whose link an earlier, full use of the copy kept: with a yes it must not leave either (Scout feed coverage's read: without this, mayName's yes branch could be left ungated).
  settings.sendKeys = {[jobCode(URL_)]: {urlKey: URL_, pressed: 'a2'}};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: () => 'JPF1.install-0001.tok', path: () => '/nowhere'};
  globalThis.fetch = async (url, init = {}) => {
    asked.push([init.method || 'GET', new URL(url).pathname, init.body ? JSON.parse(init.body) : null]);
    if (silent) throw new Error('offline');
    return Response.json({ok: true, turn: 1});
  };
  bindJobKey(key);
  const start = () => createSendOwner(storage, {now: () => at});
  const settle = () => new Promise(done => setTimeout(done, 20));
  let one = start();
  said.push(await one.ask(URL_, 'a1'), await one.ask(URL_, 'a2', {person: true}), await one.linkKey(URL_));   // Full automation, their own press, a hand-over
  one.tell(URL_, 'a2', 'no_word'); await settle();
  one.saidNo(URL_, at, 'a2'); await settle();
  one.lateConfirmed(URL_); await settle();
  one.chromePressed(OTHER, {session: 's1', press: at}); await settle();
  one.chromeEnded(OTHER, 'no'); await settle();
  one.chromeEnded(OTHER, 'yes'); await settle();
  await one.hold(OTHER); await one.renew(); await one.give(OTHER);
  silent = true; one.tell(URL_, 'a1', 'confirmed'); await settle();   // not heard, then a restart
  silent = false; at += 120_000; one = start();
  await one.renew(); await settle();
  said.push(await one.ask(URL_, 'a3'), await one.ask(OTHER, 'b1', {person: true}));
  return {asked, said};
}

async function asOnARealInstall(run) {
  const real = globalThis.fetch, marks = ['JOBADABRA_DEMO', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'CI', 'JOBADABRA_SERVER_STORE'].map(name => [name, process.env[name]]);
  for (const [name] of marks) delete process.env[name];
  try { await run(); } finally {
    globalThis.fetch = real;
    bindJobKey(async () => '');   // the module's own reader again, as before the app hands one in
    for (const [name, value] of marks) if (value !== undefined) process.env[name] = value;
  }
}

test('with a yes, every Send path asks the site what it asks without one', () => asOnARealInstall(async () => {
  const without = await everyPath({});
  assert.ok(without.asked.some(([, , body]) => body?.do === 'send') && without.asked.some(([, , body]) => body?.do === 'told'), 'the paths reach the site');
  for (const [name, kept] of [['a yes kept and given', YES], ['an account that could have a copy', {storeConsent: {known: true}}]]) {
    const got = await everyPath(kept);
    assert.deepEqual(got.asked, without.asked, name);
    assert.deepEqual(got.said, without.said, name);
  }
}));

test('a job that cannot be named still goes by itself with a yes', () => asOnARealInstall(async () => {
  const got = await everyPath(YES, {key: async () => ''});
  assert.equal(got.said[0].ok, true);
}));
