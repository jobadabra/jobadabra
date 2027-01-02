// Guard: data and privacy — after the move the phone is allowed and gets its lists with the computer's own sign-in, never the install key; nothing is lost while signed out, and a failed allow does not bring the question back.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {test} from 'node:test';
import {createPhoneLink} from '../../../lib/phone-link.js';
import {registerPhoneHandlers} from '../../../lib/phone-handlers.js';
import {asThisComputer} from '../../../lib/store/device.js';
import * as storeAsk from '../../../lib/store-ask.js';
import {pushStore, sitePost, STATE_FILE} from '../../../lib/store-push.js';
import {createStoreRun} from '../../../lib/store-run.js';
import {SITE} from '../../../lib/updater.js';

const PHONE = 'made-up-phone';
function computer({token = 'DT1.made.up', store = 'server'} = {}) {
  const files = new Map(), secrets = {JOBADABRA_DEVICE_TOKEN: token};
  let settings = {store, storeConsent: {yes: {version: 4, at: 'now'}}, storeId: 'the-old-copy', storeCopiedAt: 'before'};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: name => secrets[name] || '', readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text),
    seal: text => text, unseal: text => text};
  return {storage, files, secrets};
}
const answering = (status, body) => {
  const asked = [];
  return {asked, fetcher: async (url, options) => { asked.push({url, ...options}); return {ok: status < 300, status, json: async () => body}; }};
};

test('a moved computer writes with its sign-in and nothing else; signed out, nothing is sent at all', async () => {
  const one = computer(), site = answering(200, {ok: true, store: 'new', results: []});
  await sitePost(one.storage, {fetcher: site.fetcher})([]);
  const [request] = site.asked;
  assert.equal(request.url, `${SITE}/api/store/sync`);
  assert.deepEqual([request.headers, request.redirect, request.method], [{'content-type': 'application/json', authorization: 'Bearer DT1.made.up'}, 'error', 'POST']);
  one.secrets.JOBADABRA_DEVICE_TOKEN = '';
  assert.deepEqual(await asThisComputer(one.storage, '/api/store/sync', {fetcher: site.fetcher}), {ok: false, status: 401, error: 'signed out'});
  assert.equal(site.asked.length, 1);
});

const TABLES = {applications: [{id: 'a1', url: 'https://example.com/1', url_key: 'example.com/1', title: 'Made up', company: 'Demo'}], matches: [], store: 'server::'};
const LISTS = {focus: [{id: 'f1', label: 'Reply', when: '', tone: ''}], applying: [{id: 'y1', url: 'https://example.com/1', step: 'Send'}], links: {'https://example.com/1': 'example.com/1'}};

test('after the move only the phone\'s lists go, onto the new store, with the header; a 401 keeps them for the next sign-in', async () => {
  const one = computer(), sent = [];
  one.storage.writeText(STATE_FILE, JSON.stringify({yes: 'now', first: true, sent: {'applications/a1': {rev: 7, data: {}}, 'lists/focus:gone': {rev: 3, data: {}}}, pending: [], braked: {}}));
  let signedOut = true;
  const post = async ops => { if (signedOut) return {ok: false, status: 401, error: 'signed out'}; sent.push(...ops); return {ok: true, store: 'the-new-one', results: ops.map(op => ({opId: op.opId, status: 'ok', rev: 1}))}; };
  const push = () => pushStore(one.storage, {tables: TABLES, lists: LISTS, made: '2027-01-02T10:00:00Z', post, ask: async () => ({open: true, agreed: true})});
  assert.equal((await push()).ok, false);
  assert.ok(JSON.parse(one.files.get(STATE_FILE)).pending.length, 'what was on its way stays');
  signedOut = false;
  assert.equal((await push()).ok, true);
  assert.deepEqual([...new Set(sent.map(op => op.table))], ['lists']);
  assert.deepEqual(sent.map(op => op.id).sort(), ['applying:y1', 'focus:f1', 'lists:meta']);
  assert.equal(one.storage.settings().storeId, 'the-new-one', 'the old copy\'s id is forgotten at the switch');
});

