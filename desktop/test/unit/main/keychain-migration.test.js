// The macOS Keychain item that seals the saved tokens becomes "Jobadabra Safe Storage" and every token survives the move (fake keychain, fake safeStorage; never the real Keychain).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {DATA_NAME, keepLegacyIdentity, LEGACY_NAME, userDataTime} from '../../../lib/app-identity.js';
import {readSafeStorage} from '../../../lib/keychain.js';
import {ASIDE, BACKUP, FALSE_RECORD, MOVE_TRIES, STAY, TRIES_EXPIRE_MS, openV10, osKey, SEALED_IN, sealV10} from '../../../lib/keychain-migration.js';
import {adoptBackupKeys, exported} from '../../../lib/reset.js';
import {createStorage, safeStorageCrypto} from '../../../lib/storage.js';

const OLD = `${LEGACY_NAME} Safe Storage`, NEW = `${DATA_NAME} Safe Storage`;
const TOKENS = {NOTION_TOKEN: 'ntn_owner_token', ANTHROPIC_API_KEY: 'sk-ant-owner', EXTENSION_TOKEN: 'ext-123'};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'keychain-migration-'));
const tick = () => new Promise(resolve => setImmediate(resolve));

// The Keychain: "service|account" -> password. The fake `security` serves it (attributes without a question, `-w` with one); the fake safeStorage reads or makes its item.
const fakeKeychain = () => ({items: new Map(), asked: []});
const keyed = service => `${service}|${service.replace(/ Safe Storage$/, '')} Key`, plain = service => `${service}|${service.replace(/ Safe Storage$/, '')}`;

// Electron as measured on a CI Mac (21 Dec 2026, Electron 44.4.5; integration/app/keychain-name.test.js repeats it): the item's name is the app's name when the main script has LOADED, whatever setName says
// later; its account is "<name> Key"; an item of an older Electron (account "<name>") is copied to the new account and deleted. `ignoreName` models "the name did not take".
function fakeElectron(keychain, {ignoreName = false, failEncryptAt = 0, deny = false, locked = false} = {}) {
  const log = [];
  let ready, item = null, encrypts = 0;
  const app = {name: 'Jobadabra', paths: {}, setName(name) { app.name = name; log.push(`name:${name}`); }, getPath: kind => app.paths[kind], setPath(kind, value) { app.paths[kind] = value; }, whenReady: () => new Promise(resolve => { ready = resolve; })};
  const key = () => {
    assert.ok(item, 'positive control: Electron has fixed the name before anything seals');
    const {items} = keychain;
    if (!items.has(keyed(item))) { items.set(keyed(item), items.get(plain(item)) || crypto.randomBytes(16).toString('base64')); items.delete(plain(item)); }
    return osKey(items.get(keyed(item)));
  };
  const safeStorage = {
    isEncryptionAvailable: () => !locked,
    encryptString: text => { encrypts++; if (failEncryptAt && encrypts === failEncryptAt) throw new Error('keychain went away'); return Buffer.from(sealV10(text, key()), 'base64'); },
    decryptString: buffer => openV10(buffer.toString('base64'), key()),
  };
  const exec = (command, args) => {
    const of = flag => args[args.indexOf(flag) + 1], id = `${of('-s')}|${of('-a')}`;
    if (!keychain.items.has(id)) throw Object.assign(new Error('could not be found'), {status: 44});
    if (!args.includes('-w')) return 'keychain: attributes only\n';
    keychain.asked.push(id);
    if (deny) throw Object.assign(new Error('User canceled the operation'), {status: 128});
    return `${keychain.items.get(id)}\n`;
  };
  return {app, log, safeStorage, exec, loaded() { item = ignoreName ? OLD : `${app.name} Safe Storage`; }, ready: async () => { ready(); await tick(); }, usedItem: () => item, encrypts: () => encrypts};
}

