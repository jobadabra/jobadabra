// Guard: data, safety — an export without keys and the weekly backup leave this computer's own keys out, and an import never makes a computer into another one or leaves it without a way to its AI (lib/own-install.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {ensureTrialKey} from '../../../lib/ai-free.js';
import * as archive from '../../../lib/archive.js';
import * as backup from '../../../lib/backup.js';
import {cloudYes} from '../../../lib/cloud-consent.js';
import {sync as gmailSync} from '../../../lib/hosted-gmail.js';
import * as hosted from '../../../lib/hosted-search.js';
import {OWN_FILE, PHONES_FILE, ownInstall} from '../../../lib/own-install.js';
import * as reset from '../../../lib/reset.js';
import {createStorage, safeStorageCrypto} from '../../../lib/storage.js';
import {installToken} from '../../../lib/install-token.js';
import {channelsOf} from '../../../lib/notify-channel.js';
import {saveOrJoin} from '../../../lib/email-join.js';
import {offerCard} from '../../../renderer/notify-words.js';
import {writerHeaders} from '../../../lib/store-writer.js';

const sealer = (who, real = true) => ({real: () => real, encrypt: value => Buffer.from(`${who}:${value}`).toString('base64'),
  decrypt: sealed => { const text = Buffer.from(sealed, 'base64').toString(); if (!text.startsWith(`${who}:`)) throw new Error('sealed elsewhere'); return text.slice(who.length + 1); }});
const OLD = 'old-computer-number', NEW = 'new-computer-number', PROOF = 'a'.repeat(64), OWN_PROOF = 'b'.repeat(64);
const root = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jp-own-'));
/** A computer that was in use: its number, the site's keys for it, its secret, and what the person was given. */
function used(dir, {who = 'old', number = OLD, email = 'someone@example.com', proof = PROOF} = {}) {
  const storage = createStorage(dir, sealer(who));
  storage.saveSettings({setupDone: true, telemetryId: number, siteTokens: {ai: {install: number, value: `${number}-ai`}, report: {install: number, value: `${number}-report`}}, siteTokenWait: {index: 5},
    reportToken: {install: number, value: `${number}-r`}, recipesToken: {install: number, value: `${number}-c`}, deviceProof: {install: number, state: 'registered', at: 1}, license: {key: 'JP1.given.key', appliedSeen: 7},
    ...(email ? {hostedSearch: {on: true, email, after: 40, copiedAt: 'T'}} : {})});
  storage.setSecret('JOBADABRA_TRIAL_KEY', `JPF1.${number}.${number}-ai`);
  storage.setSecret('DEVICE_SECRET', proof);
  return storage;
}
const packed = async (storage, base, options) => { const file = path.join(base, 'export.tar.gz'); await reset.exportTo(storage.dir, file, {realSeal: storage.sealIsReal(), ...options}); return file; };
const inFile = async (file, base) => { const into = fs.mkdtempSync(path.join(base, 'look-')); await archive.unpack(file, into); return into; };
/** The import as the app does it: staged while it runs, swapped and settled at the next start. `who`: what seals this computer's keys then. */
async function bring(storage, file, {who, own = ownInstall(storage), machine} = {}) {
  await reset.stageImport(storage.dir, file, {own});
  reset.applyPending(storage.dir);
  const next = createStorage(storage.dir, sealer(who));
  const whose = reset.adoptImported(next, machine ? {machine} : {});
  assert.ok(!fs.existsSync(path.join(next.dir, OWN_FILE)));
  return {next, whose, settings: next.settings()};
}

test('without keys, in an export and in the weekly backup, none of this computer\'s own keys are readable; the live settings and the Pro key stay', async () => {
  const base = root(), storage = used(path.join(base, 'data')), before = storage.readText('settings.json');
  const made = await backup.run(storage, {target: path.join(base, 'backups'), log: () => {}});
  const {lastBackupAt: _at, lastBackupFile: _file, ...live} = storage.settings();
  assert.deepEqual(live, JSON.parse(before));
  for (const file of [await packed(storage, base), made.file]) {
    const into = await inFile(file, base);
    for (const name of fs.readdirSync(into, {recursive: true}).filter(name => fs.statSync(path.join(into, name)).isFile())) {
      const text = fs.readFileSync(path.join(into, name), 'utf8');
      for (const secret of [`${OLD}-ai`, `${OLD}-report`, `${OLD}-r"`, `${OLD}-c"`, PROOF]) assert.ok(!text.includes(secret), `${name} holds ${secret}`);
    }
    const settings = JSON.parse(fs.readFileSync(path.join(into, 'settings.json'), 'utf8'));
    assert.deepEqual([settings.telemetryId, settings.setupDone, settings.license], [OLD, true, {key: 'JP1.given.key', appliedSeen: 7}]);
  }
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter(name => name.startsWith('jobadabra-export-') && fs.existsSync(path.join(os.tmpdir(), name, 'settings.json')) && fs.readFileSync(path.join(os.tmpdir(), name, 'settings.json'), 'utf8').includes(OLD)), [], 'no copy is left behind');
});

