// The person's own files between this computer and the account: which go (lib/data-sorted.js, the one list), and in what pieces (the move's: src/stores/move_own.py pieces).
// Invariants: a file is taken away here only when the account says it deleted it, and not being listed says nothing; a file that cannot be read, or lies half on the account, deletes nothing; nothing the account names is written unless the list says it is the person's own.
// Guarded by desktop/test/unit/main/store-carry.test.js.
import {writePrivate} from '../private-file.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {filesThatGo, GOES, forGood, sortOf} from '../data-sorted.js';
import {covers, removalDone, removals, tagOf} from './forgotten.js';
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
// A file merely gone from this disk is nobody's deletion: only the app's own note (lib/store/forgotten.js) is. What a deletion does with a copy here: lib/data-sorted.js.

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
  const read = await call(storage, 'files', 'held'), held = new Map(read.map(file => [file.name, file.sha256])), revs = new Map(read.map(file => [file.name, file.rev]));
  const found = new Map();
  for (const [name, whole] of wholeFiles(held.keys())) {
    if (!carries(name)) continue;
    const parts = whole || [...held.keys()].filter(piece => piece === name || piece.startsWith(`${name}.piece-`));
    found.set(name, {sig: whole ? signature(parts.map(piece => held.get(piece))) : '', parts, shas: held, revs});
  }
  return found;
}

// A change names the version this round's reading saw (0: none), never one read since (the app's own refresh shares the cache): the site refuses, and the next look compares both.
const over = (theirs, name) => { const rev = theirs?.revs?.has(name) ? theirs.revs.get(name) : 0; return Number.isInteger(rev) ? {base: rev} : {}; };

async function up(storage, call, name, mine, theirs) {
  for (const piece of mine.pieces) {   // a piece already there is not sent again: a cut-off upload goes on
    if (theirs?.shas.get(piece.name) !== piece.sha) await call(storage, 'files', 'put', {name: piece.name, path: path.join(storage.dir, name), from: piece.from, size: piece.size, ...over(theirs, piece.name)});
  }
  const kept = new Set(mine.pieces.map(piece => piece.name));
  for (const old of theirs?.parts || []) if (!kept.has(old)) await call(storage, 'files', 'delete', {name: old, ...over(theirs, old)});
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
    // Only what the list said the file is replaces the one here: a piece changed or cut short on the way is fetched again at the next look.
    if (signature(hashes(half, fs.statSync(half).size)) !== theirs.sig) throw new Error('what came is not the file the account listed');
    fs.renameSync(half, file);
  } finally { fs.rmSync(half, {force: true}); fs.rmSync(one, {force: true}); }
}

// A copy set aside before under the same name stays: the next takes a number.
function aside(storage, name) {
  let to = path.join(storage.dir, ASIDE, name);
  for (let n = 2; fs.existsSync(to); n++) to = path.join(storage.dir, ASIDE, `${name}.${n}`);
  fs.mkdirSync(path.dirname(to), {recursive: true});
  fs.renameSync(path.join(storage.dir, name), to);
}

/** Both sides changed it since the last look: a list of lines or entries is joined (lib/store/joined.js); what cannot be joined without loss keeps the account's version beside this computer's. Then it goes up. -> its new sig. */
async function both(storage, call, name, here, there, seen, was) {
  const file = path.join(storage.dir, name), theirs = `${file}.${there.sig.slice(0, 8)}.before-account`;
  await down(storage, call, name, there, theirs);
  const made = joined(name, fs.readFileSync(file, 'utf8'), fs.readFileSync(theirs, 'utf8'), was);
  if (made) {
    writePrivate(file, made.text);
    if (made.whole) fs.rmSync(theirs);
  }
  const now = entryOf(storage.dir, name, seen);
  await up(storage, call, name, now, there);
  return now.sig;
}

// Deletion against a change (owner's rule): nothing tells the person's edit after a deletion from one the app made, nor which came first, so the deletion wins.
// Gone from the account, or removed by the app here with the account's unchanged; both held it at the last look. -> as settle.
async function settleRemoval(storage, call, name, {here, there, last, may, removed}) {
  if (here) {   // gone from the account: never sent up again
    if (!removed) return here.sig === last ? {went: ''} : {went: 'kept', sig: here.sig};   // no record of the deletion (signed out then, or begun anew): it stays here, not moved
    takeAway(storage, name);
    return {went: 'down'};
  }
  if (!may) return {went: ''};   // removed here: off the account
  for (const part of there.parts) await call(storage, 'files', 'delete', {name: part, ...over(there, part)});
  return {went: 'up'};
}

