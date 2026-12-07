// Guard: privacy — a secret the app saves on a Mac never reaches a command line: without it `security add-generic-password -w <secret>`
// comes back, and other programs on the computer can read the secret while it runs (owner, 8 Dec 2026: "Separate small PR now
// (Recommended)"; the engine's half is src/secret_store.py, proven against the real `security` on CI's macOS runner).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as keychain from '../../../lib/keychain.js';
import {fakeSecurity} from '../../fake-security.js';

const LONG = `ya29.${'a0Ad52N3'.repeat(40)} "quoted" back\\slash $HOME \`cmd\` it's`;   // past getpass(3)'s 128 characters, every quoting hazard
const options = exec => ({account: 'jobadabra', label: 'Jobadabra: "x"', comment: 'email=a@example.com job=https://x.example/?a="1"', env: {}, exec, platform: 'darwin'});

test('the secret goes on stdin whole, never in a command line', () => {
  const fake = fakeSecurity();
  assert.equal(keychain.write('jobadabra.example.token', LONG, options(fake.exec)), true);
  assert.equal(fake.items['jobadabra.example.token|jobadabra'], LONG);
  assert.deepEqual(fake.calls.filter(call => call.args.some(word => word.includes('a0Ad52N3'))), []);
});

test('a save the Keychain did not keep answers false; a line break is refused before anything runs', () => {
  assert.equal(keychain.write('jobadabra.example.token', LONG, options(fakeSecurity({keeps: false}).exec)), false);
  const fake = fakeSecurity();
  assert.equal(keychain.write('jobadabra.example.token', 'one\nadd-generic-password -a x -s y -w z', options(fake.exec)), false);
  assert.deepEqual(fake.calls, []);
});
