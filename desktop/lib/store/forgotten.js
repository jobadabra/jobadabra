// What the person deleted in the app and the account may still hold: names, not files. `interviews/<id>/` is a whole draft folder, `recordings/*[tag]` every recording of one interview.
// Invariants: only the app's own Delete and Discard write here, so a file that is merely missing deletes nothing; the list stays, so a delete made offline, during a move
// or before a restart still reaches the account, and it goes to the account too so another Mac does not send a deleted file up again. lib/store/carry.js applies it.
import fs from 'node:fs';

const FILE = 'account-forgotten.json';

export function forgotten(storage) {
  try { const {entries} = JSON.parse(fs.readFileSync(storage.path(FILE), 'utf8')); return Array.isArray(entries) ? entries.filter(each => typeof each === 'string') : []; } catch { return []; }
}

export function forget(storage, ...entries) {
  const held = forgotten(storage), all = [...new Set([...held, ...entries.filter(Boolean)])].sort();
  if (all.length === held.length) return;
  const file = storage.path(FILE), half = `${file}.private-tmp`;
  fs.writeFileSync(half, JSON.stringify({entries: all}), {mode: 0o600});
  fs.renameSync(half, file);
}

// An entry that names anything else (a row from the account is data) covers nothing.
export const covers = (entries, name) => entries.some(each => (/^interviews\/[^/]+\/$/.test(each) && name.startsWith(each))
  || (/^recordings\/\*\[[^\]/]{1,12}\]$/.test(each) && name.startsWith('recordings/') && name.includes(each.slice('recordings/*'.length))));
