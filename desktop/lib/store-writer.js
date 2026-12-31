// Which computer writes the account's copy on our servers: a writer id and secret of this computer alone, sent beside the install's own proof on the copy's routes.
// Why (31 Dec 2026): an export with keys carries the install number and device secret, so two computers were one to our server and both wrote the same copy.
// Invariants: the file sits beside the data folder, never in it (an import or reset swaps that folder), so no export or backup carries it; it is tied to this machine, so a cloned disk makes its own;
// no machine id, or a secret that cannot be opened now, sends nothing (the site refuses: fail closed) and never replaces what is kept. The secret is never logged.
// Contract: jobadabra-web api/store-sync.js (x-store-writer 32 hex, x-store-writer-secret 64 hex). Guard: test/unit/main/store-writer.test.js.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {writePrivate} from './private-file.js';
import {isTwin} from './twin.js';

const run = (file, args) => execFileSync(file, args, {encoding: 'utf8', timeout: 5000, windowsHide: true});
const READERS = {
  darwin: () => /"IOPlatformUUID" = "([^"]+)"/.exec(run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice']))?.[1],
  win32: () => /MachineGuid\s+REG_SZ\s+(\S+)/.exec(run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64']))?.[1],
  linux: () => fs.readFileSync('/etc/machine-id', 'utf8').trim(),
};
let read = '';
/** The operating system's id of this machine -> string, or '' when it cannot be read. Kept here only as a hash, never sent. */
export function machineId() {
  try { read ||= READERS[process.platform]?.() || ''; } catch { /* asked again next time */ }
  return read;
}

/** Where this computer's writer is kept -> a path beside the data folder `dir`. */
export const writerFile = dir => path.join(path.dirname(dir), `${path.basename(dir)}.writer.json`);

/** The headers that name this computer as a writer -> {'x-store-writer', 'x-store-writer-secret'}, made on first use; {} when they cannot be had (the site then refuses). */
export function writerHeaders(storage, {machine = machineId} = {}) {
  try {
    const here = isTwin() ? '' : machine();   // the twin runs on a copy of the owner's folder: it never writes their copy
    if (!here) return {};
    const tag = crypto.createHash('sha256').update(`jobadabra-store-writer:${here}`).digest('hex');
    const file = writerFile(storage.dir);
    let kept = null;
    try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (error) { if (error.code && error.code !== 'ENOENT') return {}; }
    if (kept?.machine !== tag) {
      kept = {machine: tag, id: crypto.randomBytes(16).toString('hex'), secret: storage.seal(crypto.randomBytes(32).toString('hex'))};
      writePrivate(file, JSON.stringify(kept) + '\n');
    }
    const secret = storage.unseal(kept.secret);
    return /^[0-9a-f]{32}$/.test(kept.id) && /^[0-9a-f]{64}$/.test(secret) ? {'x-store-writer': kept.id, 'x-store-writer-secret': secret} : {};
  } catch { return {}; }
}