// One copy of the app on the given Mac, as main.js does it: identity, then a pending Reset or Import (`beforeReady`), then the name, then Electron goes on.
async function copyOf(appData, keychain, options, argv) {
  const electron = fakeElectron(keychain, options), messages = [];
  electron.app.paths.appData = appData;
  let again = null, started = false;
  const identity = keepLegacyIdentity({app: electron.app, safeStorage: electron.safeStorage, platform: 'darwin', exec: electron.exec, log: text => messages.push(text), isFirstCopy: () => options.firstCopy !== false, argv, restart: args => { again = args; }});
  identity.ready.then(() => { started = true; });
  options.beforeReady?.(electron.app.getPath('userData'));
  identity.chooseName();
  electron.loaded();
  await electron.ready(); await tick();
  return {...electron, identity, messages, again, started: () => started, dir: electron.app.getPath('userData')};
}
// A start as the person sees it: a copy that ends to start again is followed by the next one. -> the copy that stays, `copies` (how many there were)
async function start(appData, keychain, options = {}) {
  let run = await copyOf(appData, keychain, options, ['/Applications/Jobadabra.app/Contents/MacOS/Jobadabra']), copies = 1;
  const messages = [...run.messages];
  while (run.again) {
    assert.equal(run.started(), false, 'the copy that ends never opens the app');
    assert.ok(++copies < 4, 'the app restarts in a loop');
    run = await copyOf(appData, keychain, {...options, beforeReady: undefined}, ['/Applications/Jobadabra.app/Contents/MacOS/Jobadabra', ...run.again]);
    messages.push(...run.messages);
  }
  assert.equal(run.started(), true);
  return {...run, messages, copies, storage: createStorage(run.dir, safeStorageCrypto(run.identity.sealer))};
}

const secretsOf = dir => JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'));
// What every build before 21 Dec 2026 did: the old name at load, so tokens are sealed under the old item. `falseRecord`: a fresh install of 3 Nov to 21 Dec, whose file says otherwise.
async function seedOldBuild(appData, keychain, tokens = TOKENS, {falseRecord = false, account = 'key'} = {}) {
  const dir = path.join(appData, DATA_NAME), electron = fakeElectron(keychain);
  electron.app.setName(LEGACY_NAME); electron.loaded();
  const storage = createStorage(dir, safeStorageCrypto(electron.safeStorage));
  for (const [name, value] of Object.entries(tokens)) storage.setSecret(name, value);
  if (falseRecord) fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({[FALSE_RECORD]: NEW, ...secretsOf(dir)}));
  if (account === 'plain') { keychain.items.set(plain(OLD), keychain.items.get(keyed(OLD))); keychain.items.delete(keyed(OLD)); }
  return dir;
}
const readAll = (storage, tokens = TOKENS) => Object.fromEntries(Object.keys(tokens).map(name => [name, storage.secret(name)]));

test('known answer: a value sealed by OpenSSL opens with the key made from the Keychain password, and sealing gives the same bytes', () => {
  // Made with python hashlib.pbkdf2_hmac('sha1', pw, b'saltysalt', 1003, 16) and `openssl enc -aes-128-cbc -K <key> -iv 2020…20`, independent of this code.
  const key = osKey('dGVzdC1wYXNzd29yZC0x'), blob = 'djEwrZiIG0Wq/R8tDhiOSOTXiiJM6ozHGLNl3+/c/xNGSE0=';
  assert.equal(key.toString('hex'), '8ad68bd346af3bdc5b3fa95e1e870704');
  assert.equal(openV10(blob, key), 'ntn_known_answer_token');
  assert.equal(sealV10('ntn_known_answer_token', key), blob);
  assert.throws(() => openV10(blob, osKey('another password')));
});

