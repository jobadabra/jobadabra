// Always on leaves with the data (lib/hosted-search.js leave, called by lib/system-handlers.js at a reset and an import).
// Why (owner, 2 Dec 2026): an import set the old data aside with Always on still on, and our servers mailed a stale test profile's jobs for two weeks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {keepsOnImport, leave, leftoverOf, reconcile, retryLeft, state} from '../../../lib/hosted-search.js';

const FREE = 'JPF1.install-aaaa1.0123456789abcdef0123456789abcdef';
function store(settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-leave-')), mine = {...settings};
  return box(dir, mine, {ANTHROPIC_API_KEY: FREE});
}
// A storage over one folder: settings and secrets kept in files there, so a folder opened again with at() sees what was saved.
function box(dir, mine = null, keys = null) {
  fs.mkdirSync(dir, {recursive: true});
  const file = name => path.join(dir, name), read = name => { try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return {}; } };
  if (mine) fs.writeFileSync(file('settings.json'), JSON.stringify(mine));
  if (keys) fs.writeFileSync(file('secrets.json'), JSON.stringify(keys));
  return {dir, settings: () => read('settings.json'), saveSettings: patch => fs.writeFileSync(file('settings.json'), JSON.stringify({...read('settings.json'), ...patch})),
    secret: name => read('secrets.json')[name] || '', setSecret: (name, value) => fs.writeFileSync(file('secrets.json'), JSON.stringify({...read('secrets.json'), [name]: value})),
    path: file, at: other => box(other)};
}
function site(routes) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const key = `${init.method || 'GET'} ${new URL(url).pathname}`;
    calls.push({key, body: init.body && JSON.parse(init.body)});
    const answer = typeof routes[key] === 'function' ? routes[key]() : routes[key];
    return answer ? Response.json(answer) : Response.json({ok: false}, {status: 404});
  };
  return {calls, fetcher};
}

test('data with Always on on erases it on our servers and turns it off before it leaves', async () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com', copiedAt: '2026-11-17T12:49:39Z'}}), s = site({'DELETE /api/hosted/data': {ok: true, receipt: 'r1'}, 'PUT /api/hosted/schedule': {ok: true}});
  assert.deepEqual(await leave(st, {fetcher: s.fetcher}), {ok: true, receipt: 'r1'});
  assert.deepEqual(s.calls.map(c => c.key), ['DELETE /api/hosted/data', 'PUT /api/hosted/schedule']);
  assert.deepEqual(s.calls[1].body, {on: false});
  assert.equal(state(st).on, false);
});

test('data that never used Always on calls nothing', async () => {
  const s = site({});
  assert.deepEqual(await leave(store(), {fetcher: s.fetcher}), {ok: true, skipped: true});
  assert.equal(s.calls.length, 0);
});

test('a site that does not answer never holds the reset: leave gives up after its wait', async () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com'}}), started = Date.now();
  const done = await leave(st, {wait: 50, fetcher: () => new Promise(() => {})});
  assert.deepEqual(done, {ok: false, error: 'no answer in time', kept: true});
  assert.ok(Date.now() - started < 2000);
});

test('a leave that failed keeps the key beside the data and a later start turns it off, then forgets the key', async () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com'}});
  const down = site({});
  assert.equal((await leave(st, {fetcher: down.fetcher})).kept, true);
  assert.ok(fs.existsSync(leftoverOf(st.dir)));
  st.saveSettings({hostedSearch: {on: false}});   // the folder now holds the new data (an import or a fresh setup)
  assert.equal((await retryLeft(st, {fetcher: down.fetcher})).ok, false);   // still down: kept for the next start
  assert.ok(fs.existsSync(leftoverOf(st.dir)));
  const up = site({'DELETE /api/hosted/data': {ok: true, receipt: 'r2'}, 'PUT /api/hosted/schedule': {ok: true}});
  assert.equal((await retryLeft(st, {fetcher: up.fetcher})).ok, true);
  assert.deepEqual(up.calls.map(c => c.key), ['DELETE /api/hosted/data', 'PUT /api/hosted/schedule']);
  assert.equal(fs.existsSync(leftoverOf(st.dir)), false);
  assert.deepEqual(await retryLeft(st, {fetcher: up.fetcher}), {ok: true, skipped: true});
});

