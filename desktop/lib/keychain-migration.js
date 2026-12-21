// Moves the macOS Keychain item that seals the saved tokens from "Job Pilotto Safe Storage" to "Jobadabra Safe Storage" without losing a token.
// Spec: docs/superpowers/specs/2026-11-03-keychain-jobadabra-design.md. Invariants: nothing is written before every token was re-sealed AND read back equal;
// the old item is never changed or deleted; a value is never logged; any failure leaves secrets.json as it was; the old file stays as a backup until a later start
// opened every value under the new item; the app restarts itself for this at most once per start.
// Why (21 Dec 2026, owner, still asked for "Job Pilotto Safe Storage" after each update; proven on a CI Mac): Electron fixes the item's name when the main script has loaded, BEFORE `ready`, and its account is
// "<app name> Key". The move of 3 Nov renamed the app at `ready` and read the account "<app name>", so it moved nothing on any Mac, and a fresh install was recorded as sealed by an item it never used.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {readSafeStorage} from './keychain.js';
import {writePrivate} from './private-file.js';

/** The reserved entry of secrets.json that says which Keychain item sealed the file's values: {item, unread: names no key opened at the move}. In the same file, so values and record are one rename. */
export const SEALED_IN = '__keychain';
/** The record of the builds from 3 Nov to 21 Dec 2026. It is false (see Why above): those values were sealed by the OLD item. Never trusted, dropped by the move. */
export const FALSE_RECORD = '__sealedBy';
export const BACKUP = 'secrets.before-keychain-move.json', ASIDE = 'secrets.after-keychain-move.json';
/** The argument of a copy started to stay on the old item for one run: the read was refused, and a process on the new name cannot open the old values. Such a copy never restarts for this again. */
export const STAY = '--keychain-stay-on-old-item';
// Why (17 Dec 2026, owner: "move postponed to the next start (could not be read)" at every start): a read the Keychain refuses was asked again forever, each up to a
// 2-minute prompt at start. After MOVE_TRIES failed moves the app stays on the old item, which keeps working, and says so once a start without asking again.
const TRIES = 'keychain-move-tries.json';
export const MOVE_TRIES = 3;
// The count expires (Claude on #4822: a Keychain locked on three early starts must not end the move for good): a new app version, or this long after the last try, asks again.
export const TRIES_EXPIRE_MS = 7 * 86400_000;
const IV = Buffer.alloc(16, 0x20);   // Chromium's fixed IV: 16 spaces (components/os_crypt/async/common/encryptor.cc)
/** The Keychain item Electron makes for an app name (electron_browser_main_parts.cc). */
export const itemOf = appName => `${appName} Safe Storage`;
/** Its accounts, in the order Electron looks (its Chromium patch feat_ensure_mas_builds_of_the_same_application_can_use_safestorage): with " Key" since 2022, before that the app name itself. */
export const accountsOf = appName => [`${appName} Key`, appName];

// What Chromium's OSCrypt (macOS) does, read from its source on 3 Nov 2026 (spec "How the key is made"): key = PBKDF2-HMAC-SHA1(password text, "saltysalt", 1003, 16 bytes),
// value = "v10" + AES-128-CBC(PKCS#7, IV of 16 spaces). Same key and IV make the same plaintext seal to the same bytes.
export const osKey = password => crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), 'saltysalt', 1003, 16, 'sha1');
/** @returns {string} base64 of "v10" + ciphertext, what storage.js keeps */
export function sealV10(text, key) {
  const cipher = crypto.createCipheriv('aes-128-cbc', key, IV);
  return Buffer.concat([Buffer.from('v10'), cipher.update(text, 'utf8'), cipher.final()]).toString('base64');
}
// Chromium also opens values sealed while the Keychain gave no password: PBKDF2(1 iteration, "", "saltysalt") (encryptor.cc, crbug.com/40055416).
const EMPTY_KEY = Buffer.from('d0d0ec9c7d77d43ac54187fa4818d17f', 'hex');
function decryptWith(raw, key) {
  const decipher = crypto.createDecipheriv('aes-128-cbc', key, IV);
  const text = Buffer.concat([decipher.update(raw), decipher.final()]).toString('utf8');
  if (text.includes('\uFFFD')) throw new Error('wrong key');   // a wrong key can pass the padding by chance (1 in 256)
  return text;
}
/** @throws when the value is not v10, or neither the key nor Chromium's empty-password fallback opens it */
export function openV10(sealed, key) {
  const raw = Buffer.from(sealed, 'base64');
  if (raw.subarray(0, 3).toString() !== 'v10') throw new Error('not a v10 value');
  try { return decryptWith(raw.subarray(3), key); } catch { return decryptWith(raw.subarray(3), EMPTY_KEY); }
}

