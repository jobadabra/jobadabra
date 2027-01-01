// Brings here what the account holds of the person's own files and this computer lacks: recorded calls, the forms' answers, the CV's other versions. Before the way back (lib/server-move-back.js),
// which may be made on another computer than the one they came from. A file over the site's limit lies there in pieces (src/stores/move_own.py pieces) and is put together again.
// Invariants: a file that is here is never touched (carry.js settles those that change); a name that is not the person's own (data-sorted.js) is never written; a file with a piece missing is a failure, never half a file.
// Guard: test/unit/main/bring-files.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {carries} from './carried-files.js';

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

/** -> {brought: [name], failed: [{name, error}]}. `call`: the engine (lib/store/engine.js). */
export async function bringFiles(storage, {call}) {
  const result = {brought: [], failed: []};
  if (await call(storage, 'sync', 'refresh') === false) return {brought: [], failed: [{name: 'refresh', error: 'the account could not be read'}]};   // never: an account not read holds nothing
  const mine = (await call(storage, 'files', 'list')).map(file => file.name).filter(carries);
  for (const [name, parts] of wholeFiles(mine)) {
    const file = path.join(storage.dir, name), half = `${file}.private-tmp`;
    if (fs.existsSync(file)) continue;
    try {
      if (!parts) throw new Error('a piece is missing');
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.rmSync(half, {force: true});
      for (const part of parts) {
        const piece = `${half}-piece`;
        if (!await call(storage, 'files', 'get', {name: part, path: piece})) throw new Error('not there any more');
        fs.appendFileSync(half, fs.readFileSync(piece), {mode: 0o600});
        fs.rmSync(piece);
      }
      fs.renameSync(half, file);
      result.brought.push(name);
    } catch (error) { result.failed.push({name, error: String(error?.message || error)}); fs.rmSync(half, {force: true}); fs.rmSync(`${half}-piece`, {force: true}); }
  }
  return result;
}