test('the reset and the import call leave before the restart; the import keeps an Always on with the same key', () => {
  const source = fs.readFileSync(new URL('../../../lib/system-handlers.js', import.meta.url), 'utf8');
  const resetAt = source.indexOf("reset.request(storage.dir)"), importAt = source.indexOf("restartApp('import')");
  const leaves = [...source.matchAll(/hosted\.leave\(storage\)/g)].map(m => m.index);
  assert.equal(leaves.length, 2);
  assert.ok(leaves[0] < resetAt && leaves[1] > resetAt && leaves[1] < importAt);
  assert.match(source.slice(source.lastIndexOf('\n', leaves[1]), leaves[1]), /!hosted\.keepsOnImport\(storage, reset\.stagedOf\(storage\.dir\), reset\.KEYS_FILE\)/);
  assert.match(fs.readFileSync(new URL('../../../lib/hosted-handlers.js', import.meta.url), 'utf8'), /hosted\.retryLeft\(storage\)/);
});

test('data that says on while our servers hold nothing (reset, then its own export imported) is switched on again at start', async () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com', hoursSent: 24}});
  const s = site({'GET /api/hosted/schedule': {ok: true, schedule: null}, 'PUT /api/hosted/schedule': {ok: true}, 'PUT /api/hosted/config': {ok: true}});
  assert.equal((await reconcile(st, {fetcher: s.fetcher})).restored, true);
  assert.deepEqual(s.calls.map(c => c.key), ['GET /api/hosted/schedule', 'PUT /api/hosted/schedule', 'PUT /api/hosted/config']);
  assert.equal(s.calls[1].body.email, 'a@example.com');
  const live = site({'GET /api/hosted/schedule': {ok: true, schedule: {state: 'on'}}});
  assert.deepEqual(await reconcile(st, {fetcher: live.fetcher}), {ok: true});
  assert.equal(live.calls.length, 1);
  const down = site({});
  assert.equal((await reconcile(st, {fetcher: down.fetcher})).ok, false);   // no answer: nothing switched
  assert.deepEqual(await reconcile(store(), {fetcher: down.fetcher}), {ok: true, skipped: true});
});

test('a kept turn-off for the same key is dropped, not sent, once that data is back and on', async () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com'}});
  await leave(st, {fetcher: site({}).fetcher});   // offline: kept
  assert.ok(fs.existsSync(leftoverOf(st.dir)));
  const s = site({'DELETE /api/hosted/data': {ok: true}, 'PUT /api/hosted/schedule': {ok: true}});
  assert.equal((await retryLeft(st, {fetcher: s.fetcher})).same, true);
  assert.equal(s.calls.length, 0);
  assert.equal(fs.existsSync(leftoverOf(st.dir)), false);
});

test('an import keeps Always on only when it brings the same key with Always on on, from keys.json or its sealed keys', () => {
  const st = store({hostedSearch: {on: true, email: 'a@example.com'}});
  const staged = (settings, {sealed = null, plain} = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-staged-'));
    box(dir, settings, sealed);
    if (plain !== undefined) fs.writeFileSync(path.join(dir, 'keys.json'), plain);
    return dir;
  };
  const on = {hostedSearch: {on: true, email: 'a@example.com'}}, off = {hostedSearch: {on: false}};
  assert.equal(keepsOnImport(st, staged(on, {sealed: {ANTHROPIC_API_KEY: FREE}})), true);                 // this Mac's own export
  assert.equal(keepsOnImport(st, staged(on, {plain: JSON.stringify({ANTHROPIC_API_KEY: FREE})})), true);   // another Mac: sealed open as '', keys.json brings it
  assert.equal(keepsOnImport(st, staged(off, {sealed: {ANTHROPIC_API_KEY: FREE}})), false);                // same key, Always on off in the import
  assert.equal(keepsOnImport(st, staged(on, {plain: '{not json'})), false);                                // a broken keys.json and no sealed key
  assert.equal(keepsOnImport(st, staged(on, {plain: JSON.stringify({ANTHROPIC_API_KEY: 'JPF1.other.key'})})), false);   // another install's key
  assert.equal(keepsOnImport(st, staged(on)), false);                                                       // no key at all
});
