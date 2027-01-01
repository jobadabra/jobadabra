// A person's own change is noted with its time (lib/person-changes.js): only theirs, only with the server store on, only what went through.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {changes, FILE, forget, MAX, note, prune, theirs} from '../../../lib/person-changes.js';
import {exported} from '../../../lib/reset.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const computer = () => { const files = {}; return {files, readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }}; };
const ON = {env: {JOBADABRA_SERVER_STORE: '1'}};

test('a change is noted with its value and time, field by field; nothing with the store off', () => {
  const mac = computer();
  note(mac, 'u', {status: 'dismissed'}, {env: {JOBADABRA_SERVER_STORE: '0'}});
  assert.deepEqual(changes(mac), {});
  note(mac, 'u', {status: 'dismissed', stage: 'Dismissed'}, {...ON, now: () => 1000});
  note(mac, 'u', {stage: 'Interview scheduled', status: undefined}, {...ON, now: () => 2000});
  assert.deepEqual(changes(mac).u, {status: {value: 'dismissed', at: 1000}, stage: {value: 'Interview scheduled', at: 2000}});
});

test('the oldest jobs go, a damaged file is read as nothing known, and an export carries the file', () => {
  const mac = computer();
  mac.files[FILE] = JSON.stringify(Object.fromEntries(Array.from({length: MAX}, (_, i) => [`u${i}`, {}])));
  note(mac, 'new', {stage: 'Applied'}, ON);
  assert.deepEqual([Object.keys(changes(mac)).length, 'u0' in changes(mac), 'new' in changes(mac)], [MAX, false, true]);
  mac.files[FILE] = '{broken';
  assert.deepEqual(changes(mac), {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-'));
  fs.writeFileSync(path.join(dir, FILE), '{}');
  assert.deepEqual(exported(dir), [FILE]);
  fs.rmSync(dir, {recursive: true, force: true});
});

test("only a write the caller calls the person's own is noted, and only when it went through; its answer is unchanged", () => {
  const mac = computer(), done = {ok: true, stage: 'Applied'}, was = process.env.JOBADABRA_SERVER_STORE;
  process.env.JOBADABRA_SERVER_STORE = '1';
  try {
    assert.equal(theirs(mac, 'u', undefined, done, {stage: 'Applied'}), done);
    theirs(mac, 'u', 'you', {ok: false}, {stage: 'Applied'});
    assert.deepEqual(changes(mac), {});
    theirs(mac, 'u', 'you', done, {stage: 'Applied'});
    assert.equal(changes(mac).u.stage.value, 'Applied');
    assert.equal(theirs({readText: () => '', writeText: () => { throw new Error('full disk'); }}, 'u', 'you', done, {stage: 'Applied'}), done);
  } finally { if (was === undefined) delete process.env.JOBADABRA_SERVER_STORE; else process.env.JOBADABRA_SERVER_STORE = was; }
});

// Each link's one key: a tracking tail is the same job (lib/store-push-read.js readLinks).
const links = async (_storage, urls) => Object.fromEntries(urls.map(url => [url, url.split('?')[0]]));
const noted = (...urls) => { const mac = computer(); for (const url of urls) note(mac, url, {stage: 'Dismissed'}, ON); return mac; };

const failing = async () => { throw new Error('engine'); };

test("a deleted job's link leaves the file, under every spelling of it; with no links to be had, only the link itself, never another job's note", async () => {
  const mac = noted('a', 'a?utm=1', 'b');
  await forget(mac, 'a', {links});
  assert.deepEqual(Object.keys(changes(mac)), ['b']);
  const other = noted('a', 'a?utm=1', 'b');
  await forget(other, 'a', {links: failing});
  assert.deepEqual(Object.keys(changes(other)).sort(), ['a?utm=1', 'b']);
  await forget(other, 'a', {links: async () => ({})});   // no key for any of them is not one key
  assert.deepEqual(Object.keys(changes(other)).sort(), ['a?utm=1', 'b']);
});

test('after a clear only the notes of jobs still in the store stay; one written meanwhile is not lost', async () => {
  const mac = noted('kept', 'found?utm=1', 'cleared');
  const tables = async () => { note(mac, 'new', {status: 'saved'}, ON); return {applications: [{url_key: 'kept'}], matches: [{url_key: 'found'}]}; };
  await prune(mac, {tables, links});
  assert.deepEqual(Object.keys(changes(mac)).sort(), ['found?utm=1', 'kept', 'new']);
});

test('a clear that cannot look takes no note, and neither does a link with no key', async () => {
  for (const readers of [{tables: failing, links}, {tables: async () => ({}), links: failing}, {tables: async () => ({}), links: async () => ({})}]) {
    const mac = noted('a', 'b');
    await prune(mac, readers);
    assert.deepEqual(Object.keys(changes(mac)), ['a', 'b']);
  }
});