const sealedNames = all => Object.keys(all).filter(name => !name.startsWith('__') && typeof all[name] === 'string' && all[name]);
const readObject = file => { const all = JSON.parse(fs.readFileSync(file, 'utf8')); if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('not an object'); return all; };

/** @returns {{state:'migrated'|'fresh'|'not-migrated'|'unreadable', all?:object, sealed?:string[]}} what secrets.json says; 'unreadable' (not JSON) is left alone */
export function readPlan(file, newItem) {
  let all;
  try { all = fs.existsSync(file) ? readObject(file) : {}; } catch { return {state: 'unreadable'}; }
  const sealed = sealedNames(all);
  if (all[SEALED_IN]?.item === newItem) return {state: 'migrated', all, sealed};
  return sealed.length ? {state: 'not-migrated', all, sealed} : {state: 'fresh', all, sealed};
}

/** The app name whose "<name> Safe Storage" item sealed this folder's secrets.json: the new name once it was moved (or started fresh on macOS), else the legacy one. The one rule for a twin's clone and the twin's token reader. */
export const sealingName = (folder, {legacy, current}) => (readPlan(path.join(folder, 'secrets.json'), itemOf(current)).state === 'migrated' ? current : legacy);

/** Seals once, so the item exists from the first start. No keychain here (CI): nothing to keep. */
export function lockName(safeStorage) {
  try { if (safeStorage.isEncryptionAvailable()) safeStorage.encryptString('keychain-name'); } catch { /* no keychain here */ }
}

// A safeStorage stand-in in pure Node on the OLD key: used for the rest of one run when the move failed after the old password was read (spec "Failure rules").
const legacySealer = key => ({
  isEncryptionAvailable: () => true,
  encryptString: text => Buffer.from(sealV10(text, key), 'base64'),
  decryptString: buffer => openV10(Buffer.from(buffer).toString('base64'), key),
});

// {name: text} of the values this opens; one that does not open is left out (unreadable before, unreadable after).
function openAll(all, names, open) {
  const plain = {};
  for (const name of names) { try { plain[name] = open(all[name]); } catch { /* see above */ } }
  return plain;
}

// Seals each plaintext under the process's CURRENT item and proves it: read back equal, and not the old bytes (equal bytes = Electron is still on the old item).
function sealAll(plain, oldSealed, safeStorage) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('the new Keychain item cannot be used');
  const blobs = {};
  for (const [name, text] of Object.entries(plain)) {
    const blob = safeStorage.encryptString(text).toString('base64');
    if (blob === oldSealed[name]) throw new Error('safeStorage is still on the old Keychain item');
    if (safeStorage.decryptString(Buffer.from(blob, 'base64')) !== text) throw new Error(`a re-sealed value reads back different (${name})`);
    blobs[name] = blob;
  }
  return blobs;
}

const save = (file, all) => { if (writePrivate(file, JSON.stringify(all, null, 2) + '\n') !== 'saved') throw new Error(`${path.basename(file)} could not be saved`); };
const without = (all, name) => { const {[name]: _, ...rest} = all; return rest; };

// The old file first, read back whole, then values and record in one rename: a crash leaves the old file or the new one, never a mix, and the backup beside it.
function commit(file, all, blobs, item) {
  const backup = path.join(path.dirname(file), BACKUP), old = fs.readFileSync(file, 'utf8');
  if (writePrivate(backup, old) !== 'saved' || fs.readFileSync(backup, 'utf8') !== old) throw new Error('the backup could not be saved');
  save(file, {...without(all, FALSE_RECORD), ...blobs, [SEALED_IN]: {item, unread: sealedNames(all).filter(name => !blobs[name])}});
}

