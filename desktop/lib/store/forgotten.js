// What the person deleted in the app and the account may still hold: names, not files. `interviews/<id>/` is a whole draft folder, `recordings/*[tag]` every recording of one interview.
// Invariants: only the app's own Delete and Discard write here, so a file that is merely missing deletes nothing; the list stays, so a delete made offline, during a move
// or before a restart still reaches the account, and it goes to the account too so another Mac does not send a deleted file up again. lib/store/carry.js applies it.
import fs from 'node:fs';
import {writePrivate} from '../private-file.js';

const FILE = 'account-forgotten.json';

/** -> the names kept in account-forgotten.json; [] when there is no such file or it cannot be read (then nothing is deleted). */
export function forgotten(storage) {
  try { const {entries} = JSON.parse(fs.readFileSync(storage.path(FILE), 'utf8')); return Array.isArray(entries) ? entries.filter(each => typeof each === 'string') : []; } catch { return []; }
}

/** Adds `entries` to the list; empty ones and those already there change nothing. Throws when the file cannot be written. */
export function forget(storage, ...entries) {
  const held = forgotten(storage), all = [...new Set([...held, ...entries.filter(Boolean)])].sort();
  if (all.length === held.length) return;
  writePrivate(storage.path(FILE), JSON.stringify({entries: all}));
}

const REMOVED = 'account-removals.json';

/** -> the files the app itself took away here (a CV's or a letter's), not yet carried. A file merely missing is never one of them. */
export function removals(storage) {
  try { const {names} = JSON.parse(fs.readFileSync(storage.path(REMOVED), 'utf8')); return Array.isArray(names) ? names : []; } catch { return []; }
}

/** Notes that the app removed `name` (its path under the data folder). Throws when the note cannot be written. */
export function noteRemoval(storage, name) {
  const held = removals(storage);
  if (!held.includes(name)) writePrivate(storage.path(REMOVED), JSON.stringify({names: [...held, name]}));
}

/** The note on `name` is done with: carried, or the file is there again. */
export function removalDone(storage, name) {
  const held = removals(storage);
  if (held.includes(name)) writePrivate(storage.path(REMOVED), JSON.stringify({names: held.filter(each => each !== name)}));
}

// A tag is an interview's whole id (32 characters, 36 with dashes) or, on an older name, its first 8.
// An entry that names anything else (a row from the account is data) covers nothing.
export const covers = (entries, name) => entries.some(each => (/^interviews\/[^/]+\/$/.test(each) && name.startsWith(each))
  || (/^recordings\/\*\[[^\]/]{1,36}\]$/.test(each) && name.startsWith('recordings/') && name.includes(each.slice('recordings/*'.length))));

/** The tag of an entry that names a recording by its interview's tag, or '' when `name` is not covered by one. */
export const tagOf = (entries, name) => (name.startsWith('recordings/') && entries.find(each => /^recordings\/\*\[[^\]/]{1,36}\]$/.test(each) && name.includes(each.slice('recordings/*'.length)))?.slice('recordings/*['.length, -1)) || '';