test('settings that cannot be read are exported as none, and the export still opens', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  storage.writeText('settings.json', '{broken');
  const into = await inFile(await packed(storage, base), base);
  assert.equal(fs.readFileSync(path.join(into, 'settings.json'), 'utf8'), '{}\n');
});

for (const email of ['someone@example.com', '']) test(`a lost computer, its backup on a new one, ${email ? 'with' : 'without'} an account e-mail: the new one is itself and gets its AI key`, async () => {
  const base = root(), file = await packed(used(path.join(base, 'old'), {email}), base);
  const fresh = createStorage(path.join(base, 'new'), sealer('new'));
  fresh.saveSettings({telemetryId: NEW});
  const {next, whose, settings} = await bring(fresh, file, {who: 'new'});
  assert.deepEqual([whose, settings.telemetryId, settings.setupDone, settings.license.key], ['own', NEW, true, 'JP1.given.key']);
  assert.deepEqual([settings.siteTokens, settings.reportToken, settings.recipesToken, settings.deviceProof], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(next.unreadableSecrets(), [], 'a secret of its own can be made');
  if (email) assert.deepEqual([settings.hostedSearch.on, settings.hostedSearch.email, settings.hostedSearch.after, settings.afterImport.always], [false, email, 0, true]);
  else assert.deepEqual([settings.hostedSearch, settings.afterImport.always], [undefined, undefined]);
  const asked = [];
  await ensureTrialKey(next, async (_, {body}) => { asked.push(JSON.parse(body).install); return {ok: true, json: async () => ({token: 'fresh'})}; });
  assert.deepEqual([asked, next.secret('JOBADABRA_TRIAL_KEY')], [[NEW], `JPF1.${NEW}.fresh`], 'never asked for the old number, which has had its key');
});

test('a new computer without a number yet: the file\'s is not taken, one is made as on any new computer', async () => {
  const base = root(), file = await packed(used(path.join(base, 'old')), base);
  const {settings} = await bring(createStorage(path.join(base, 'new'), sealer('new')), file, {who: 'new'});
  assert.equal('telemetryId' in settings, false);
});

test('a computer in use that opens another one\'s backup keeps its own number, keys and Always on', async () => {
  const base = root(), file = await packed(used(path.join(base, 'old')), base), mine = used(path.join(base, 'mine'), {who: 'mine', number: NEW, email: 'me@example.com', proof: OWN_PROOF});
  const {next, whose, settings} = await bring(mine, file, {who: 'mine'});
  assert.deepEqual([whose, settings.telemetryId, settings.siteTokens.ai.value, settings.deviceProof.install], ['own', NEW, `${NEW}-ai`, NEW]);
  assert.deepEqual([next.secret('JOBADABRA_TRIAL_KEY'), next.secret('DEVICE_SECRET')], [`JPF1.${NEW}.${NEW}-ai`, OWN_PROOF]);
  assert.deepEqual([settings.hostedSearch.on, settings.hostedSearch.email, settings.afterImport.always], [true, 'me@example.com', undefined]);
});

// 'other': on Windows what sealed the keys lies in the data folder and does not outlive the swap.
for (const who of ['old', 'other']) test(`the same computer keeps its number and everything the file left out${who === 'other' ? ', also where its sealed keys no longer open (Windows)' : ''}`, async () => {
  const machine = () => 'THIS-MACHINE', base = root(), storage = used(path.join(base, 'data')), was = storage.settings(), writer = writerHeaders(storage, {machine}), file = await packed(storage, base);
  const {next, whose, settings} = await bring(storage, file, {who});
  assert.equal(whose, 'same');
  assert.ok(writer['x-store-writer']);
  assert.deepEqual(writerHeaders(next, {machine}), writer, 'still the same writer of the account\'s copy');
  for (const name of ['telemetryId', 'siteTokens', 'siteTokenWait', 'reportToken', 'recipesToken', 'deviceProof', 'license', 'hostedSearch']) assert.deepEqual(settings[name], was[name], name);
  assert.deepEqual([next.secret('JOBADABRA_TRIAL_KEY'), next.secret('DEVICE_SECRET'), settings.afterImport.always], [`JPF1.${OLD}.${OLD}-ai`, PROOF, undefined]);
});

test('reset, then the export comes back: on a Mac the sealed keys open and the number stays; on Windows they do not, and it goes on as a new computer', async () => {
  for (const [who, number, whose] of [['old', OLD, 'file'], ['windows, sealed anew', NEW, 'own']]) {
    const base = root(), storage = used(path.join(base, 'data')), file = await packed(storage, base);
    reset.request(storage.dir);
    reset.applyPending(storage.dir);
    const empty = createStorage(storage.dir, sealer(who));
    empty.saveSettings({telemetryId: NEW});
    const done = await bring(empty, file, {who});
    assert.deepEqual([done.whose, done.settings.telemetryId], [whose, number], who);
    assert.equal(done.next.secret('DEVICE_SECRET'), whose === 'file' ? PROOF : '');
    assert.deepEqual([done.settings.hostedSearch.on, done.settings.hostedSearch.ask], [false, whose === 'file' ? {owed: false} : undefined], 'where the site still knows this computer it is asked');
  }
});

// Second reading of #5547 (31 Dec 2026): the old file's key stands open in its settings, but its secret opens only where it was made. Taken for the first computer, a second one would be refused by our site.
test('on another computer a file with keys brings its number; an old file without them does not, whatever stands in its settings', async () => {
  const base = root(), old = used(path.join(base, 'old'));
  const keys = {JOBADABRA_TRIAL_KEY: old.secret('JOBADABRA_TRIAL_KEY'), DEVICE_SECRET: PROOF};
  const withKeys = await packed(old, base, {keys});
  const before = path.join(base, 'before.tar.gz');   // as an older version packed it: the settings as they are
  fs.writeFileSync(path.join(old.dir, 'manifest.json'), JSON.stringify({app: 'Jobadabra'}));
  await archive.pack(old.dir, before, {names: ['manifest.json', 'settings.json', 'secrets.json']});
  for (const [file, came] of [[withKeys, true], [before, false]]) {
    const fresh = createStorage(path.join(fs.mkdtempSync(path.join(base, 'new-')), 'data'), sealer('new'));
    fresh.saveSettings({telemetryId: NEW});
    const {next, whose, settings} = await bring(fresh, file, {who: 'new'});
    assert.deepEqual([whose, settings.telemetryId, settings.siteTokens?.ai.value, settings.deviceProof?.install, next.secret('DEVICE_SECRET')], came ? ['file', OLD, `${OLD}-ai`, OLD, PROOF] : ['own', NEW, undefined, undefined, '']);
    assert.deepEqual(next.unreadableSecrets(), [], 'a secret of its own can be made');
  }
});

test('what is handed to the next start is private, never exported, and never taken from a file', async () => {
  const base = root(), storage = used(path.join(base, 'data')), file = await packed(storage, base);
  await reset.stageImport(storage.dir, file, {own: ownInstall(storage)});
  const handed = path.join(`${storage.dir} (import)`, OWN_FILE);
  if (process.platform !== 'win32') assert.equal(fs.statSync(handed).mode & 0o777, 0o600);
  storage.writeText(OWN_FILE, '{"settings": {}}');
  assert.ok(!reset.exported(storage.dir).includes(OWN_FILE));
  fs.writeFileSync(path.join(storage.dir, 'manifest.json'), JSON.stringify({app: 'Jobadabra'}));
  const planted = path.join(base, 'planted.tar.gz');
  await archive.pack(storage.dir, planted, {names: ['manifest.json', 'settings.json', OWN_FILE]});
  await reset.stageImport(storage.dir, planted);
  assert.ok(!fs.existsSync(handed));
});

test('the app ends on the way: before the import was asked for, the next start removes what was handed over; after the swap, the next start still settles it; a cancelled import never wrote it', async () => {
  const base = root(), storage = used(path.join(base, 'data')), file = await packed(storage, base), handed = path.join(`${storage.dir} (import)`, OWN_FILE);
  await reset.stageImport(storage.dir, file, {own: ownInstall(storage)});
  fs.rmSync(path.join(storage.dir, 'reset-pending.json'));   // ended before the mark was written
  assert.ok(fs.existsSync(handed));
  assert.equal(reset.applyPending(storage.dir), null);
  assert.ok(!fs.existsSync(handed));

  await reset.stageImport(storage.dir, file, {own: ownInstall(storage)});
  reset.applyPending(storage.dir);   // swapped, then ended
  assert.equal(reset.applyPending(storage.dir), null);
  const next = createStorage(storage.dir, sealer('old'));
  assert.equal(reset.unsettled(next), true);
  assert.equal(reset.adoptImported(next), 'same');
  assert.deepEqual([reset.unsettled(next), next.settings().siteTokens.ai.value], [false, `${OLD}-ai`]);

  const stop = new AbortController();
  await assert.rejects(reset.stageImport(storage.dir, file, {own: ownInstall(next), signal: stop.signal, onProgress: () => stop.abort()}));
  assert.ok(!fs.existsSync(handed));
});

// Review of #5547 (31 Dec 2026), 1 of 3: Always on turned off here, our site has not confirmed the delete, then a file is opened. Dropped, the data would stay on our servers with nobody told.
test('a delete our site still owes stays owed, whoever\'s file is opened, and this computer\'s own Always on answers win', async () => {
  const base = root(), theirs = await packed(used(path.join(base, 'old')), base), owed = {on: false, skipped: true, email: 'me@example.com', after: 0, deleteOwed: true};
  const mine = used(path.join(base, 'mine'), {who: 'mine', number: NEW});
  mine.saveSettings({hostedSearch: owed});
  const other = await bring(mine, theirs, {who: 'mine'});
  assert.deepEqual([other.whose, other.settings.hostedSearch.deleteOwed, other.settings.hostedSearch.on, other.settings.hostedSearch.email, other.settings.afterImport.always], ['own', true, false, 'me@example.com', undefined]);

  const same = used(path.join(base, 'same')), before = await packed(same, base);   // made while it was still on
  same.saveSettings({hostedSearch: owed});
  const back = await bring(same, before, {who: 'old'});
  assert.deepEqual([back.whose, back.settings.hostedSearch.deleteOwed, back.settings.hostedSearch.on], ['same', true, false]);
});

// 2 of 3: a person on their own AI has the site's key in the settings only. The site gives it once, so the number must come back with it, or not at all.
const ownAi = dir => {
  const storage = used(dir);
  storage.setSecret('JOBADABRA_TRIAL_KEY', '');
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-ant-made-up');
  return storage;
};
const weekly = async (storage, base) => (await backup.run(storage, {target: path.join(base, 'backups'), log: () => {}})).file;
test('on their own AI, reset, then the backup on the same Mac: the number comes back with its key and secret', async () => {
  const base = root(), storage = ownAi(path.join(base, 'data')), file = await weekly(storage, base);
  const text = fs.readFileSync(path.join(await inFile(file, base), 'settings.json'), 'utf8');
  assert.ok(!text.includes(`${OLD}-ai`), 'not readable in the file');
  reset.request(storage.dir);
  reset.applyPending(storage.dir);
  const empty = createStorage(storage.dir, sealer('old'));
  empty.saveSettings({telemetryId: NEW});
  const {next, whose, settings} = await bring(empty, file, {who: 'old'});
  assert.deepEqual([whose, settings.telemetryId, next.secret('DEVICE_SECRET'), settings.hostedSearch.ask, settings.siteTokensSealed], ['file', OLD, PROOF, {owed: false}, undefined]);
  assert.equal(await installToken(next, OLD, 'ai', {base: 'https://site.test', fetcher: async () => assert.fail('the site gives it once')}), `${OLD}-ai`);
});
test('the same file never makes a second computer the first: not where the seal stays shut, and not where it opens on another machine', async () => {
  const base = root(), file = await weekly(ownAi(path.join(base, 'old')), base);
  for (const [who, machine] of [['new', undefined], ['old', () => 'ANOTHER-MACHINE'], ['old', () => '']]) {
    const fresh = createStorage(path.join(fs.mkdtempSync(path.join(base, 'new-')), 'data'), sealer(who));
    fresh.saveSettings({telemetryId: NEW});
    const {next, whose, settings} = await bring(fresh, file, {who, machine});
    assert.deepEqual([whose, settings.telemetryId, settings.siteTokens, settings.siteTokensSealed, next.secret('DEVICE_SECRET')], ['own', NEW, undefined, undefined, '']);
  }
});

// 3 of 3: our site keeps the address for the old number. Kept here, the app took it for saved: typing it again sent nothing, so no code and no mail ever came.
test('told by e-mail, on a new computer: Focus says it, and the same address typed again asks our site, which mails the code', async () => {
  const base = root(), old = used(path.join(base, 'old')), address = 'someone@example.com';
  old.saveSettings({notifyEmail: address, notifyEmailAt: 'T', notifyBy: ['email', 'app'], emailConsent: {at: 'T', wording: 'w'}});
  const fresh = createStorage(path.join(base, 'new'), sealer('new'));
  fresh.saveSettings({telemetryId: NEW});
  const {next, settings} = await bring(fresh, await packed(old, base), {who: 'new'});
  assert.deepEqual([settings.notifyEmail, settings.emailConsent.at, settings.notifyBy, channelsOf(next)], [undefined, 'T', ['email', 'app'], ['app']]);
  assert.equal(offerCard({reached: true, by: channelsOf(next), email: ''}).state, 'none');
  next.setSecret('JOBADABRA_TRIAL_KEY', `JPF1.${NEW}.fresh`);
  const asked = [], site = async (url, {method}) => { asked.push(`${method} ${new URL(url).pathname}`); return Response.json(asked.length === 1 ? {ok: false, error: 'taken'} : {ok: true}); };
  assert.equal((await saveOrJoin(next, {by: ['email', 'app'], email: address}, site)).join, address);
  assert.deepEqual(asked, ['PUT /api/account/email', 'POST /api/account/email/join']);

  const mine = used(path.join(base, 'mine'), {who: 'mine', number: NEW});
  mine.saveSettings({notifyEmail: 'me@example.com', emailConsent: null});
  const kept = (await bring(mine, await packed(old, base), {who: 'mine'})).settings;
  assert.deepEqual([kept.notifyEmail, kept.emailConsent], ['me@example.com', null], 'a computer in use keeps its own address and answer');
});

// Why (31 Dec 2026, a condition on #5547): Linux without a keyring seals with one password everybody knows, so whoever has the file could read what is sealed in it.
test('a seal that is worth nothing takes nothing sealed into a file; after a reset such a computer goes on as a new one', async () => {
  const base = root(), storage = createStorage(path.join(base, 'data'), sealer('everybody', false));
  storage.saveSettings({setupDone: true, telemetryId: OLD, siteTokens: {ai: {install: OLD, value: `${OLD}-ai`}}});
  storage.setSecret('NOTION_TOKEN', 'ntn-made-up');
  storage.setSecret('DEVICE_SECRET', PROOF);
  storage.writeText('phone-link.sealed', storage.seal('the phone'));
  storage.writeText('kept-forms/s1.json', JSON.stringify({version: 1, answers: [{q: 'City', a: 'Lyon'}], sealed: storage.seal('a site sign-in')}));
  storage.writeText('kept-forms/drafts/d1.json', '{"draft": 1}');
  const live = storage.readText('kept-forms/s1.json');
  for (const file of [await weekly(storage, base), await packed(storage, base), await packed(storage, base, {keys: {NOTION_TOKEN: 'ntn-made-up'}}), await packed(storage, base, {realSeal: undefined})]) {
    const into = await inFile(file, base);
    assert.deepEqual(['secrets.json', 'phone-link.sealed'].filter(name => fs.existsSync(path.join(into, name))), []);
    const form = JSON.parse(fs.readFileSync(path.join(into, 'kept-forms/s1.json'), 'utf8'));
    assert.deepEqual([form.sealed, form.answers, fs.existsSync(path.join(into, 'kept-forms/drafts/d1.json'))], ['', [{q: 'City', a: 'Lyon'}], true], 'the answers go, the sign-in stays');
    assert.equal(JSON.parse(fs.readFileSync(path.join(into, 'settings.json'), 'utf8')).siteTokensSealed, undefined);
  }
  assert.equal(storage.readText('kept-forms/s1.json'), live, 'the live form is not touched');
  const file = await packed(storage, base);
  reset.request(storage.dir);
  reset.applyPending(storage.dir);
  const empty = createStorage(storage.dir, sealer('everybody', false));
  empty.saveSettings({telemetryId: NEW});
  assert.deepEqual([(await bring(empty, file, {who: 'everybody'})).whose, empty.settings().setupDone], ['own', true]);
});
test('a real seal keeps its files in the export, and what each system answers is read right', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  storage.writeText('phone-link.sealed', storage.seal('the phone'));
  const into = await inFile(await packed(storage, base), base);
  assert.ok(fs.existsSync(path.join(into, 'secrets.json')) && fs.existsSync(path.join(into, 'phone-link.sealed')));
  const real = (platform, backend, available = true) => safeStorageCrypto({isEncryptionAvailable: () => available, ...(backend === null ? {} : {getSelectedStorageBackend: () => backend})}, platform).real();
  assert.deepEqual([real('darwin', null), real('win32', null), real('linux', 'gnome_libsecret'), real('linux', 'kwallet6')], [true, true, true, true]);
  assert.deepEqual([real('linux', 'basic_text'), real('linux', 'unknown'), real('linux', null), real('linux', 'gnome_libsecret', false), real('darwin', null, false)], [false, false, false, false, false]);
  assert.equal(createStorage(path.join(base, 'odd'), {encrypt: value => value, decrypt: value => value}).sealIsReal(), false, 'a storage that does not say counts as no');
});