// The sign-ins kept with waiting forms (lib/kept-forms.js, a day at most) use the same key. Best effort: one that is not moved only means its site may ask to sign in again.
function resealKept(folder, key, safeStorage) {
  let names = [];
  try { names = fs.readdirSync(folder).filter(name => name.endsWith('.json')); } catch { return; }
  for (const name of names) {
    try {
      const file = path.join(folder, name), kept = readObject(file);
      if (kept.sealed) save(file, {...kept, sealed: safeStorage.encryptString(openV10(kept.sealed, key)).toString('base64')});
    } catch { /* see above */ }
  }
}

const why = error => String(error?.code || error?.status || String(error?.message || error).split('\n')[0]).slice(0, 120);

/**
 * macOS: decides the Keychain item for this start and, for an install sealed under the old one, moves it.
 * @param {{app, safeStorage, names:{legacy:string, current:string}, log?:Function, exec?:Function, argv?:string[], restart?:Function}} args restart(args): starts the app again with these arguments and ends this copy
 * @returns {{sealer, chooseName:Function, atReady:Function}} sealer: what storage.js seals with (the real safeStorage, or the Node stand-in after a failed move);
 *   chooseName(): while the main script loads, after a pending Reset or Import was applied: Electron takes the item's name right after it;
 *   atReady(): once, in the FIRST copy of the app only (a second copy quits at once and must not prompt or rewrite the file), before anything seals -> false when this copy is ending for the restart
 */
