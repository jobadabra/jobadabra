// The person's own files between this computer and the account: which go (lib/data-sorted.js, the one list), and in what pieces (the move's: src/stores/move_own.py pieces).
// Invariants: a file is taken away here only when the account says it deleted it, and not being listed says nothing; a file that cannot be read, or lies half on the account, deletes nothing; nothing the account names is written unless the list says it is the person's own.
// Guarded by desktop/test/unit/main/store-carry.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {filesThatGo, GOES, sortOf} from '../data-sorted.js';
import {covers} from './forgotten.js';
import {joined, pruned, remembered} from './joined.js';

export const LARGEST = 10_000_000;   // src/stores/move_own.py LARGEST: one piece as the site takes it
const PIECE = /^(.+)\.piece-(\d{3})-of-(\d{3})$/;

/** {file: its parts in order, or null when one is missing}, of the names the account lists. */
export function wholeFiles(names) {
  const found = new Map();
  for (const name of [...names].sort()) {
    const [, file = name, , count = '1'] = PIECE.exec(name) || [];
    const held = found.get(file) || {parts: [], count: Number(count)};
    held.parts.push(name); found.set(file, held);
  }
  return new Map([...found].map(([file, {parts, count}]) => [file, parts.length === count ? parts : null]));
}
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
    try { files.set(name, entryOf(root, name, seen)); } catch (error) { if (error.code !== 'ENOENT') unread.push(name); }
  }
  return {files, unread};
}