// The owner's Mac, 21 Dec 2026, seen live after each update: the "Job Pilotto Safe Storage" item has the account "… Key", the move asked for the plain account and renamed the app too late (at ready).
test('the update: every token of an install sealed under "Job Pilotto Safe Storage" reads back under "Jobadabra Safe Storage", the old item is untouched', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const oldPassword = keychain.items.get(keyed(OLD)), before = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
  const run = await start(appData, keychain);
  assert.deepEqual(readAll(run.storage), TOKENS);
  assert.equal(run.usedItem(), NEW);
  assert.equal(run.app.name, DATA_NAME);
  assert.deepEqual(keychain.asked, [keyed(OLD)], 'one question');
  assert.equal(run.copies, 1, 'no restart');
  assert.equal(keychain.items.get(keyed(OLD)), oldPassword, 'the old item is kept as it was');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'))[SEALED_IN].item, NEW);
  assert.equal(fs.readFileSync(path.join(dir, 'secrets.before-keychain-move.json'), 'utf8'), before, 'the old file is kept for a release');
  assert.match(run.messages.join('\n'), /moved: 3 of 3 saved values/);
  assert.ok(!run.messages.join('\n').includes('ntn_owner_token'), 'no value in a log');
  // A Mac whose keychain holds only the new item (what the person has once the old one is retired) still reads every token.
  const newOnly = fakeKeychain(); newOnly.items.set(keyed(NEW), keychain.items.get(keyed(NEW)));
  assert.deepEqual(readAll((await start(appData, newOnly)).storage), TOKENS);
  assert.deepEqual(newOnly.asked, []);
});

test('the second start checks every value, removes the backup and asks nothing', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  await seedOldBuild(appData, keychain);
  const first = await start(appData, keychain);
  const text = fs.readFileSync(path.join(first.dir, 'secrets.json'), 'utf8');
  keychain.asked.length = 0;
  const second = await start(appData, keychain);
  assert.deepEqual(readAll(second.storage), TOKENS);
  assert.deepEqual(keychain.asked, []);
  assert.equal(second.encrypts(), 0);
  assert.equal(fs.existsSync(path.join(second.dir, BACKUP)), false);
  assert.match(second.messages.join('\n'), /confirmed: 3 saved values/);
  assert.equal(fs.readFileSync(path.join(second.dir, 'secrets.json'), 'utf8'), text);
});

test('Deny on the question: one restart, the app runs on the old item exactly as before and asks again next start', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const before = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
  const denied = await start(appData, keychain, {deny: true});
  assert.deepEqual(readAll(denied.storage), TOKENS, 'every token still works');
  assert.equal(denied.usedItem(), OLD);
  assert.equal(denied.app.name, DATA_NAME, 'the app still shows Jobadabra');
  assert.equal(denied.copies, 2, 'started again once');
  assert.equal(keychain.asked.length, 1, 'our question came once');
  assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'), before);
  assert.ok(!keychain.items.has(keyed(NEW)), 'no new item was made');
  assert.match(denied.messages.join('\n'), /refused: .*try 1 of 3/);
  const later = await start(appData, keychain);
  assert.deepEqual(readAll(later.storage), TOKENS);
  assert.equal(later.usedItem(), NEW);
});

// Why (17 Dec 2026, owner: "move postponed to the next start (could not be read)" at every start, each a Keychain prompt of up to 2 minutes).
test('three refused reads stop the move: the fourth start asks the Keychain nothing and every token still works', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  await seedOldBuild(appData, keychain);
  for (let at = 1; at <= MOVE_TRIES; at++) {
    const denied = await start(appData, keychain, {deny: true});
    assert.match(denied.messages.join('\n'), new RegExp(`try ${at} of ${MOVE_TRIES}`));
    assert.equal(denied.copies, 2);
  }
  const asked = keychain.asked.length;
  const after = await start(appData, keychain);
  assert.equal(keychain.asked.length, asked, 'no read of the old item after the last try');
  assert.deepEqual(readAll(after.storage), TOKENS);
  assert.equal(after.usedItem(), OLD);
  assert.equal(after.copies, 1, 'the old name from the start, no restart');
  assert.match(after.messages.join('\n'), /is used in this run \(3 of 3 tries\)/);
});

