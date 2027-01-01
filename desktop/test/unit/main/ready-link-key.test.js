// Guard: privacy — a job handed to our server carries its link key only when the lock calls may name the job; without it our server refuses the automatic Send, and with a different value it claims another job.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildBatch} from '../../../lib/ready-batch.js';
import {registerReadyHandlers} from '../../../lib/ready-handlers.js';
import {autoSend, runSend, send} from '../../../lib/ready-site.js';
import {SEND_COPY, bindJobKey, createSendOwner} from '../../../lib/send-owner.js';

const URL_ = 'https://jobs.example.test/one?utm_source=a', KEY = 'https://jobs.example.test/one';
const JOB = {code: 'J1', url: URL_, title: 'Role', company: 'Birch'};
const deps = {store: {findJob: async () => ({id: 'j1'}), kit: async () => ({answers: []})}, me: async () => ({contact: {}, resume: {data: 'CV'}}), facts: async () => ({})};
const storage = (kept = {}) => ({settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => 'JPF1.install-0001.tok', path: () => '/nowhere'});
const owner = ({on = true, copy = true, key = KEY, settings = {}, learn = async () => 'no'} = {}) => createSendOwner(storage(settings), {site: async () => ({ok: true, turn: 1}), on: () => on, there: () => false,
  copy: () => copy, learn, keyOf: async () => key, log: () => {}});

test('the key handed over is the one the lock names the same job with', async () => {
  const sent = [], one = createSendOwner(storage(), {site: async (_, body) => { sent.push(body); return {ok: true, turn: 1}; }, on: () => true, there: () => false, copy: () => true, keyOf: async () => KEY, log: () => {}});
  await one.ask(URL_, 'a1', {person: true});
  assert.equal(await one.linkKey(URL_), sent.find(body => body.do === 'send').urlKey);
  assert.equal(await one.linkKey(URL_), KEY);
});

test('without Always on, without the copy, or with no key to be had: none', async () => {
  assert.equal(await owner({on: false}).linkKey(URL_), '');
  assert.equal(await owner({copy: false}).linkKey(URL_), '');
  assert.equal(await owner({key: ''}).linkKey(URL_), '');
});

test('a yes given on another computer of the account is learnt first', async () => {
  let yes = false;
  const one = createSendOwner(storage(), {site: async () => ({ok: true}), on: () => true, there: () => false, copy: () => yes, learn: async () => { yes = true; return 'yes'; }, keyOf: async () => KEY, log: () => {}});
  assert.equal(await one.linkKey(URL_), KEY);
});

test('a batch of many jobs asks about the account\'s yes once, and again a minute later', async () => {
  let asked = 0, at = 10_000_000;
  const one = createSendOwner(storage(), {site: async () => ({ok: true}), on: () => true, there: () => false, copy: () => false, learn: async () => { asked++; return 'silent'; }, keyOf: async () => KEY, now: () => at, log: () => {}});
  for (const n of [1, 2, 3]) assert.equal(await one.linkKey(`https://jobs.example.test/${n}`), '');
  assert.equal(asked, 1);
  at += 60_000;
  await one.linkKey(URL_);
  assert.equal(asked, 2);
});

test('a batch carries it per job, and leaves it out when there is none, it fails or it is longer than the site takes', async () => {
  const one = async linkKey => (await buildBatch([JOB], {...deps, linkKey})).batch.jobs[0];
  assert.equal((await one(async () => KEY)).urlKey, KEY);
  for (const linkKey of [undefined, async () => '', async () => { throw new Error('engine'); }, async () => `https://jobs.example.test/${'x'.repeat(2000)}`]) assert.equal('urlKey' in await one(linkKey), false);
});

// Every way a batch leaves: the nightly fill (Ready to send), a scheduled or held run, and "Apply for me".
test('every sender posts the key with its job', async () => {
  const {batch} = await buildBatch([JOB], {...deps, linkKey: async () => KEY});
  for (const [name, post] of [['fill', send], ['scheduled and held', runSend], ['apply for me', autoSend]]) {
    let body;
    const fetcher = async (_, init) => { body = JSON.parse(init.body); return Response.json({ok: true}); };
    await post(storage(), {...batch, task: 'fill'}, {fetcher});
    assert.equal(body.jobs[0].urlKey, KEY, name);
  }
});

test('the app\'s own builder names the job: Ready to send posts it with the copy on, and not without', async () => {
  // The app names a job to our server on a real install only (lib/cloud-on.js), and a CI machine is none: this test plays one. Its site is the fake below.
  const realFetch = globalThis.fetch, marks = ['JOBADABRA_DEMO', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'CI'].map(name => [name, process.env[name]]);
  for (const [name] of marks) delete process.env[name];
  bindJobKey(async () => KEY);
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    // `used`: whether a Send uses the copy. The app ships with it off (the last row), and then names no job even with a yes.
    for (const [yes, used, expected] of [[true, true, KEY], [false, true, undefined], [true, false, undefined]]) {
      SEND_COPY.used = used;
      const posted = [], handlers = {};
      globalThis.fetch = async (url, init) => { if (new URL(url).pathname === '/api/ready/batch') posted.push(JSON.parse(init.body)); return Response.json({ok: true, queued: 1, store: {}}); };
      const kept = {hostedSearch: {on: true}, ...(yes ? {storeConsent: {yes: {version: 3, at: '2027-01-01T00:00:00.000Z'}}} : {})};
      registerReadyHandlers({ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, storage: storage(kept), deps: {...deps, jobs: () => [{...JOB, fit: 90, status: 'saved', kit: true, tailored: true, letter: true}]}});
      await handlers.readySend(null, {confirmed: true});
      assert.equal(posted[0]?.jobs[0].urlKey, expected);
    }
  } finally {
    globalThis.fetch = realFetch; delete process.env.JOBADABRA_SERVER_STORE; SEND_COPY.used = false;
    for (const [name, value] of marks) if (value !== undefined) process.env[name] = value;
  }
});
