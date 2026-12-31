// Guard: data — two computers moved with one export would both write the account's copy on our servers, each over the other.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {call} from '../../../lib/hosted-search.js';
import {createStorage} from '../../../lib/storage.js';
import {writerHeaders} from '../../../lib/store-writer.js';

const plain = {encrypt: value => `sealed:${value}`, decrypt: value => value.slice(7)};
const computer = (name, crypto = plain) => createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), `jp-writer-${name}-`)), 'Jobadabra'), crypto);
const of = id => ({machine: () => id});

// The site's rule (jobadabra-web #912): the first computer to sync is the writer; another, or one that names none, is refused.
const site = () => { let writer = null; return headers => {
  const id = headers['x-store-writer'], secret = headers['x-store-writer-secret'];
  if (!/^[0-9a-f]{32}$/.test(id || '') || !/^[0-9a-f]{64}$/.test(secret || '')) return 'taken';
  writer ??= `${id}:${secret}`;
  return writer === `${id}:${secret}` ? 'ok' : 'taken';
}; };

test('two computers from one export are two writers, and only the first to sync writes', () => {
  const old = computer('old'), fresh = computer('new'), server = site();
  old.setSecret('DEVICE_SECRET', 'a'.repeat(64));
  const first = writerHeaders(old, of('OLD-MACHINE'));
  fs.cpSync(old.dir, fresh.dir, {recursive: true});   // the export, opened on the other computer: the same secrets and settings
  const second = writerHeaders(fresh, of('NEW-MACHINE'));
  assert.notEqual(first['x-store-writer'], second['x-store-writer']);
  assert.deepEqual([server(first), server(second), server({})], ['ok', 'taken', 'taken']);
});

test('the same computer stays one writer through an import or reset, even when what seals its secrets changes', () => {
  const sealer = key => ({encrypt: value => `${key}:${value}`, decrypt: value => { if (!value.startsWith(`${key}:`)) throw new Error('another key'); return value.slice(key.length + 1); }});
  const before = computer('same', sealer('old'));
  before.setSecret('DEVICE_SECRET', 'b'.repeat(64));
  const was = writerHeaders(before, of('MACHINE'));
  fs.rmSync(before.dir, {recursive: true, force: true});   // Windows: the sealing key goes with the data folder
  const after = createStorage(before.dir, sealer('new'));
  after.setSecret('DEVICE_SECRET', 'b'.repeat(64));   // the export's keys, sealed again
  assert.deepEqual(writerHeaders(after, of('MACHINE')), was);
  assert.notEqual(writerHeaders(after, of('CLONE'))['x-store-writer'], was['x-store-writer']);
});

test('nothing is sent without a machine id or a readable device secret', () => {
  const storage = computer('none');
  assert.deepEqual(writerHeaders(storage, of('MACHINE')), {});   // no device secret yet
  storage.setSecret('DEVICE_SECRET', 'c'.repeat(64));
  assert.deepEqual(writerHeaders(storage, of('')), {});
});

test('only the routes of the copy carry the writer', async () => {
  const storage = computer('routes'), sent = {};
  storage.setSecret('DEVICE_SECRET', 'd'.repeat(64));
  const fetcher = async (url, init) => { sent[new URL(url).pathname] = 'x-store-writer' in init.headers; return new Response('{}'); };
  const routes = ['/api/store/sync', '/api/store/file', '/api/store/takeover', '/api/app/phone/store', '/api/hosted/restore/verify', '/api/store/consent', '/api/hosted/schedule'];
  for (const route of routes) await call(storage, route, {method: 'POST', body: {}, fetcher, machine: () => 'MACHINE', key: 'JPF1.11111111-1111-4111-8111-111111111111.abcdef'});
  assert.deepEqual(Object.values(sent), [true, true, true, true, true, false, false]);
});