test('the stopped count expires: a week later, or with another app version, the move is asked again', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  for (let at = 1; at <= MOVE_TRIES; at++) await start(appData, keychain, {deny: true});
  const file = path.join(dir, 'keychain-move-tries.json'), kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({...kept, at: new Date(Date.now() - TRIES_EXPIRE_MS - 1000).toISOString()}));   // clock: relative the code reads the real clock; this stamp is one week before it
  const weekLater = await start(appData, keychain);
  assert.equal(weekLater.usedItem(), NEW, 'a week later the move is tried and done');
  assert.deepEqual(readAll(weekLater.storage), TOKENS);
  const other = fakeKeychain(), otherDir = await seedOldBuild(tmp(), other);
  fs.writeFileSync(path.join(otherDir, 'keychain-move-tries.json'), JSON.stringify({tries: MOVE_TRIES, at: new Date().toISOString(), version: '0.0.1'}));   // clock: relative a stamp of now, so only the version differs
  const upgraded = await start(path.dirname(otherDir), other);
  assert.equal(upgraded.usedItem(), NEW, 'a new app version asks again');
});

// A failure after the process left the old item: nothing may be lost, the file is as it was, and the next start finishes the job.
const failures = {
  'a seal throws half way': () => ({options: {failEncryptAt: 2}}),
  'the new file cannot be saved': () => { const real = fs.renameSync; fs.renameSync = (from, to) => { if (String(to).endsWith('secrets.json')) throw Object.assign(new Error('disk full'), {code: 'ENOSPC'}); return real(from, to); }; return {options: {}, undo: () => { fs.renameSync = real; }}; },
  'the name did not take (still the old item)': () => ({options: {ignoreName: true}}),
};
for (const [title, inject] of Object.entries(failures)) {
  test(`${title}: every token stays readable under the old name and the next start moves them`, async () => {
    const appData = tmp(), keychain = fakeKeychain();
    const dir = await seedOldBuild(appData, keychain);
    const before = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
    const failure = inject();
    let failed;
    try { failed = await start(appData, keychain, failure.options); } finally { failure.undo?.(); }
    assert.deepEqual(readAll(failed.storage), TOKENS);
    assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'), before, 'the file is untouched');
    assert.match(failed.messages.join('\n'), /Keychain: failed: /);
    failed.storage.setSecret('OPENAI_API_KEY', 'sk-saved-meanwhile');   // saved in the same run: sealed the old way
    // The build before this change (old name) opens everything, the token saved meanwhile included.
    const oldBuild = fakeElectron(keychain);
    oldBuild.app.setName(LEGACY_NAME); oldBuild.loaded();
    const oldStorage = createStorage(dir, safeStorageCrypto(oldBuild.safeStorage));
    assert.deepEqual(readAll(oldStorage, {...TOKENS, OPENAI_API_KEY: ''}), {...TOKENS, OPENAI_API_KEY: 'sk-saved-meanwhile'});
    const next = await start(appData, keychain);
    assert.deepEqual(readAll(next.storage, {...TOKENS, OPENAI_API_KEY: ''}), {...TOKENS, OPENAI_API_KEY: 'sk-saved-meanwhile'});
    assert.equal(next.usedItem(), NEW);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'))[SEALED_IN].item, NEW);
  });
}

test('a fresh install starts on "Jobadabra Safe Storage" and never reads or makes the old item', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const first = await start(appData, keychain);
  assert.equal(userDataTime(first.dir), 0, 'the record alone is not a person\'s data');
  first.storage.setSecret('NOTION_TOKEN', 'ntn_new');
  assert.equal(first.usedItem(), NEW);
  assert.deepEqual([...keychain.items.keys()], [keyed(NEW)]);
  assert.deepEqual(keychain.asked, []);
  const second = await start(appData, keychain);   // its secrets are sealed and carry the record: not mistaken for an old install
  assert.equal(second.storage.secret('NOTION_TOKEN'), 'ntn_new');
  assert.deepEqual(keychain.asked, []);
  assert.equal(userDataTime(second.dir) > 0, true);
});