// Second reading of #5547 (31 Dec 2026), 1 to 3.
/** The export as a version before this change packed it: the settings and the sealed files as they are. */
const oldFile = async (storage, base) => {
  const file = path.join(base, `old-version-${path.basename(storage.dir)}.tar.gz`);
  fs.writeFileSync(path.join(storage.dir, 'manifest.json'), JSON.stringify({app: 'Jobadabra'}));
  await archive.pack(storage.dir, file, {names: ['manifest.json', ...reset.exported(storage.dir).filter(name => name !== 'manifest.json')]});
  return file;
};
const emptied = (storage, who) => { reset.request(storage.dir); reset.applyPending(storage.dir); const empty = createStorage(storage.dir, sealer(who)); empty.saveSettings({telemetryId: NEW}); return empty; };
test('an old file on their own AI, after a reset on the computer that made it, still brings the number: its secret opens there', async () => {
  const base = root(), storage = ownAi(path.join(base, 'data')), file = await oldFile(storage, base);
  const {next, whose, settings} = await bring(emptied(storage, 'old'), file, {who: 'old'});
  assert.deepEqual([whose, settings.telemetryId, settings.siteTokens.ai.value, next.secret('DEVICE_SECRET')], ['file', OLD, `${OLD}-ai`, PROOF]);
});