/** One file whose two sides differ. `mine`, `theirs`, `last`: what each side holds and what was last carried; `removed`: the account says it deleted it. -> {went: 'up' | 'down' | 'kept' (stays here, not sent) | '', sig: what both hold now}. */
async function settle(storage, call, name, {here, there, last, held, may, noted, removed, seen, was}) {
  const mine = here?.sig, theirs = there?.sig, file = path.join(storage.dir, name), nothing = {went: ''};
  const removal = last && (here ? !there : !!there && noted && theirs === last);   // a later edit on the other computer wins over the app's removal here
  if (removal) return settleRemoval(storage, call, name, {here, there, last, may, removed});
  // New or changed there, untouched here (or this computer's first look: the account's wins, this one's is kept beside it). Gone from this disk: it comes back.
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



/** The copies this carrying made beside a deleted file go the way the file goes. */
const dropCopies = (storage, name) => {
  for (const copy of copiesOf(storage, name)) {
    if (forGood(name)) fs.rmSync(copy, {force: true});
    else aside(storage, path.relative(storage.dir, copy).split(path.sep).join('/'));
  }
};

/** A deletion the account records: a recorded call, its transcript and notes are really deleted; every other file is set aside. */
function takeAway(storage, name) {
  if (!forGood(name)) aside(storage, name);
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
    if (made !== null) writePrivate(copy, made);
  }
  done.lists[name] = [sig, shape];
}

// Windows gives a program 32,767 characters of command line, and a store call's arguments go there (lib/store/engine.js).
const ASKED_AT_ONCE = 8000;

/** -> which files here that the account does not hold it says it deleted (a large one lies there as its pieces). */
async function deletedThere(storage, call, local, account) {
  const names = [...local].filter(([name]) => !account.has(name)).flatMap(([name, file]) => [...new Set([name, ...file.pieces.map(piece => piece.name)])]);
  const batches = [];
  let length = ASKED_AT_ONCE;
  for (const name of names) {
    if (length + name.length >= ASKED_AT_ONCE) { batches.push([]); length = 0; }
    batches.at(-1).push(name);
    length += name.length + 3;
  }
  const deleted = [];
  for (const batch of batches) deleted.push(...(await call(storage, 'files', 'gone', {names: batch}) || []));
  return deleted;
}

/** -> the app's removals still to carry, as noted; the note on a file that is there again is done with. */
function openRemovals(storage, local) {
  const noted = removals(storage);
  for (const name of noted.filter(each => local.has(each))) removalDone(storage, name);
  return noted;
}

/** Whether `name` is one of `unread`, or lies in one of those folders. */
const within = (unread, name) => unread.some(each => name === each || name.startsWith(`${each}/`));

/** -> the ids of the interviews still there, asked once and only when a tag needs it; it throws when they cannot be read, and then nothing is deleted. */
function interviewIds(storage, call) {
  let ids;
  return async () => (ids ||= (await call(storage, 'interviews', 'list')).map(each => String(each.id).replace(/-/g, '')));
}

/** The note of the app's removal ends when it was carried, or when a later edit brought the file back. */
function endRemoval(storage, name, {done, noted}) {
  if (!noted.includes(name)) return;
  if (!done.files[name] || fs.existsSync(path.join(storage.dir, name))) removalDone(storage, name);
}

/** What the person deleted in the app, here or on another Mac: off the account, and a copy still here is taken away, never sent up. */
async function carryDeleted(storage, call, name, {here, there, done, gone, others, result}) {
  const tag = tagOf(gone, name);
  if (tag && (await others()).some(id => id.startsWith(tag))) {   // the tag is 8 characters of an interview's id, and another interview still here starts the same: nothing is deleted for good
    if (here) aside(storage, name);
    delete done.files[name];
    return;
  }
  for (const part of there?.parts || []) await call(storage, 'files', 'delete', {name: part, ...over(there, part)});
  if (here) takeAway(storage, name);
  dropCopies(storage, name);
  delete done.files[name];
  if (there) result.up.push(name);
}

/** One name: what the person deleted in the app goes both ways; else the two sides are settled and the book notes what both hold. */
async function carryOne(storage, call, name, {here, there, done, gone, deleted, noted, others, may, result}) {
  const mine = here?.sig, theirs = there?.sig;
  if (covers(gone, name)) return carryDeleted(storage, call, name, {here, there, done, gone, others, result});
  if (mine === theirs) { if (mine) done.files[name] = mine; else delete done.files[name]; return; }
  const removed = deleted.some(each => each === name || each.startsWith(`${name}.piece-`));
  const {went, sig} = await settle(storage, call, name, {here, there, last: done.files[name], may, removed, seen: done.seen, was: done.lists[name]?.[1], held: done.kept[name], noted: noted.includes(name)});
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
  let account, deleted;
  try { account = await accountFiles(storage, call); deleted = await deletedThere(storage, call, local, account); } catch (error) { result.failed.push({name: 'files', error: String(error?.message || error)}); return; }
  result.failed.push(...unread.map(name => ({name, error: 'could not be read'})));
  Object.assign(done, {lists: done.lists || {}, kept: done.kept || {}});
  const others = interviewIds(storage, call);
  const noted = openRemovals(storage, local);
  for (const name of new Set([...local.keys(), ...account.keys(), ...Object.keys(done.files)].filter(each => !within(unread, each) && carries(each)))) {
    const here = local.get(name), there = account.get(name);
    await one(name, () => carryOne(storage, call, name, {here, there, done, gone, deleted, noted, others, may, result}));
    endRemoval(storage, name, {done, noted});
    noteList(storage, name, done);
  }
}