test('a secrets file that is not JSON is left alone and the app runs as before', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  fs.mkdirSync(path.join(appData, DATA_NAME), {recursive: true});
  fs.writeFileSync(path.join(appData, DATA_NAME, 'secrets.json'), '{broken');
  const run = await start(appData, keychain);
  assert.equal(run.usedItem(), OLD, 'the old name, as before');
  assert.equal(fs.readFileSync(path.join(appData, DATA_NAME, 'secrets.json'), 'utf8'), '{broken');
  assert.deepEqual(keychain.asked, []);
});

test('Windows and Linux have no named item to move: no read, no record, the earlier sequence', async () => {
  for (const platform of ['win32', 'linux']) {
    const appData = tmp(), keychain = fakeKeychain(), electron = fakeElectron(keychain);
    electron.app.paths.appData = appData;
    const {sealer, chooseName} = keepLegacyIdentity({app: electron.app, safeStorage: electron.safeStorage, platform, exec: electron.exec});
    assert.equal(sealer, electron.safeStorage);
    chooseName(); electron.loaded();
    await electron.ready();
    assert.deepEqual(electron.log, [`name:${LEGACY_NAME}`, `name:${DATA_NAME}`]);
    assert.deepEqual(keychain.asked, []);
    assert.equal(fs.existsSync(path.join(appData, DATA_NAME, 'secrets.json')), false);
  }
});

// Review of 3 Nov 2026 (data loss): the plan must be read at ready, after a Reset or Import that ran between load and ready.
test('a Reset between load and ready: nothing old is written back, the new folder starts on the new item and keeps the tokens saved next', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const reset = await start(appData, keychain, {beforeReady: folder => fs.rmSync(path.join(folder, 'secrets.json'))});   // not yet moved, then a Reset
  assert.deepEqual(keychain.asked, [], 'no read of the old item for an empty folder');
  assert.equal(fs.existsSync(path.join(dir, 'secrets.before-keychain-move.json')), false);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'))), [SEALED_IN]);
  reset.storage.setSecret('NOTION_TOKEN', 'ntn_after_reset');
  const next = await start(appData, keychain);
  assert.equal(next.storage.secret('NOTION_TOKEN'), 'ntn_after_reset');
  assert.deepEqual(keychain.asked, []);
});

test('a Reset of an install already moved: the next tokens are recorded as sealed by the new item, so the next start does not go back to the old one', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  await seedOldBuild(appData, keychain);
  await start(appData, keychain);
  keychain.asked.length = 0;
  const reset = await start(appData, keychain, {beforeReady: folder => fs.rmSync(path.join(folder, 'secrets.json'))});
  reset.storage.setSecret('NOTION_TOKEN', 'ntn_again');
  const next = await start(appData, keychain);
  assert.equal(next.storage.secret('NOTION_TOKEN'), 'ntn_again');
  assert.equal(next.usedItem(), NEW);
  assert.deepEqual(keychain.asked, []);
});

test('an Import of an export sealed under the old item into a moved install is moved too', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const oldFile = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
  await start(appData, keychain);
  keychain.asked.length = 0;
  const imported = await start(appData, keychain, {beforeReady: folder => fs.writeFileSync(path.join(folder, 'secrets.json'), oldFile)});
  assert.deepEqual(readAll(imported.storage), TOKENS);
  assert.deepEqual(keychain.asked, [keyed(OLD)]);
});

test('a second copy of the app does not read the old item or touch the file', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const before = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
  await start(appData, keychain, {firstCopy: false});
  assert.deepEqual(keychain.asked, []);
  assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'), before);
});