test('on the same computer its own answers win whole: what runs at our servers stays on, and a delete long done is not asked again', async () => {
  const on = {on: true, email: 'someone@example.com', after: 90}, yes = {agreed: 1}, base = root();
  for (const [name, inFile_, now] of [['turned on since', {}, {hostedSearch: on, phoneTelegram: yes, cloudConsent: {version: 1}}], ['deleted, then on again', {hostedSearch: {on: false, deleteOwed: true}, phoneTelegram: {owed: true}}, {hostedSearch: on, phoneTelegram: yes}],
    ['nothing here now', {hostedSearch: on, phoneTelegram: yes, cloudConsent: {version: 1}, heldCopy: {answer: 'yes'}}, {}]]) {
    const storage = used(path.join(base, name.replaceAll(' ', '-')), {email: ''});
    storage.saveSettings(inFile_);
    const file = await packed(storage, base), none = {hostedSearch: undefined, phoneTelegram: undefined, cloudConsent: undefined, heldCopy: undefined};
    storage.saveSettings({...none, ...now});
    const {whose, settings} = await bring(storage, file, {who: 'old'});
    assert.equal(whose, 'same');
    assert.deepEqual(Object.fromEntries(Object.keys(none).map(key => [key, settings[key]])), {...none, ...now}, name);
  }
});