function linkFor(one, answers) {
  const asked = [], phones = [{id: PHONE, model: 'iPhone17,3', sign: generateKeyPairSync('ec', {namedCurve: 'P-256'}).publicKey.export({format: 'jwk'}), has: 'k', allowed: 'now'}];
  one.storage.writeText('phone-link.sealed', one.storage.seal(JSON.stringify({phones, key: null, past: [], taken: {}, n: 0, owed: [], all: false})));
  const app = createPhoneLink({storage: one.storage, lists: async () => null, call: async (_, route) => { if (route.includes('phones?id=')) return {ok: true}; throw new Error('the install key'); }, account: async (_, route, options) => { asked.push(options.body); return answers.shift(); }, twin: () => false, hasKey: () => true});
  return {app, asked};
}
const due = one => storeAsk.due(one.storage, [{id: PHONE}], {state: async () => ({open: true, agreed: true})});

test('a yes that does not get through is kept, sent after a later round, and not asked again', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const one = computer(), {app, asked} = linkFor(one, [{ok: false, status: 401, error: 'signed out'}, {ok: false, status: 503, error: 'later'}, {ok: true}]);
    assert.deepEqual(await app.storeAccess(PHONE, true), {ok: true, waiting: true});
    assert.equal(await due(one), null);
    assert.deepEqual(await app.sendWaiting(), {sent: 0});
    assert.deepEqual(await app.sendWaiting(), {sent: 1});
    assert.deepEqual(asked, Array(3).fill({id: PHONE, allow: true}), 'no store id: the move made another store');
    assert.equal(storeAsk.reads(one.storage, PHONE), true);
    const two = computer(), refused = linkFor(two, [{ok: false, status: 409, error: 'not connected'}]);
    assert.deepEqual(await refused.app.storeAccess(PHONE, true), {ok: false, error: 'not connected'});
    assert.deepEqual([await due(two), storeAsk.waiting(two.storage)], [null, []]);
    const lost = {ok: false, status: 0, error: ''}, three = computer(), back = linkFor(three, [lost, lost, lost, {ok: true}]);
    await back.app.storeAccess(PHONE, true);
    assert.equal((await back.app.storeAccess(PHONE, false)).ok, false);
    assert.deepEqual([storeAsk.waiting(three.storage), back.app.view().phones[0].leaving], [[], true], 'the kept yes is gone, and the no is shown as not done');
    await back.app.sendWaiting();
    await back.app.sendWaiting();
    assert.deepEqual(back.asked.map(body => body.allow), [true, false, false, false], 'only the no is sent again, never the yes');
    assert.deepEqual([storeAsk.leaving(three.storage), storeAsk.reads(three.storage, PHONE)], [[], false]);
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('after Move back the old store id is forgotten and an Allow waits for the first round', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const one = computer({store: 'notion'}), {app, asked} = linkFor(one, []);
    one.storage.writeText(STATE_FILE, JSON.stringify({yes: 'now', moved_home: true, sent: {}, pending: [], braked: {}}));
    assert.deepEqual(await app.storeAccess(PHONE, true), {ok: true, waiting: true});
    assert.deepEqual([asked.length, one.storage.settings().storeId, one.storage.settings().storeCopiedAt], [0, '', null]);
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('a phone disconnected while its yes waits is taken off the waiting list, and nothing is sent for it', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const one = computer(), {app, asked} = linkFor(one, [{ok: false, status: 503, error: 'later'}]);
    assert.deepEqual(await app.storeAccess(PHONE, true), {ok: true, waiting: true});
    await app.disconnect(PHONE);
    assert.deepEqual([storeAsk.waiting(one.storage), await app.sendWaiting(), asked.length], [[], {sent: 0}, 1]);
    storeAsk.setWaiting(one.storage, 'gone-another-way');
    await app.sendWaiting();
    assert.deepEqual([storeAsk.waiting(one.storage), asked.length], [[], 1]);
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('moved with no kept state: the old id is not sent to the new store; signed out, turning reading off still goes', async () => {
  const one = computer(), sent = [];
  await pushStore(one.storage, {tables: TABLES, lists: LISTS, made: '2027-01-02T10:00:00Z', ask: async () => ({open: true, agreed: true}),
    post: async ops => { sent.push(one.storage.settings().storeId); return {ok: true, store: 'the-new-one', results: ops.map(op => ({opId: op.opId, status: 'ok', rev: 1}))}; }});
  assert.deepEqual([sent[0], one.storage.settings().storeId], ['', 'the-new-one']);
  const keyed = [], app = createPhoneLink({storage: one.storage, lists: async () => null, call: async (_, route, {body}) => { keyed.push(body); return {ok: true}; },
    account: async () => ({ok: false, status: 401, error: 'signed out'}), twin: () => false, hasKey: () => true});
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    one.storage.writeText('phone-link.sealed', one.storage.seal(JSON.stringify({phones: [{id: PHONE}], key: null, past: [], taken: {}, n: 0, owed: [], all: false})));
    assert.deepEqual(await app.storeAccess(PHONE, false), {ok: true});
    assert.deepEqual(keyed, [{id: PHONE, allow: false}]);
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('what is kept for our site is also tried every five minutes, with no good round', async () => {
  const did = [], timers = [], link = {settle: async () => did.push('settle'), sync: async () => did.push('sync'), sendWaiting: async () => did.push('kept'), view: () => ({phones: []})};
  registerPhoneHandlers({ipcMain: {handle() {}}, link, setTimer: job => { timers.push(job); return {}; }});
  await new Promise(done => setImmediate(done));
  timers[0]();
  await new Promise(done => setImmediate(done));
  assert.deepEqual(did, ['settle', 'sync', 'kept', 'settle', 'sync', 'kept']);
});

test('a kept "Turn off" is tried after every round, also while the account stays full', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const lost = {ok: false, status: 0, error: ''}, one = computer(), {app, asked} = linkFor(one, [lost, lost, {ok: true}]);
    assert.equal((await app.storeAccess(PHONE, false)).ok, false);
    let sent;
    const run = createStoreRun(one.storage, {env: {JOBADABRA_SERVER_STORE: '1'}, log: () => {}, lists: async () => null, ended: () => { sent = app.sendWaiting(); },
      parts: {agreed: () => true, readTables: async () => TABLES, readLinks: async () => ({}), pushStore: async () => ({ok: false, reason: 'full'})}});
    for (let round = 0; round < 2; round++) { await run.run(); await sent; }
    assert.deepEqual([asked.length, storeAsk.leaving(one.storage)], [3, []], 'tried after each full round until our site took it');
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('a yes kept from before the move is never sent: it was to other words, so the question comes again; a kept "Turn off" stays', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const one = computer({store: 'notion'}), {app, asked} = linkFor(one, [{ok: false, status: 0, error: ''}]);
    storeAsk.setWaiting(one.storage, PHONE);   // pressed under the words about a copy
    storeAsk.setLeaving(one.storage, 'another-phone');
    one.storage.saveSettings({store: 'server', storeCopiedAt: null});   // the move, before the first round from there
    await app.sendWaiting();
    assert.deepEqual(asked.map(body => body.allow), [false], 'only the "no" goes');
    assert.deepEqual([storeAsk.waiting(one.storage), storeAsk.leaving(one.storage), storeAsk.reads(one.storage, PHONE)], [[], ['another-phone'], false]);
    assert.deepEqual(await due(one), {question: 'phone', id: PHONE});
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('the new question shown before the first round: the older yes is gone already; Allow sends one yes, closing the question sends none', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    for (const answered of [true, false]) {
      const one = computer({store: 'notion'}), {app, asked} = linkFor(one, [{ok: true}]);
      storeAsk.setWaiting(one.storage, PHONE);   // pressed under the words about a copy
      one.storage.saveSettings({store: 'server'});
      storeAsk.shown(one.storage, {question: 'phone', id: PHONE});   // the window asks, and the person is still reading
      await app.sendWaiting();
      assert.deepEqual([asked.length, storeAsk.waiting(one.storage), storeAsk.reads(one.storage, PHONE)], [0, [], false]);
      if (answered) await app.storeAccess(PHONE, true);
      await app.sendWaiting();
      assert.deepEqual(asked.map(body => body.allow), answered ? [true] : []);
    }
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});

test('a phone that disconnected itself takes its kept "Turn off" with it: our site no longer has it, so it is not asked for ever', async () => {
  const before = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    const one = computer(), asked = [];
    one.storage.writeText('phone-link.sealed', one.storage.seal(JSON.stringify({phones: [{id: PHONE}], key: null, past: [], taken: {}, n: 0, owed: [], all: false, used: true})));
    const app = createPhoneLink({storage: one.storage, lists: async () => null, twin: () => false, hasKey: () => true, call: async () => ({ok: true, phones: []}),
      account: async (_, route, {body}) => { asked.push(body); return {ok: false, status: 404, error: ''}; }});
    await app.storeAccess(PHONE, false);
    await app.settle();
    await app.sendWaiting();
    assert.deepEqual([storeAsk.leaving(one.storage), app.view().phones, asked.length], [[], [], 1]);
  } finally { if (before === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = before; }
});