test('Chromium\'s empty-password fallback value opens; one value that opens with no key is left as it was and the others move', async () => {
  const empty = Buffer.from('d0d0ec9c7d77d43ac54187fa4818d17f', 'hex');
  assert.equal(openV10(sealV10('sealed-without-a-password', empty), osKey('whatever')), 'sealed-without-a-password');
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  const file = path.join(dir, 'secrets.json'), all = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({...all, GITHUB_TOKEN: 'djEwbm90LWEtcmVhbC12YWx1ZQ=='}));   // sealed on another computer: opens nowhere
  const run = await start(appData, keychain);
  assert.deepEqual(readAll(run.storage), TOKENS);
  assert.equal(run.storage.secret('GITHUB_TOKEN'), '', 'unreadable before, unreadable after');
  assert.match(run.messages.join('\n'), /moved: 3 of 4 saved values/);
});

test('an export leaves the old-format backup out, and a backup holding only the record has no keys to adopt', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  await start(appData, keychain);
  assert.ok(fs.existsSync(path.join(dir, 'secrets.before-keychain-move.json')));
  assert.equal(exported(dir).includes('secrets.before-keychain-move.json'), false);
  assert.equal(exported(dir).includes('secrets.json'), true);
  const run = await start(appData, keychain);
  const mine = JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8')), notion = mine.NOTION_TOKEN;
  delete mine.NOTION_TOKEN;
  fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify(mine));   // the person lost this key (a Reset), a backup has it
  const parent = path.dirname(dir), profile = {notionIds: {NOTION_PROFILE_PAGE_ID: 'p1'}};
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(profile));
  for (const [name, secrets] of [['(backup 2026-11-01 10.00)', {NOTION_TOKEN: notion}], ['(backup 2026-11-02 10.00)', {[SEALED_IN]: {item: NEW, unread: []}}]]) {
    const backup = path.join(parent, `${DATA_NAME} ${name}`);
    fs.mkdirSync(backup); fs.writeFileSync(path.join(backup, 'settings.json'), JSON.stringify(profile)); fs.writeFileSync(path.join(backup, 'secrets.json'), JSON.stringify(secrets));
  }
  const adopted = adoptBackupKeys(run.storage);
  assert.match(adopted.from, /2026-11-01 10\.00\)$/, 'the newer record-only backup does not hide the older one with keys');
  assert.equal(run.storage.secret('NOTION_TOKEN'), TOKENS.NOTION_TOKEN);
});

// Guard: safety — the one read of a real Keychain item (the old Safe Storage password) must stay out of a test run and the twin (desktop/test/guards/safety/keychain.test.js: every call goes through lib/keychain.js).
test('an isolated run or a test never reads the real item', () => {
  const spy = () => { throw new Error('exec must not be reached'); }, none = {password: null, state: 'refused'};
  for (const [env, platform] of [[{JOBADABRA_E2E: '1'}, 'darwin'], [{JOBADABRA_TWIN: '1'}, 'darwin'], [{}, 'win32']]) assert.deepEqual(readSafeStorage(OLD, [LEGACY_NAME], {env, exec: spy, platform}), none);
  assert.throws(() => readSafeStorage(OLD, [LEGACY_NAME], {env: {NODE_TEST_CONTEXT: 'child'}, platform: 'darwin'}), /real Keychain/);
});

// Gitar on #3096: the live-test twin runs on a CLONE of the real folder (JOBADABRA_USER_DATA); a clone of a moved folder opens with the item that sealed it.
test('a test or twin folder cloned from a moved install opens with the new item; a fresh one keeps the old name', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const real = await seedOldBuild(appData, keychain);
  await start(appData, keychain);   // the real install moves
  for (const [folderOf, item] of [[() => { const clone = tmp(); fs.copyFileSync(path.join(real, 'secrets.json'), path.join(clone, 'secrets.json')); return clone; }, NEW], [tmp, OLD]]) {
    const dir = folderOf(), electron = fakeElectron(keychain);
    electron.app.paths.userData = dir;
    keepLegacyIdentity({app: electron.app, safeStorage: electron.safeStorage, userDataOverride: dir, platform: 'darwin', exec: electron.exec}).chooseName(); electron.loaded();
    await electron.ready();
    assert.equal(electron.usedItem(), item);
    if (item === NEW) assert.deepEqual(readAll(createStorage(dir, safeStorageCrypto(electron.safeStorage))), TOKENS);
  }
  assert.deepEqual(keychain.asked, [keyed(OLD)], 'only the real install\'s move read the old item');
});

