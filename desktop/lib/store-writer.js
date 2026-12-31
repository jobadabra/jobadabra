// Which computer writes the account's copy on our servers: a writer id and secret of this computer alone, sent beside the install's own proof on the copy's routes.
// Why (31 Dec 2026): an export with keys carries the install number and device secret, so two computers were one to our server and both wrote the same copy.
// Design: both are worked out from the device secret and this machine's id, and kept nowhere: nothing for an export or backup to carry, or for an import or reset to lose.
// Why (31 Dec 2026, Codex on #5522): a sealed writer file beside the data folder could not be opened after an import on Windows, whose sealing key lives in that folder.
// Invariants: no machine id or no readable device secret sends nothing (the site refuses: fail closed). Neither the secrets nor the machine id is logged or sent.
// Contract: jobadabra-web api/store-sync.js (x-store-writer 32 hex, x-store-writer-secret 64 hex). Guard: test/unit/main/store-writer.test.js.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {deviceSecret} from './device-secret.js';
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

/** The headers that name this computer as a writer -> {'x-store-writer', 'x-store-writer-secret'}, the same every time on one computer; {} when they cannot be had (the site then refuses). */
export function writerHeaders(storage, {machine = machineId} = {}) {
  try {
    const here = isTwin() ? '' : machine(), secret = here ? deviceSecret(storage) : '';   // the twin runs on a copy of the owner's folder: it never writes their copy
    if (!secret) return {};
    const derived = what => crypto.createHmac('sha256', secret).update(`jobadabra-store-writer:${what}:${here}`).digest('hex');
    return {'x-store-writer': derived('id').slice(0, 32), 'x-store-writer-secret': derived('secret')};
  } catch { return {}; }
}