export function keychainSealing({app, safeStorage, names, log = () => {}, exec = execFileSync, argv = process.argv, restart = () => {}}) {
  const newItem = itemOf(names.current), oldItem = itemOf(names.legacy), stay = argv.includes(STAY);
  let active = safeStorage, name = names.legacy;
  const sealer = {isEncryptionAvailable: () => active.isEncryptionAvailable(), encryptString: text => active.encryptString(text), decryptString: buffer => active.decryptString(buffer)};
  const fileIn = kind => path.join(app.getPath('userData'), kind);
  const version = () => { try { return String(app.getVersion?.() || ''); } catch { return ''; } };
  // The outcome is one fixed word (moved, refused, not-found, failed, restored, confirmed), for a report from any computer; the rest of the line is for reading.
  const tell = (outcome, text) => log(`Keychain: ${outcome}: ${text}`);

  function triesOf(now = Date.now()) {
    try {
      const kept = JSON.parse(fs.readFileSync(fileIn(TRIES), 'utf8'));
      return kept.version === version() && now - Date.parse(kept.at) < TRIES_EXPIRE_MS ? kept.tries || 0 : 0;
    } catch { return 0; }
  }
  function countTry(tries, reason) {
    try { writePrivate(fileIn(TRIES), JSON.stringify({tries, at: new Date().toISOString(), version: version(), why: reason}) + '\n'); } catch { /* not kept: the next start tries again */ }
  }

  function chooseName() {
    const {state} = readPlan(fileIn('secrets.json'), newItem);
    const old = state === 'unreadable' || (state === 'not-migrated' && (stay || triesOf() >= MOVE_TRIES));
    name = old ? names.legacy : names.current;
    app.setName(name);
  }

  // This process is on the new name and has no old key: only a copy on the old name opens the values. `stay` never gets here, so there is one restart at most.
  function restartOnOld() { restart([...argv.slice(1).filter(arg => arg !== STAY), STAY]); return false; }

  // Electron's decrypt answers a wrong key with broken text about once in 256 instead of an error: such text counts as not opened.
  const openNew = value => { const text = safeStorage.decryptString(Buffer.from(value, 'base64')); if (text.includes('\uFFFD')) throw new Error('wrong key'); return text; };
  // Values this item already sealed in a file whose record could not be written (a full disk at the first start): only the record is missing.
  function adopt(file, plan) {
    if (!safeStorage.isEncryptionAvailable() || Object.keys(openAll(plan.all, plan.sealed, openNew)).length !== plan.sealed.length) return false;
    save(file, {...without(plan.all, FALSE_RECORD), [SEALED_IN]: {item: newItem, unread: []}});
    tell('moved', `${plan.sealed.length} saved values were in ${newItem} already`);
    return true;
  }

  function move(file, plan) {
    const tries = triesOf() + 1, of = `try ${tries} of ${MOVE_TRIES}`;
    const {password, state} = readSafeStorage(oldItem, accountsOf(names.legacy), {exec, platform: 'darwin'});   // the one question; keychainSealing is only ever built on macOS (app-identity.js)
    if (!password) {
      if (state === 'not-found') { try { if (adopt(file, plan)) return true; } catch { /* not recorded: treated as not found */ } }
      countTry(tries, state);
      tell(state, `${oldItem} kept, the move waits for the next start (${of}); starting again on the old item`);
      return restartOnOld();
    }
    const key = osKey(password);
    try {
      const plain = openAll(plan.all, plan.sealed, value => openV10(value, key)), count = Object.keys(plain).length;
      if (!count && adopt(file, plan)) return true;
      if (!count) throw new Error(`none of ${plan.sealed.length} saved values opens with the old key`);
      commit(file, plan.all, sealAll(plain, plan.all, safeStorage), newItem);
      tell('moved', `${count} of ${plan.sealed.length} saved values are in ${newItem}; ${oldItem} and the old file are kept`);
      resealKept(fileIn('kept-forms'), key, safeStorage);
      try { fs.rmSync(fileIn(TRIES), {force: true}); } catch { /* an old count of another version changes nothing */ }
    } catch (error) {   // the old file is as it was: this run reads and writes the old format with the old key
      active = legacySealer(key);
      countTry(tries, why(error));
      tell('failed', `${why(error)}; this run keeps ${oldItem}'s values (${of})`);
    }
    return true;
  }

  // A start after the move: the backup goes only when every moved value opens under the new item. One that does not is taken from the backup again; when none does, the old file comes back.
  function confirm(file, plan) {
    const backup = fileIn(BACKUP);
    if (!fs.existsSync(backup) || !safeStorage.isEncryptionAvailable()) return true;   // a refused question says nothing about the values: the backup waits
    const moved = plan.sealed.filter(each => !(plan.all[SEALED_IN].unread || []).includes(each)), good = openAll(plan.all, moved, openNew), bad = moved.filter(each => !(each in good));
    try {
      if (!bad.length) {
        fs.rmSync(backup, {force: true});
        tell('confirmed', `${moved.length} saved values open in ${newItem}; the old file is removed`);
        return true;
      }
      const old = readObject(backup);
      if (Object.keys(good).length) return repair(file, plan, bad.filter(each => old[each]), old);
      save(fileIn(ASIDE), plan.all);
      countTry(MOVE_TRIES, 'restored');
      save(file, old);
      tell('restored', `no saved value opens in ${newItem}; the old file is back and ${oldItem} is used again`);
      return stay || restartOnOld();
    } catch (error) { tell('failed', `the check after the move: ${why(error)}; nothing changed`); return true; }
  }
  function repair(file, plan, bad, old) {
    const tries = triesOf();
    if (!bad.length || tries >= MOVE_TRIES) return true;
    const {password, state} = readSafeStorage(oldItem, accountsOf(names.legacy), {exec, platform: 'darwin'});
    if (!password) { countTry(tries + 1, state); tell(state, `${bad.length} saved values wait in the old file`); return true; }
    const key = osKey(password), plain = openAll(old, bad, value => openV10(value, key));
    save(file, {...plan.all, ...sealAll(plain, old, safeStorage)});
    tell('moved', `${Object.keys(plain).length} of ${bad.length} saved values taken from the old file again`);
    return true;
  }

  function start(file, plan) {   // nothing sealed yet: the record is written at once, so a later start never takes the new item's values for old ones
    try { fs.mkdirSync(path.dirname(file), {recursive: true}); save(file, {...without(plan.all, FALSE_RECORD), [SEALED_IN]: {item: newItem, unread: []}}); }
    catch (error) { tell('failed', `could not record ${newItem} (${why(error)})`); }
    return true;
  }

  function atReady() {
    const file = fileIn('secrets.json'), plan = readPlan(file, newItem);
    if (name === names.legacy) {
      if (plan.state === 'not-migrated') log(`Keychain: ${oldItem} is used in this run (${triesOf()} of ${MOVE_TRIES} tries)`);
      lockName(safeStorage);
      return true;
    }
    if (plan.state === 'not-migrated') return move(file, plan);
    return plan.state === 'migrated' ? confirm(file, plan) : plan.state === 'fresh' ? start(file, plan) : true;
  }
  return {sealer, chooseName, atReady};
}
