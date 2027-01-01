// Guard: data. After the move to our servers the app writes nothing to Notion (a change there would be lost), and no move starts over a running Apply with Claude session.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {upload} from '../../../lib/files.js';
import * as pause from '../../../lib/moving-pause.js';
import {call} from '../../../lib/notion-core.js';

const LIB = new URL('../../../lib/', import.meta.url);

test('moved: every write is refused and reading goes on', async () => {
  const sent = [], fetcher = async (url, {method}) => { sent.push(method); return {ok: true, status: 200, json: async () => ({})}; };
  pause.movedWhen(() => true);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moved-write-')), 'cv.pdf');
  fs.writeFileSync(file, 'made up');
  for (const [method, route] of [['POST', 'pages'], ['PATCH', 'pages/1'], ['DELETE', 'blocks/1'], ['POST', 'file_uploads']]) await assert.rejects(call('t', method, route, {}, fetcher), {moved: true});
  await assert.rejects(upload('t', file, 'cv.pdf', fetcher), {moved: true});
  assert.deepEqual(sent, []);
  await call('t', 'GET', 'pages/1', undefined, fetcher); await call('t', 'POST', 'databases/1/query', {}, fetcher); await call('t', 'POST', 'search', {}, fetcher);
  assert.deepEqual(sent, ['GET', 'POST', 'POST']);
  pause.movedWhen(() => false);
  await call('t', 'PATCH', 'pages/1', {}, fetcher);
  assert.equal(sent.length, 4, 'not moved: as before');
});

test('only two files reach Notion, and both refuse after the move', () => {
  const named = fs.readdirSync(LIB, {recursive: true}).filter(name => /\.(c|m)?js$/.test(name) && /Notion-Version/.test(fs.readFileSync(new URL(name, LIB), 'utf8'))).sort();   // every request to Notion must send that header
  assert.deepEqual(named, ['files.js', 'notion-core.js'], 'a new caller goes through notion-core call()');
  for (const name of named) assert.match(fs.readFileSync(new URL(name, LIB), 'utf8'), /refuseWrite\(\)/, name);
});
