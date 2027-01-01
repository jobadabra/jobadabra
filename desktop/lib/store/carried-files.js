// The person's own files between this computer and the account: which go (lib/data-sorted.js, the one list), and in what pieces (the move's: src/stores/move_own.py pieces).
// Invariants: only "not there" means removed, here or there: a file that cannot be read, or lies half on the account, deletes nothing; nothing the account names is written unless the list says it is the person's own.
// Guarded by desktop/test/unit/main/store-carry.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {filesThatGo, GOES, sortOf} from '../data-sorted.js';
import {wholeFiles} from './bring-files.js';
import {covers} from './forgotten.js';

export const LARGEST = 10_000_000;   // src/stores/move_own.py LARGEST: one piece as the site takes it
const ASIDE = 'account-removed';
/** Whether the account may hold and write this name: a plain path inside the app's folder that the one list (lib/data-sorted.js) says is the person's own. */
export const carries = name => name === path.posix.normalize(name) && !name.startsWith('..') && !path.posix.isAbsolute(name) && !name.includes('\\') && sortOf(name) === GOES && !name.endsWith('.before-account');
const pieceName = (name, n, count) => (count === 1 ? name : `${name}.piece-${String(n).padStart(3, '0')}-of-${String(count).padStart(3, '0')}`);
const signature = shas => shas.join(',');
// A removal here is carried only for what the person replaces and removes in the app. A recording or a form answer that is merely gone (a cleared or half restored folder) is not taken off the account.
const removalGoes = name => /^(cv|cover-letter|config)\/|^cv\.pdf$/.test(name);

function hashes(file, size) {
  const handle = fs.openSync(file, 'r'), shas = [];
  try {
    const block = Buffer.alloc(Math.min(size, LARGEST));
    for (let at = 0; at === 0 || at < size; at += LARGEST) {
      const length = Math.min(LARGEST, size - at);
      if (fs.readSync(handle, block, 0, length, at) !== length) throw new Error('changed while it was read');
      shas.push(crypto.createHash('sha256').update(block.subarray(0, length)).digest('hex'));
    }
  } finally { fs.closeSync(handle); }
  return shas;
}

/** -> {files: name -> {sig, pieces: [{name, from, size, sha}]}, unread: [name]}. `seen` (kept in the book) spares hashing a file whose size and time did not change. */
export function localFiles(root, seen = {}) {
  const files = new Map(), listed = filesThatGo(root), unread = [...listed.unread];
  for (const {name} of listed.files.filter(each => carries(each.name))) {
    try {
      const file = path.join(root, name), {size, mtimeMs} = fs.statSync(file), kept = seen[name];
      const shas = kept && kept[0] === size && kept[1] === mtimeMs ? kept[2] : hashes(file, size);
      seen[name] = [size, mtimeMs, shas];
      files.set(name, {sig: signature(shas), pieces: shas.map((sha, at) => ({name: pieceName(name, at + 1, shas.length), from: at * LARGEST, size: Math.min(LARGEST, size - at * LARGEST), sha}))});
    } catch (error) { if (error.code !== 'ENOENT') unread.push(name); }
  }
  return {files, unread};
}

/** -> name -> {sig ('' while a piece is missing), parts: in order, shas: piece -> sha256} of the person's own files on the account. */
async function accountFiles(storage, call) {
  const held = new Map((await call(storage, 'files', 'held')).map(file => [file.name, file.sha256]));
  const found = new Map();
  for (const [name, whole] of wholeFiles(held.keys())) {
    if (!carries(name)) continue;
    const parts = whole || [...held.keys()].filter(piece => piece === name || piece.startsWith(`${name}.piece-`));
    found.set(name, {sig: whole ? signature(parts.map(piece => held.get(piece))) : '', parts, shas: held});
  }
  return found;
}