test('an item of an older Electron, whose account is the plain app name, is moved too', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  await seedOldBuild(appData, keychain, TOKENS, {account: 'plain'});
  const run = await start(appData, keychain);
  assert.deepEqual(readAll(run.storage), TOKENS);
  assert.equal(run.usedItem(), NEW);
  assert.deepEqual(keychain.asked, [plain(OLD)], 'one question, for the account that exists');
});

// The most dangerous case (coordinator 27, 21 Dec 2026): a Mac set up since 3 Nov says "sealed by Jobadabra Safe Storage" while every value is under the old item. Believing it would lose them all.
test('a newer install with the false record: every token survives the update, the first start and the second start', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain, TOKENS, {falseRecord: true});
  assert.equal(secretsOf(dir)[FALSE_RECORD], NEW, 'positive control: the file makes the false claim');
  assert.deepEqual([...keychain.items.keys()], [keyed(OLD)], 'positive control: only the old item exists');
  const first = await start(appData, keychain);
  assert.deepEqual(readAll(first.storage), TOKENS);
  assert.equal(FALSE_RECORD in secretsOf(dir), false, 'the false record is gone');
  const second = await start(appData, keychain);
  assert.deepEqual(readAll(second.storage), TOKENS);
  assert.equal(second.usedItem(), NEW);
  assert.equal(keychain.asked.length, 1);
  const refused = tmp(), other = fakeKeychain();   // the same install, and the person says no
  await seedOldBuild(refused, other, TOKENS, {falseRecord: true});
  assert.deepEqual(readAll((await start(refused, other, {deny: true})).storage), TOKENS);
  assert.deepEqual(readAll((await start(refused, other)).storage), TOKENS);
});

// A crash or a quit between any two steps: the folder as it was before and after every write, rename and delete of the move, each given to a new start.
test('the app killed at any step of the move or of the check after it: the next starts still open every token', async () => {
  const appData = tmp(), keychain = fakeKeychain(), shots = [];
  const dir = await seedOldBuild(appData, keychain, TOKENS, {falseRecord: true});
  const shoot = step => { const copy = tmp(); fs.cpSync(dir, path.join(copy, DATA_NAME), {recursive: true}); shots.push({step, copy, items: new Map(keychain.items)}); };
  const real = {openSync: fs.openSync, renameSync: fs.renameSync, rmSync: fs.rmSync};
  try {
    for (const name of Object.keys(real)) fs[name] = (...args) => {
      if (!String(args[0]).startsWith(dir)) return real[name](...args);
      const step = `${name} ${path.basename(String(args[0])).replace(/\.\d+-\d+/, '')}`;
      shoot(`before ${step}`); const out = real[name](...args); shoot(`after ${step}`); return out;
    };
    await start(appData, keychain); await start(appData, keychain);
  } finally { Object.assign(fs, real); }
  assert.ok(shots.length >= 10 && shots.some(shot => fs.existsSync(path.join(shot.copy, DATA_NAME, BACKUP)) && shot.step.includes('secrets.json')), 'positive control: the steps were caught');
  for (const {step, copy, items} of shots) {
    const mac = {items: new Map(items), asked: []};
    for (const round of ['first', 'second', 'third']) assert.deepEqual(readAll((await start(copy, mac)).storage), TOKENS, `killed ${step}: the ${round} start after it`);
    assert.equal(secretsOf(path.join(copy, DATA_NAME))[SEALED_IN].item, NEW, `killed ${step}: moved in the end`);
  }
});