test('after a reset the file\'s Always on answer is only a question: nothing is on or owed until our site said so', async () => {
  for (const [name, then, site, now] of [['turned on since', {on: false}, {state: 'on'}, [true, false]], ['paused', {on: true}, {state: 'paused'}, [true, false]], ['turned off since', {on: true, copiedAt: 'T'}, {state: 'off'}, [false, false]],
    ['a delete owed then, on again since', {on: false, deleteOwed: true}, {state: 'on'}, [true, false]], ['a delete owed, still off', {on: false, deleteOwed: true}, null, [false, true]]]) {
    const base = root(), storage = used(path.join(base, 'data')), calls = [];
    storage.saveSettings({hostedSearch: {...then, email: 'someone@example.com'}});
    const file = await packed(storage, base), {next, whose} = await bring(emptied(storage, 'old'), file, {who: 'old'});
    assert.deepEqual([whose, hosted.state(next).on, hosted.state(next).deleteOwed], ['file', false, false], name);
    assert.equal(await hosted.askAfterImport(next, {fetcher: async () => { throw new Error('offline'); }}), false);
    assert.ok(hosted.state(next).ask, 'no answer: still a question');
    assert.equal(await hosted.askAfterImport(next, {fetcher: async (url, {method}) => { calls.push(`${method} ${new URL(url).pathname}`); return Response.json({ok: true, schedule: site}); }}), true);
    assert.deepEqual([hosted.state(next).on, hosted.state(next).deleteOwed, hosted.state(next).ask, calls], [...now, undefined, ['GET /api/hosted/schedule']], name);
  }
});

