// When a person themselves saved, dismissed, applied to or moved a job: the time, so their newer choice can win in the account's copy on our servers (off with it).
// Why (31 Dec 2026): a row only has when anything last changed it, which the program's own writes move too; with the record of what was sent lost, the copy kept its older value.
// Invariants: noted only for a person's own act, only with the server store on, only after the write went through; a program's write is never noted, and an unknown time stays unknown.
// In the data folder, so an export and an import carry it. A caller says it is the person's own act with `{by: 'you'}` (lib/pipeline-commands.js). Guard: test/unit/main/person-changes.test.js.
import {storeOn} from './store-consent.js';

export const FILE = 'person-changes.json';
export const MAX = 5000;   // jobs remembered; the oldest go

/** {url: {stage?: {value, at}, status?: {value, at}}}. */
export const changes = storage => { try { return JSON.parse(storage.readText(FILE)) || {}; } catch { return {}; } };

/**
 * Notes that the person set `values` ({stage?, status?}; empty ones are left out) on the job at `url`, with the time, in FILE in the data folder.
 * Does nothing with the server store off or with nothing to note; only the last MAX jobs are kept. Throws when the file cannot be written. -> nothing.
 */
export function note(storage, url, values, {now = Date.now, env = process.env} = {}) {
  const set = Object.entries(values).filter(([, value]) => value);
  if (!storeOn(env) || !url || !set.length) return;
  const all = changes(storage), {[url]: was, ...rest} = all, at = now();
  const kept = Object.entries(rest).concat([[url, {...was, ...Object.fromEntries(set.map(([field, value]) => [field, {value, at}]))}]]);
  storage.writeText(FILE, JSON.stringify(Object.fromEntries(kept.slice(-MAX))));
}

/** After a stage or status write: noted when the caller said it was the person's own act and it went through. A note that cannot be kept never undoes their press. -> result */
export function theirs(storage, url, by, result, values) {
  if (by === 'you' && result?.ok) try { note(storage, url, values); } catch { /* the time stays unknown */ }
  return result;
}
