// Journey: a lost computer, its weekly backup opened on a new one (31 Dec 2026): the backup holds none of the old computer's own keys, the new one gets its own AI key, and Focus says Always on has to be turned on again (lib/own-install.js).
// Why the key matters: the site gives a number its key once, so a new computer that went on under the old number without its key would have no Built-in AI. Loaded by unit/main/journeys.test.js.
import {askAfterImport} from '../lib/hosted-search.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

test('scenario: the weekly backup of a lost computer opened on a new one: it is its own computer, with an AI key, and says what to turn on', async t => {
  const {createStorage} = await import('../lib/storage.js'), {ensureTrialKey} = await import('../lib/ai-free.js'), {ownInstall} = await import('../lib/own-install.js');
  const archive = await import('../lib/archive.js'), reset = await import('../lib/reset.js'), backup = await import('../lib/backup.js'), {leftToReconnect} = await import('../renderer/after-import-model.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-lost-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const sealed = who => ({encrypt: value => Buffer.from(`${who}:${value}`).toString('base64'),
    decrypt: value => { const text = Buffer.from(value, 'base64').toString(); if (!text.startsWith(`${who}:`)) throw new Error('sealed elsewhere'); return text.slice(who.length + 1); }});
  const given = new Set(), fetcher = async (_url, {body}) => {   // the site: one key per number
    const {install} = JSON.parse(body);
    if (given.has(install)) return new Response('{"error": "used"}', {status: 429});
    given.add(install);
    return new Response(JSON.stringify({token: `key-of-${install}`}));
  };
  const lost = createStorage(path.join(root, 'lost'), sealed('lost'));
  lost.saveSettings({setupDone: true, telemetryId: 'lost-number', hostedSearch: {on: true, email: 'someone@example.com', after: 9}});
  await ensureTrialKey(lost, fetcher);
  assert.equal(lost.secret('JOBADABRA_TRIAL_KEY'), 'JPF1.lost-number.key-of-lost-number');
  const {file} = await backup.run(lost, {target: path.join(root, 'backups'), log: () => {}});
  const opened = path.join(root, 'opened');
  fs.mkdirSync(opened);
  await archive.unpack(file, opened);
  for (const name of fs.readdirSync(opened, {recursive: true}).filter(name => fs.statSync(path.join(opened, name)).isFile())) assert.ok(!fs.readFileSync(path.join(opened, name), 'utf8').includes('key-of-lost-number'), `${name} holds a key of the lost computer`);

  const fresh = createStorage(path.join(root, 'fresh'), sealed('fresh'));
  fresh.saveSettings({telemetryId: 'fresh-number'});
  await reset.stageImport(fresh.dir, file, {own: ownInstall(fresh)});
  assert.equal(reset.applyPending(fresh.dir).imported, true);
  const next = createStorage(fresh.dir, sealed('fresh'));
  reset.adoptImported(next);
  await ensureTrialKey(next, fetcher);
  assert.equal(next.secret('JOBADABRA_TRIAL_KEY'), 'JPF1.fresh-number.key-of-fresh-number');
  assert.equal(next.settings().setupDone, true, 'the person\'s own data is back');
  assert.ok(leftToReconnect({settings: next.settings(), hasCv: true, aiWorks: true}).includes('always'));
});

// Why (31 Dec 2026, second reading of #5547): a backup made while a delete was owed brought it back, and the next start deleted today's server data unasked.
test('scenario: reset, then a backup from before Always on was turned on again: while our site is silent nothing is said, sent or deleted; its answer decides', async t => {
  const {registerHostedHandlers} = await import('../lib/hosted-handlers.js'), {settle} = await import('../lib/phone-telegram.js'), {offerNow} = await import('../lib/quit-always-on.js'), {model} = await import('../renderer/hosted-words.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ask-')), handles = new Map(), calls = [], told = [], settled = async () => { for (let n = 0; n < 40; n++) await new Promise(done => setImmediate(done)); };
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = {hostedSearch: {on: false, deleteOwed: false, email: 'alex@example.com', ask: {owed: true}}, phoneTelegram: {agreed: 1}};   // as settleInstall leaves it
  const storage = {dir, path: (...parts) => path.join(dir, ...parts), settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'JOBADABRA_TRIAL_KEY' ? `JPF1.back-0001.${'a'.repeat(32)}` : ''), setSecret: () => {}, secretsPresent: () => ({}), readText: () => '', writeText: () => {}};
  let silent = true;
  t.mock.method(globalThis, 'fetch', async (url, {method = 'GET'} = {}) => {
    calls.push(`${method} ${new URL(url).pathname}`);
    if (silent) throw new Error('offline');
    return Response.json({ok: true, schedule: {state: 'on'}, matches: []});
  });
  registerHostedHandlers({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: (name, run) => handles.set(name, run)}, powerMonitor: null, storage, toWindow: name => told.push(name)});
  const now = await handles.get('hostedState')({}), card = model(now, null, new Date('2026-12-31T10:00:00Z'), now.shared);
  await settle(storage);
  assert.deepEqual([now.unsure, now.available, card.pill, card.button, card.off, card.line], [true, false, null, null, false, 'Could not reach Jobadabra. Check your connection and try again.']);
  assert.deepEqual([await handles.get('hostedMoment')({}), (await offerNow(storage)).kind, calls.filter(call => !call.startsWith('GET'))], [null, '', []], 'nothing offered, sent or deleted');
  silent = false;
  const then = await handles.get('hostedState')({});
  await settled();
  assert.deepEqual([then.unsure, then.on, kept.hostedSearch.deleteOwed, told.includes('hostedArrived'), calls.some(call => call.startsWith('DELETE'))], [undefined, true, false, true, false]);
});