test('the iPhones this computer allowed stay through an import; a list it cannot open never comes in, and one that came with its number stays', async () => {
  const base = root(), list = who => JSON.stringify({phones: [{id: who}]}), phones = next => { const text = next.readText(PHONES_FILE); return text ? JSON.parse(next.unseal(text)).phones[0].id : ''; };
  const theirs = used(path.join(base, 'old'));
  theirs.writeText(PHONES_FILE, theirs.seal(list('theirs')));
  const file = await packed(theirs, base), mine = used(path.join(base, 'mine'), {who: 'mine', number: NEW});
  mine.writeText(PHONES_FILE, mine.seal(list('mine')));
  assert.equal(phones((await bring(mine, file, {who: 'mine'})).next), 'mine', 'another computer\'s file');
  const fresh = createStorage(path.join(base, 'new'), sealer('new'));
  assert.equal(fs.existsSync((await bring(fresh, file, {who: 'new'})).next.path(PHONES_FILE)), false, 'a new computer: none, so one can be connected');
  theirs.writeText(PHONES_FILE, theirs.seal(list('since')));
  assert.equal(phones((await bring(theirs, file, {who: 'windows, sealed anew'})).next), 'since', 'the same computer: today\'s list, also where the seal changed');
  const again = used(path.join(base, 'again'));
  again.writeText(PHONES_FILE, again.seal(list('back')));
  const kept = await packed(again, base);
  assert.equal(phones((await bring(emptied(again, 'old'), kept, {who: 'old'})).next), 'back', 'after a reset, with its number');
});

// Coordinator's question on #5547 (31 Dec 2026): the file's yes counted on a computer whose person never gave it, so an application would have left it; and it wrote over a no our site had not confirmed.
test('a yes to our servers never comes with another computer\'s file, and this computer\'s own yes or no stays', async () => {
  const base = root(), old = used(path.join(base, 'old')), yes = {version: 1, at: '2026-12-01T10:00:00Z'}, no = {version: 1, no: '2026-12-30T10:00:00Z', owed: true};
  old.saveSettings({cloudConsent: yes, heldCopy: {version: 1, answer: 'yes'}, phoneTelegram: {agreed: 1}});
  const file = await packed(old, base);
  for (const [name, mine] of [['never asked', {}], ['said no, not confirmed yet', {cloudConsent: no}], ['said yes', {cloudConsent: {...yes, at: '2026-12-20T10:00:00Z'}, heldCopy: {version: 1, answer: 'no'}}]]) {
    const here = used(path.join(base, name.replaceAll(/\W/g, '-')), {who: 'mine', number: NEW, email: 'me@example.com'});
    here.saveSettings(mine);
    const {next, whose, settings} = await bring(here, file, {who: 'mine'});
    assert.deepEqual([whose, settings.cloudConsent, settings.heldCopy, settings.phoneTelegram], ['own', mine.cloudConsent, mine.heldCopy, undefined], name);
    assert.equal(cloudYes(next), name === 'said yes', name);
  }
  const again = used(path.join(base, 'same'));
  again.saveSettings({cloudConsent: no});
  const back = await bring(again, file, {who: 'old'});
  assert.deepEqual([back.whose, back.settings.cloudConsent, back.settings.heldCopy], ['same', no, undefined], 'the same computer, as before');
});

