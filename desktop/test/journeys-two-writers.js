// Journey: one export opened on a second computer, both sync; only one of them writes the account's copy (31 Dec 2026).
// Why: the export carries the install number and device secret, so the site took both computers as one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

test('scenario: a second computer opened from the export syncs after the first, and is refused', async () => {
  const {call} = await import('../lib/hosted-search.js'), {createStorage} = await import('../lib/storage.js');
  const plain = {encrypt: value => value, decrypt: value => value};
  const computer = () => createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-two-')), 'Jobadabra'), plain);
  let writer = '';
  const fetcher = async (_url, init) => {   // the site (jobadabra-web #912): the first to sync writes, anyone else is "taken"
    const name = init.headers['x-store-writer'] || '';
    writer ||= name;
    return new Response(JSON.stringify(name && name === writer ? {ok: true} : {ok: false, error: 'taken'}), {status: name && name === writer ? 200 : 409});
  };
  const sync = (storage, machine) => call(storage, '/api/store/sync', {method: 'POST', body: {}, fetcher, machine: () => machine, key: 'JPF1.11111111-1111-4111-8111-111111111111.abcdef'});
  const first = computer(), second = computer();
  first.setSecret('DEVICE_SECRET', 'a'.repeat(64));
  fs.cpSync(first.dir, second.dir, {recursive: true});   // the export, opened on another machine: every secret the same
  assert.equal((await sync(first, 'FIRST-MACHINE')).ok, true);
  assert.deepEqual([(await sync(second, 'SECOND-MACHINE')).error, (await sync(first, 'FIRST-MACHINE')).ok], ['taken', true]);
});