/** -> {sig, pieces} of one file here. */
function entryOf(root, name, seen) {
  const file = path.join(root, name), {size, mtimeMs} = fs.statSync(file), kept = seen[name];
  const shas = kept && kept[0] === size && kept[1] === mtimeMs ? kept[2] : hashes(file, size);
  seen[name] = [size, mtimeMs, shas];
  return {sig: signature(shas), pieces: shas.map((sha, at) => ({name: pieceName(name, at + 1, shas.length), from: at * LARGEST, size: Math.min(LARGEST, size - at * LARGEST), sha}))};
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

async function down(storage, call, name, theirs, file = path.join(storage.dir, name)) {
  const half = `${file}.private-tmp`, one = `${half}-piece`;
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

/** Both sides changed it since the last look: a list of lines or entries is joined (lib/store/joined.js); what cannot be joined without loss keeps the account's version beside this computer's. Then it goes up. -> its new sig. */
async function both(storage, call, name, here, there, seen, was) {
  const file = path.join(storage.dir, name), theirs = `${file}.${there.sig.slice(0, 8)}.before-account`;
  await down(storage, call, name, there, theirs);
  const made = joined(name, fs.readFileSync(file, 'utf8'), fs.readFileSync(theirs, 'utf8'), was);
  if (made) {
    const half = `${file}.private-tmp`;
    fs.writeFileSync(half, made.text, {mode: 0o600});
    fs.renameSync(half, file);
    if (made.whole) fs.rmSync(theirs);
  }
  const now = entryOf(storage.dir, name, seen);
  await up(storage, call, name, now, there);
  return now.sig;
}

// Deletion against a change (owner's rule): nothing tells the person's edit after a deletion from one the app made, nor which came first, so the deletion wins.
// One side holds the file and both did at the last look. -> as settle.
async function settleRemoval(storage, call, name, {here, there, last, may, removed}) {
  if (here) {   // gone from the account: never sent up again
    if (!removed) return here.sig === last ? {went: ''} : {went: 'kept', sig: here.sig};   // no record of the deletion (signed out then, or begun anew): it stays here, not moved
    takeAway(storage, name);
    return {went: 'down'};
  }
  if (!may) return {went: ''};   // removed here: off the account, also when another computer changed it since
  for (const part of there.parts) await call(storage, 'files', 'delete', {name: part});
  return {went: 'up'};
}

/** One file whose two sides differ. `mine`, `theirs`, `last`: what each side holds and what was last carried; `removed`: the account says it deleted it. -> {went: 'up' | 'down' | 'kept' (stays here, not sent) | '', sig: what both hold now}. */
async function settle(storage, call, name, {here, there, last, held, may, removed, seen, was}) {
  const mine = here?.sig, theirs = there?.sig, file = path.join(storage.dir, name), nothing = {went: ''};
  const removal = last && (here ? !there : !!there && removalGoes(name));
  if (removal) return settleRemoval(storage, call, name, {here, there, last, may, removed});
  // New or changed there, untouched here (or this computer's first look: the account's wins, this one's is kept beside it). Gone from here without the app removing it: it comes back.
  if (theirs && (mine === last || !last || !here)) {
    if (mine && (!last || held)) fs.copyFileSync(file, `${file}.before-account`);
    await down(storage, call, name, there);
    return {went: 'down', sig: theirs};
  }
  if (here && there && theirs && mine !== last && theirs !== last) return may ? {went: 'up', sig: await both(storage, call, name, here, there, seen, was)} : nothing;
  if (here && (there || mine !== last)) {   // changed here: this computer's goes up
    if (!may || (theirs === '' && mine === last)) return nothing;
    await up(storage, call, name, here, there);
    return {went: 'up', sig: mine};
  }
  return nothing;
}



/** A deleted file leaves no copy behind either: those this carrying made beside it go with it. */
const dropCopies = (storage, name) => { for (const copy of copiesOf(storage, name)) fs.rmSync(copy, {force: true}); };

/** A deletion the account records: a CV or a letter is set aside; a recording, a transcript, notes and private answers are really deleted. */
function takeAway(storage, name) {
  if (removalGoes(name)) aside(storage, name);
  else fs.rmSync(path.join(storage.dir, name), {force: true});
}

const copiesOf = (storage, name) => {
  const dir = path.dirname(path.join(storage.dir, name)), base = path.basename(name);
  let there;
  try { there = fs.readdirSync(dir); } catch { return []; }
  return there.filter(one => one.startsWith(`${base}.`) && /^(?:[0-9a-f]{8}\.)?before-account$/.test(one.slice(base.length + 1))).map(one => path.join(dir, one));
};

/** What both sides hold of a list now, kept as hashes so that the next join knows what was removed since; what was removed leaves the kept copies too. */
export function noteList(storage, name, done) {
  const sig = done.files[name], was = done.lists[name];
  if (!sig) delete done.lists[name];
  if (!sig || was?.[0] === sig) return;
  let text;
  try { if (entryOf(storage.dir, name, done.seen).sig !== sig) return; text = fs.readFileSync(path.join(storage.dir, name), 'utf8'); } catch { return; }
  const shape = remembered(name, text);
  if (shape === null) return;
  for (const copy of was ? copiesOf(storage, name) : []) {
    const made = pruned(name, fs.readFileSync(copy, 'utf8'), was[1], text);
    if (made !== null) fs.writeFileSync(copy, made, {mode: 0o600});
  }
  done.lists[name] = [sig, shape];
}

/** One name: what the person deleted in the app goes both ways; else the two sides are settled and the book notes what both hold. */
async function carryOne(storage, call, name, {here, there, done, gone, deleted, may, result}) {
  const mine = here?.sig, theirs = there?.sig;
  if (covers(gone, name)) {   // deleted in the app, here or on another Mac: off the account, and a copy still here is taken away, never sent up
    for (const part of there?.parts || []) await call(storage, 'files', 'delete', {name: part});
    if (here) takeAway(storage, name);
    dropCopies(storage, name);
    delete done.files[name];
    if (there) result.up.push(name);
    return;
  }
  if (mine === theirs) { if (mine) done.files[name] = mine; else delete done.files[name]; return; }
  const removed = deleted.some(each => each === name || each.startsWith(`${name}.piece-`));
  const {went, sig} = await settle(storage, call, name, {here, there, last: done.files[name], may, removed, seen: done.seen, was: done.lists[name]?.[1], held: done.kept[name]});
  if (!went) return;
  if (sig) done.files[name] = sig; else delete done.files[name];   // what both sides hold now: after a removal, nothing
  if (went === 'kept') { done.kept[name] = true; return; }
  delete done.kept[name];
  if (!sig) dropCopies(storage, name);
  result[went].push(name);
}

/** One look at every file. `may`: whether anything of this computer's may go up or be deleted there. `done`: the book's {files, seen}; `one(name, work)` records a failure. */
export async function carryFiles(storage, {call, done, gone, may, result, one}) {
  const {files: local, unread} = localFiles(storage.dir, done.seen);
  // Only a file here can be taken away, so only those are asked about; a large one lies there as its pieces.
  const names = [...local].flatMap(([name, file]) => [...new Set([name, ...file.pieces.map(piece => piece.name)])]);
  let account, deleted;
  try { account = await accountFiles(storage, call); const said = await call(storage, 'files', 'gone', {names}); deleted = Array.isArray(said) ? said : []; } catch (error) { result.failed.push({name: 'files', error: String(error?.message || error)}); return; }
  result.failed.push(...unread.map(name => ({name, error: 'could not be read'})));
  done.lists ||= {};
  done.kept ||= {};
  const skipped = name => unread.some(each => name === each || name.startsWith(`${each}/`));
  for (const name of new Set([...local.keys(), ...account.keys(), ...Object.keys(done.files)].filter(each => !skipped(each) && carries(each)))) {
    const here = local.get(name), there = account.get(name);
    await one(name, () => carryOne(storage, call, name, {here, there, done, gone, deleted, may, result}));
    noteList(storage, name, done);
  }
}