// Coordinator's reading of d2df7a38b (31 Dec 2026): a comment had swallowed the line that puts the key back, and no test noticed.
test('another computer\'s file without a Pro key leaves this computer\'s Pro key where it is; one that brings a key is taken, as before', async () => {
  for (const [name, theirs, kept] of [['none in the file', undefined, 'JP1.mine.key'], ['one in the file', {key: 'JP1.file.key'}, 'JP1.file.key']]) {
    const base = root(), old = used(path.join(base, 'old')), here = used(path.join(base, 'here'), {who: 'mine', number: NEW, email: 'me@example.com'});
    old.saveSettings({license: theirs});
    here.saveSettings({license: {key: 'JP1.mine.key'}});
    const {whose, settings} = await bring(here, await packed(old, base), {who: 'mine'});
    assert.deepEqual([whose, settings.license?.key], ['own', kept], name);
  }
});

// Scout's reading of #5547 (31 Dec 2026): Always on stayed as it is here while its Gmail switch came from the file, so a Gmail connection switched off here went to our servers again.
test('reading Gmail from our servers, switched off here, stays off after any import, with a removal our site has not confirmed; another computer\'s no counts too', async () => {
  const off = {on: false, owed: true};
  for (const [name, mine, theirs, who, wanted] of [
    ['same computer, off here', off, undefined, 'old', off], ['same computer, on again here', {on: true}, {on: false}, 'old', {on: true}],
    ['same computer, never set here, off in the file', undefined, {on: false}, 'old', {on: false}],
    ['another, off here', off, {on: true}, 'mine', off], ['another, off in the file', undefined, {on: false}, 'mine', {on: false}], ['another, on in both', {on: true}, {on: true}, 'mine', {on: true}]]) {
    const base = root(), number = who === 'old' ? OLD : NEW, old = used(path.join(base, 'old')), here = used(path.join(base, 'here'), {who, number});
    old.saveSettings({alwaysOnGmail: theirs});
    here.saveSettings({alwaysOnGmail: mine});
    const {next, whose, settings} = await bring(here, await packed(old, base), {who}), asked = [];
    assert.deepEqual([whose, settings.hostedSearch.on, settings.alwaysOnGmail], [who === 'old' ? 'same' : 'own', true, wanted], name);
    await gmailSync(next, {readItem: () => '{"tenant":"t"}', runEngine: async () => ({stdout: '{}'}), call: async (_storage, route, {method}) => { asked.push(`${method} ${route}`); return {ok: true}; }});
    assert.deepEqual(asked, [`${wanted.on ? 'PUT' : 'DELETE'} /api/hosted/gmail`], `${name}: sent only while it is on`);
  }
});

/** The app's own browsers as Chromium keeps them: sign-ins at several depths, and a cache. */
function browsers(storage, mark) {
  for (const file of ['background-browser/profile/Default/Cookies', 'background-browser/profile/Default/Login Data', 'background-browser/profile/Default/Network/Cookies', 'background-browser/profile/Default/Cache/one', 'page-browsers/s-1/Default/Cookies',
    'page-browsers/s-1/Default/Login Data For Account', 'board-read/profile/Default/Cookies', 'not-listed/deep/er/Cookies', 'not-listed/deep/er/Login Data', 'not-listed/deep/er/kept.txt']) {
    fs.mkdirSync(path.dirname(storage.path(file)), {recursive: true}); fs.writeFileSync(storage.path(file), mark);
  }
}
const signIns = dir => fs.readdirSync(dir, {recursive: true}).filter(name => /(^|[\\/])(Cookies|Login Data)/.test(name));

test('without keys no sign-in of the app\'s own browsers is in an export or the weekly backup, at any depth; with keys ticked they are', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  browsers(storage, 'mine');
  const made = await backup.run(storage, {target: path.join(base, 'backups'), log: () => {}});
  for (const file of [await packed(storage, base), made.file]) {
    const into = await inFile(file, base);
    assert.deepEqual(signIns(into), []);
    assert.deepEqual([fs.existsSync(path.join(into, 'background-browser')), fs.existsSync(path.join(into, 'page-browsers')), fs.existsSync(path.join(into, 'not-listed/deep/er/kept.txt'))], [false, false, true]);
  }
  assert.ok(signIns(await inFile(await packed(storage, base, {keys: {NOTION_TOKEN: 'n'}}), base)).length >= 5);
});

test('an import on the same computer keeps its browsers\' sign-ins', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  browsers(storage, 'mine');
  const {next, whose} = await bring(storage, await packed(storage, base), {who: 'old'});
  assert.equal(whose, 'same');
  for (const name of ['background-browser/profile/Default/Cookies', 'background-browser/profile/Default/Login Data', 'page-browsers/s-1/Default/Cookies']) assert.equal(next.readText(name), 'mine', name);
  assert.equal(fs.existsSync(next.path('background-browser/profile/Default/Cache')), false, 'no cache is copied');
  assert.ok(signIns(path.join(base, fs.readdirSync(base).find(name => name.startsWith('data (backup')))).length, 'the data from before the import stays whole');
});

