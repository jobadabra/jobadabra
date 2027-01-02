// Guard: data — on a moved computer an edit of the search never saves over a lost settings file from nothing: the account's is brought back first, or nothing is saved (lib/store/lost-settings.js).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {editLists} from '../../../lib/strategy-edit.js';
import {addRoles, keepInAccount, loosen, retune, setDailyTarget} from '../../../lib/strategy-settings.js';
import {bringLostSettings} from '../../../lib/store/lost-settings.js';
import {carry} from '../../../lib/store/carry.js';
import {cacheFolder} from '../../../lib/store/text-files.js';

const plain = {encrypt: value => Buffer.from(value).toString('base64'), decrypt: value => Buffer.from(value, 'base64').toString()};
const SEARCH = {target_roles: [{title: 'made-up role'}], locations: {top_tier: ['nowhereville']}, title_exclude_keywords: ['lead']};
const PREFERENCES = {made_up: 'kept', daily_applications_target: 2};

/** A moved computer whose settings are on a made-up account, then lost here. */
async function lost() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-save-')), plain);
  storage.setSecret('JOBADABRA_DEVICE_ACCOUNT', 'made-up-account');
  storage.saveSettings({store: 'server'});
  const files = new Map(), rows = new Map(), state = {offline: false};
  const call = async (_, entity, method, args = {}) => {
    if (entity === 'sync') return method === 'store' ? 'first' : !state.offline;
    if (entity === 'interviews') return [];
    if (entity === 'settings') return method === 'get' ? structuredClone(rows.get(args.id) ?? null) : void rows.set(args.id, structuredClone(args.data));
    if (method === 'held') return [...files].map(([name, data]) => ({name, sha256: createHash('sha256').update(data).digest('hex'), rev: 1}));
    if (method === 'gone') return [];
    if (method === 'put') return void files.set(args.name, fs.readFileSync(args.path).subarray(args.from, args.from + args.size));
    if (method === 'delete') return void files.delete(args.name);
    fs.writeFileSync(args.path, files.get(args.name));
    return true;
  };
  storage.writeText('config/search.json', JSON.stringify(SEARCH));
  storage.writeText('config/preferences.json', JSON.stringify(PREFERENCES));
  await carry(storage, {call, cache: cacheFolder(storage, 'made-up-account'), boards: async () => [], agreed: () => true});
  for (const name of ['search.json', 'preferences.json']) fs.rmSync(path.join(storage.dir, 'config', name));
  const read = name => { try { return JSON.parse(storage.readText(`config/${name}.json`)); } catch { return null; } };
  return {storage, state, read, deps: {call, run: async () => ({code: 0, stdout: ''})}};
}
const EDITS = {
  'an edited list': it => editLists(it.storage, {places: {add: ['Elsewhere']}}, it.deps),
  'added roles': it => addRoles(it.storage, ['another role'], it.deps),
  'the daily target': it => setDailyTarget(it.storage, 7, it.deps),
  'a loosened filter': it => loosen(it.storage, {excludes: ['lead']}, it.deps),
  'a tuned strategy': it => retune(it.storage, [{kind: 'exclude_title', fragment: 'intern', label: 'intern'}], it.deps),
  'a rebuilt strategy': it => keepInAccount(it.storage, {preferences: {digest_min_score: 60}, contact: {}, profile_markdown: 'made up', answers_markdown: ''}, ['filters'], {page: () => ({write: async () => {}})}, it.deps),
};

for (const [what, edit] of Object.entries(EDITS)) {
  test(`${what}: the account's file is brought back, then changed`, async () => {
    const it = await lost();
    await edit(it);
    assert.match(JSON.stringify(it.read('search')), /made-up role/);
    assert.match(JSON.stringify(it.read('search')), /nowhereville/);
    assert.equal(it.read('preferences').made_up, 'kept');
  });
  test(`${what}: offline, nothing is saved`, async () => {
    const it = await lost();
    it.state.offline = true;
    await assert.rejects(edit(it), /could not reach our servers/);
    assert.equal(it.read('search'), null);
    assert.equal(it.read('preferences'), null);
  });
}

test('while a move is on, nothing is carried and nothing is saved', async () => {
  const it = await lost();
  let asked = 0;
  await assert.rejects(bringLostSettings(it.storage, {call: async (...said) => { asked += 1; return it.deps.call(...said); }, moving: () => true}), /could not reach our servers/);
  assert.deepEqual([asked, it.read('search')], [0, null]);
});