async function up(storage, call, name, mine, theirs) {
  for (const piece of mine.pieces) {   // a piece already there is not sent again: a cut-off upload goes on
    if (theirs?.shas.get(piece.name) !== piece.sha) await call(storage, 'files', 'put', {name: piece.name, path: path.join(storage.dir, name), from: piece.from, size: piece.size});
  }
  const kept = new Set(mine.pieces.map(piece => piece.name));
  for (const old of theirs?.parts || []) if (!kept.has(old)) await call(storage, 'files', 'delete', {name: old});
}

async function down(storage, call, name, theirs) {
  const file = path.join(storage.dir, name), half = `${file}.private-tmp`, one = `${half}-piece`;
  fs.mkdirSync(path.dirname(file), {recursive: true});
  try {
    fs.rmSync(half, {force: true});
    for (const part of theirs.parts) {
      if (!await call(storage, 'files', 'get', {name: part, path: one})) throw new Error('not there any more');
      fs.appendFileSync(half, fs.readFileSync(one), {mode: 0o600});
      fs.rmSync(one);
    }
    fs.renameSync(half, file);
  } finally { fs.rmSync(half, {force: true}); fs.rmSync(one, {force: true}); }
}

function aside(storage, name) {
  const to = path.join(storage.dir, ASIDE, name);
  fs.mkdirSync(path.dirname(to), {recursive: true});
  fs.renameSync(path.join(storage.dir, name), to);
}

/** One file whose two sides differ. `mine`, `theirs`, `last`: what each side holds and what was last carried. -> 'up' | 'down', or '' when nothing was done. */
async function settle(storage, call, name, {here, there, last, may}) {
  const mine = here?.sig, theirs = there?.sig, file = path.join(storage.dir, name);
  if (theirs && (mine === last || !last)) {   // new or changed there, untouched here (or this computer's first look: the account's wins, this one's is kept beside it)
    if (mine && !last) fs.copyFileSync(file, `${file}.before-account`);
    await down(storage, call, name, there);
    return 'down';
  }
  if (here && (there || mine !== last)) {   // changed here: this computer's goes up
    if (!may || (theirs === '' && mine === last)) return '';
    await up(storage, call, name, here, there);
    return 'up';
  }
  if (here) { aside(storage, name); return 'down'; }   // removed there, unchanged here
  if (!may || theirs !== last || !removalGoes(name)) return '';
  for (const part of there.parts) await call(storage, 'files', 'delete', {name: part});   // removed here
  return 'up';
}

/** One look at every file. `may`: whether anything of this computer's may go up or be deleted there. `done`: the book's {files, seen}; `one(name, work)` records a failure. */
export async function carryFiles(storage, {call, done, gone, may, result, one}) {
  let account;
  try { account = await accountFiles(storage, call); } catch (error) { result.failed.push({name: 'files', error: String(error?.message || error)}); return; }
  const {files: local, unread} = localFiles(storage.dir, done.seen);
  result.failed.push(...unread.map(name => ({name, error: 'could not be read'})));
  const skipped = name => unread.some(each => name === each || name.startsWith(`${each}/`));
  for (const name of new Set([...local.keys(), ...account.keys(), ...Object.keys(done.files)].filter(each => !skipped(each) && carries(each)))) {
    const here = local.get(name), there = account.get(name), mine = here?.sig, theirs = there?.sig;
    await one(name, async () => {
      if (covers(gone, name)) {   // deleted in the app, here or on another Mac: off the account, and a copy still here is put aside, never sent up
        for (const part of there?.parts || []) await call(storage, 'files', 'delete', {name: part});
        if (here) aside(storage, name);
        delete done.files[name];
        if (there) result.up.push(name);
        return;
      }
      if (mine === theirs) { if (mine) done.files[name] = mine; else delete done.files[name]; return; }
      const went = await settle(storage, call, name, {here, there, last: done.files[name], may});
      if (!went) return;
      // What both sides hold now: after a removal, nothing.
      const now = went === 'down' ? theirs : mine;
      if (now) done.files[name] = now; else delete done.files[name];
      result[went].push(name);
    });
  }
}