test('another computer\'s file takes none of the sign-ins here and brings none, also one made before exports left them out; with keys ticked on a clean computer they come', async () => {
  const base = root(), storage = used(path.join(base, 'data')), cookies = 'background-browser/profile/Default/Cookies';
  browsers(storage, 'theirs');
  const older = path.join(base, 'older.tar.gz'), names = fs.readdirSync(storage.dir);
  storage.writeText('manifest.json', JSON.stringify({app: 'Jobadabra'}));
  await archive.pack(storage.dir, older, {names: [...names, 'manifest.json']});
  for (const file of [await packed(storage, base), older]) {
    const at = fs.mkdtempSync(path.join(base, 'case-')), other = used(path.join(at, 'other'), {who: 'new', number: NEW, email: '', proof: OWN_PROOF});
    fs.mkdirSync(path.dirname(other.path(cookies)), {recursive: true}); fs.writeFileSync(other.path(cookies), 'mine');
    const into = await bring(other, file, {who: 'new'});
    assert.deepEqual([into.whose, into.next.readText(cookies), fs.existsSync(into.next.path('page-browsers'))], ['own', 'mine', false]);
    const clean = createStorage(path.join(at, 'clean'), sealer('clean')); clean.saveSettings({});
    const first = await bring(clean, file, {who: 'clean'});
    assert.deepEqual([first.whose, ...['background-browser', 'page-browsers', 'board-read'].map(name => fs.existsSync(first.next.path(name)))], ['own', false, false, false]);
  }
  const keys = {JOBADABRA_TRIAL_KEY: storage.secret('JOBADABRA_TRIAL_KEY'), DEVICE_SECRET: PROOF}, moved = createStorage(path.join(base, 'moved'), sealer('moved')); moved.saveSettings({});
  const withKeys = await bring(moved, await packed(storage, base, {keys}), {who: 'moved'});
  assert.deepEqual([withKeys.whose, withKeys.next.readText(cookies)], ['file', 'theirs']);
  const inUse = used(path.join(base, 'in-use'), {who: 'new', number: NEW, email: '', proof: OWN_PROOF});
  fs.mkdirSync(path.dirname(inUse.path(cookies)), {recursive: true}); fs.writeFileSync(inUse.path(cookies), 'mine');
  assert.equal((await bring(inUse, await packed(storage, base, {keys}), {who: 'new'})).next.readText(cookies), 'theirs', 'a file with keys wins, also over the ones here');
});

test('the app ends between the swap and settling the number: the sign-ins are still kept at the next start', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  browsers(storage, 'mine');
  await reset.stageImport(storage.dir, await packed(storage, base), {own: ownInstall(storage)});
  reset.applyPending(storage.dir);
  assert.equal(reset.applyPending(storage.dir), null, 'the next start has nothing to swap');
  const next = createStorage(storage.dir, sealer('old'));
  assert.ok(reset.unsettled(next));
  reset.adoptImported(next);
  assert.equal(next.readText('background-browser/profile/Default/Cookies'), 'mine');
});

test('without a real seal, the site\'s key for the other number in an older file is not kept by a computer that stays itself', async () => {
  const base = root(), old = createStorage(path.join(base, 'old'), sealer('any', false));
  old.saveSettings({setupDone: true, telemetryId: OLD});
  old.setSecret('ANTHROPIC_API_KEY', `JPF1.${OLD}.old-ai`);
  const file = path.join(base, 'older.tar.gz');
  await archive.pack(old.dir, file, {names: ['settings.json', 'secrets.json', 'manifest.json'].filter(name => name !== 'manifest.json' || (fs.writeFileSync(old.path('manifest.json'), JSON.stringify({app: 'Jobadabra'})), true))});
  const mine = createStorage(path.join(base, 'new'), sealer('any', false));
  mine.saveSettings({setupDone: true, telemetryId: NEW});
  mine.setSecret('ANTHROPIC_API_KEY', `JPF1.${NEW}.new-ai`);
  const own = ownInstall(mine);
  await reset.stageImport(mine.dir, file, {own}); reset.applyPending(mine.dir);
  const next = createStorage(mine.dir, sealer('any', false));
  assert.equal(reset.adoptImported(next), 'own');
  assert.equal(next.secret('ANTHROPIC_API_KEY') || '', '');
  assert.equal(next.secret('JOBADABRA_TRIAL_KEY'), `JPF1.${NEW}.new-ai`);
});

test('after "Start fresh" an import brings back no sign-in from an older folder of this computer', async () => {
  const base = root(), storage = used(path.join(base, 'data'));
  browsers(storage, 'older person');
  const file = await packed(storage, base);
  fs.cpSync(storage.dir, `${storage.dir} (backup 2026-12-01 10.00)`, {recursive: true});
  reset.request(storage.dir); reset.applyPending(storage.dir);
  const fresh = createStorage(storage.dir, sealer('old')); fresh.saveSettings({});
  assert.deepEqual(signIns((await bring(fresh, file, {who: 'old'})).next.dir), []);
});