test('after the move no value opens any more (the new item is gone): the old file comes back by itself, once, and the app goes on', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  await start(appData, keychain);
  keychain.items.set(keyed(NEW), crypto.randomBytes(16).toString('base64')); keychain.asked.length = 0;
  const back = await start(appData, keychain);
  assert.deepEqual(readAll(back.storage), TOKENS);
  assert.equal(back.usedItem(), OLD); assert.equal(back.copies, 2);
  assert.match(back.messages.join('\n'), /Keychain: restored: /);
  assert.ok(fs.existsSync(path.join(dir, ASIDE)), 'what the move wrote is kept beside it');
  const next = await start(appData, keychain);
  assert.deepEqual(readAll(next.storage), TOKENS);
  assert.equal(next.copies, 1, 'no loop: the move is not tried again in this version');
  assert.deepEqual(keychain.asked, []);
});

test('after the move one value is damaged: it is taken from the old file again, the others and a token saved since stay', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  (await start(appData, keychain)).storage.setSecret('OPENAI_API_KEY', 'sk-saved-since');
  fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({...secretsOf(dir), NOTION_TOKEN: 'djEwbm90LWEtcmVhbC12YWx1ZQ=='}));
  const all = {...TOKENS, OPENAI_API_KEY: 'sk-saved-since'};
  const refused = await start(appData, keychain, {deny: true});
  assert.equal(refused.storage.secret('OPENAI_API_KEY'), 'sk-saved-since'); assert.equal(refused.copies, 1);
  assert.ok(fs.existsSync(path.join(dir, BACKUP)), 'a refusal keeps the old file');
  assert.deepEqual(readAll((await start(appData, keychain)).storage, all), all);
  assert.deepEqual(readAll((await start(appData, keychain)).storage, all), all);
  assert.equal(fs.existsSync(path.join(dir, BACKUP)), false);
});

test('the new item refused at the check after the move: nothing is restored or removed, the next start opens everything', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain);
  await start(appData, keychain);
  const moved = fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8');
  assert.equal((await start(appData, keychain, {locked: true})).copies, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'), moved);
  assert.ok(fs.existsSync(path.join(dir, BACKUP)));
  assert.deepEqual(readAll((await start(appData, keychain)).storage), TOKENS);
});

test('a copy already started to stay on the old item never starts again, whatever fails', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  await seedOldBuild(appData, keychain);
  const run = await copyOf(appData, keychain, {deny: true}, ['jobadabra', STAY]);
  assert.equal(run.again, null); assert.equal(run.started(), true); assert.equal(run.usedItem(), OLD);
  assert.deepEqual(keychain.asked, [], 'and asks nothing of its own');
});

test('a first start whose record could not be written: the token saved then is recognised, not taken for an old one', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const first = await start(appData, keychain);
  first.storage.setSecret('NOTION_TOKEN', 'ntn_new');
  const {[SEALED_IN]: _, ...bare} = secretsOf(first.dir);
  fs.writeFileSync(path.join(first.dir, 'secrets.json'), JSON.stringify(bare));
  const next = await start(appData, keychain);
  assert.equal(next.storage.secret('NOTION_TOKEN'), 'ntn_new'); assert.equal(next.copies, 1);
  assert.equal(secretsOf(first.dir)[SEALED_IN].item, NEW);
});

test('the sign-in kept with a waiting form is moved with the tokens', async () => {
  const appData = tmp(), keychain = fakeKeychain();
  const dir = await seedOldBuild(appData, keychain), folder = path.join(dir, 'kept-forms'), file = path.join(folder, 'form1.json');
  fs.mkdirSync(folder);
  fs.writeFileSync(file, JSON.stringify({version: 1, session: 'form1', sealed: sealV10('[{"name":"sid"}]', osKey(keychain.items.get(keyed(OLD))))}));
  fs.writeFileSync(path.join(folder, 'broken.json'), '{');
  const run = await start(appData, keychain);
  assert.equal(run.storage.unseal(JSON.parse(fs.readFileSync(file, 'utf8')).sealed), '[{"name":"sid"}]');
});
