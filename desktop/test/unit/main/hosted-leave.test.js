// Always on leaves with the data (lib/hosted-search.js leave, called by lib/system-handlers.js at a reset and an import).
// Why (owner, 2 Dec 2026): an import set the old data aside with Always on still on, and our servers mailed a stale test profile's jobs for two weeks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {leave, state} from '../../../lib/hosted-search.js';
import {strictSetSecret} from '../../strict-set-secret.js';

const FREE = 'JPF1.install-aaaa1.0123456789abcdef0123456789abcdef';
function store(settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-leave-')), mine = {...settings};
  return {dir, settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: name => (name === 'ANTHROPIC_API_KEY' ? FREE : ''), setSecret: strictSetSecret(), path: name => path.join(dir, name)};
}
function site(routes) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const key = `${init.method || 'GET'} ${new URL(url).pathname}`;
    calls.push({key, body: init.body && JSON.parse(init.body)});
    return routes[key] ? Response.json(routes[key]) : Response.json({ok: false}, {status: 404});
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
  assert.deepEqual(done, {ok: false, error: 'no answer in time'});
  assert.ok(Date.now() - started < 2000);
});

test('the reset and the import call leave before the restart; the import keeps an Always on with the same key', () => {
  const source = fs.readFileSync(new URL('../../../lib/system-handlers.js', import.meta.url), 'utf8');
  const resetAt = source.indexOf("reset.request(storage.dir)"), importAt = source.indexOf("restartApp('import')");
  const leaves = [...source.matchAll(/hosted\.leave\(storage\)/g)].map(m => m.index);
  assert.equal(leaves.length, 2);
  assert.ok(leaves[0] < resetAt && leaves[1] > resetAt && leaves[1] < importAt);
  assert.match(source.slice(source.lastIndexOf('\n', leaves[1]), leaves[1]), /keyOf\(storage\.at\(reset\.stagedOf\(storage\.dir\)\)\) !== hosted\.keyOf\(storage\)/);
});