test('scenario: the same, and the person deletes before our site answered: that delete is theirs, and stays owed until it is done', async () => {
  const {askAfterImport, deleteData, turnOff} = await import('../lib/hosted-search.js');
  for (const press of [turnOff, deleteData]) {
    const kept = {hostedSearch: {on: false, email: 'alex@example.com', ask: {owed: false}}}, calls = [];
    const storage = {settings: () => structuredClone(kept), saveSettings: patch => Object.assign(kept, structuredClone(patch)), secret: name => (name === 'JOBADABRA_TRIAL_KEY' ? `JPF1.back-0001.${'a'.repeat(32)}` : '')};
    const down = {fetcher: async (url, {method}) => { calls.push(method); return Response.json({ok: false, error: 'later'}, {status: 503}); }};
    assert.equal((await press(storage, down)).ok, false);
    assert.deepEqual([calls, kept.hostedSearch.deleteOwed], [['DELETE'], true]);
    assert.equal(await askAfterImport(storage, {fetcher: async () => assert.fail('nothing left to ask')}), true);
    assert.equal(kept.hostedSearch.deleteOwed, true);
  }
});

// Why (31 Dec 2026, Coordinator's reading of #5547): the file's yes to our servers counted on a computer whose person never gave it there, so a CV would have left it; and it wrote over a no our site had not confirmed.
test('scenario: a file with a yes to our servers opened on another computer: with no answer there it is asked, its own no stays and is told', async t => {
  const {createStorage} = await import('../lib/storage.js'), {ownInstall} = await import('../lib/own-install.js'), reset = await import('../lib/reset.js');
  const {cloudYes} = await import('../lib/cloud-consent.js'), {askFirst, repeatNo} = await import('../lib/cloud-consent-site.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-yes-')), yes = {version: 1, at: '2026-12-01T10:00:00Z'}, no = {version: 1, no: '2026-12-30T10:00:00Z', owed: true};
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
  const first = createStorage(path.join(root, 'first'), plain), file = path.join(root, 'export.tar.gz');
  first.saveSettings({setupDone: true, telemetryId: 'first-number', cloudConsent: yes, heldCopy: {version: 1, answer: 'yes'}});
  await reset.exportTo(first.dir, file, {realSeal: false});
  for (const [name, mine, asks, tells] of [['never-asked', undefined, 1, []], ['said-no', no, 1, ['DELETE /api/ready/consent']], ['said-yes', yes, 0, []]]) {
    const here = createStorage(path.join(root, name), plain), calls = [];
    here.saveSettings({telemetryId: `${name}-number`, license: {key: `JP1.${name}.key`}, alwaysOnGmail: {on: false}, ...(mine ? {cloudConsent: mine} : {})});
    here.setSecret('JOBADABRA_TRIAL_KEY', `JPF1.${name}-number.${'a'.repeat(32)}`);
    await reset.stageImport(here.dir, file, {own: ownInstall(here)});
    assert.equal(reset.applyPending(here.dir).imported, true);
    const next = createStorage(here.dir, plain), site = {fetcher: async (url, {method = 'GET'} = {}) => { calls.push(`${method} ${new URL(url).pathname}`); return Response.json({ok: true, open: true, version: 1}); }};
    reset.adoptImported(next);
    assert.deepEqual([next.settings().telemetryId, next.settings().setupDone, cloudYes(next), next.settings().heldCopy], [`${name}-number`, true, name === 'said-yes', undefined], name);
    assert.equal(next.settings().license?.key, `JP1.${name}.key`, 'a paid computer stays paid: the file brings no Pro key');
    assert.deepEqual(next.settings().alwaysOnGmail, {on: false}, 'Gmail switched off for our servers stays off');
    assert.equal((await askFirst(next, site)).version, asks, `${name}: the question before Always on turns on`);
    await repeatNo(next, site);
    assert.deepEqual(calls.filter(call => !call.startsWith('GET')), tells, name);
  }
});

test('after an import, a page with no schedule in it is no answer: nothing is called off, no delete goes, and it is asked again', async () => {
  const kept = {siteTokens: {}, hostedSearch: {on: false, email: 'alex@example.com', ask: {owed: true}}}, key = `JPF1.install-0001.${'a'.repeat(32)}`;
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: name => (name === 'ANTHROPIC_API_KEY' ? key : ''), setSecret: () => {}};
  const answers = [new Response('<html>sign in to the network</html>'), Response.json({ok: true, schedule: null})], fetcher = async () => answers.shift();
  assert.equal(await askAfterImport(storage, {fetcher}), false);
  assert.deepEqual([kept.hostedSearch.ask, kept.hostedSearch.deleteOwed], [{owed: true}, undefined]);
  assert.equal(await askAfterImport(storage, {fetcher}), true);
  assert.deepEqual([kept.hostedSearch.ask, kept.hostedSearch.on, kept.hostedSearch.deleteOwed], [undefined, false, true]);
});

// Why (review note on #5547): an import on the same computer must not turn reading Gmail from our servers back on, when the imported file says off and this computer holds no answer of its own.
test('scenario: a computer that never set the Gmail switch opens its own export that has it off: it stays off', async t => {
  const {createStorage} = await import('../lib/storage.js'), {ownInstall} = await import('../lib/own-install.js'), reset = await import('../lib/reset.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-gmail-off-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const sealed = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
  const storage = createStorage(path.join(root, 'data'), sealed), file = path.join(root, 'export.tar.gz');
  storage.saveSettings({setupDone: true, telemetryId: 'same-number', alwaysOnGmail: {on: false}});
  await reset.exportTo(storage.dir, file, {realSeal: storage.sealIsReal()});
  storage.saveSettings({alwaysOnGmail: undefined});   // as on a computer set up before the switch was kept
  await reset.stageImport(storage.dir, file, {own: ownInstall(storage)});
  assert.equal(reset.applyPending(storage.dir).imported, true);
  const next = createStorage(storage.dir, sealed);
  assert.equal(reset.adoptImported(next), 'same');
  assert.deepEqual(next.settings().alwaysOnGmail, {on: false});
});

test('scenario: a computer set up from a copy of another one is refused by the site, takes its own number and key, and Focus says so (#5516)', async () => {
  const {prove} = await import('../lib/device-proof.js');
  const old = 'JPF1.copied-number.key', settings = {telemetryId: 'copied-number', notifyEmail: 'alex@example.com'}, secrets = {JOBADABRA_TRIAL_KEY: old, ANTHROPIC_API_KEY: old};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; }, unreadableSecrets: () => [],
    keepUnopened: () => {}, readText: () => '', writeText: () => {}, path: name => `/nowhere/${name}`, seal: text => text, sealIsReal: () => true};
  const fetcher = async (url, options = {}) => (new URL(url).pathname === '/api/install-proof' ? Response.json({}, {status: String(options.headers['x-api-key']).includes('copied-number') ? 409 : 200}) : Response.json({ok: true, token: 'own'}));
  await prove(storage, {fetcher, log: () => {}});
  assert.notEqual(settings.telemetryId, 'copied-number');
  assert.deepEqual([settings.ownNumber, settings.deviceProof.state, secrets.ANTHROPIC_API_KEY], [true, 'registered', `JPF1.${settings.telemetryId}.own`]);
});

test('scenario: a refused computer keeps its number while our site holds anything under it, and never takes a second one', async () => {
  const {prove} = await import('../lib/device-proof.js');
  const held = [{hostedSearch: {on: true}}, {hostedSearch: {ask: {owed: false}}}, {cloudConsent: {version: 1}}, {heldCopy: {}}, {phoneTelegram: {owed: true}}, {storeConsent: {yes: true}}, {cloudRuns: {entries: [{}]}}, {store: 'server'}, {ownNumber: false}];
  for (const mark of [...held, 'phone']) {
    const settings = {telemetryId: 'copied-number', ...(mark === 'phone' ? {} : mark)}, secrets = {JOBADABRA_TRIAL_KEY: 'JPF1.copied-number.key'};
    const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch), secret: name => secrets[name] || '', setSecret: (name, value) => { secrets[name] = value; }, unreadableSecrets: () => [],
      keepUnopened: () => {}, readText: () => (mark === 'phone' ? 'sealed list' : ''), writeText: () => {}, path: name => `/nowhere/${name}`, seal: text => text, sealIsReal: () => true};
    const fetcher = async url => (new URL(url).pathname === '/api/install-proof' ? Response.json({}, {status: 409}) : Response.json({ok: true, token: 'own'}));
    await prove(storage, {fetcher, log: () => {}});
    assert.equal(settings.telemetryId, 'copied-number', JSON.stringify(mark));
  }
});
