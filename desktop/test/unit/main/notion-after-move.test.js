// Whether Notion still changes after the move (lib/notion-after-move.js): asked once a day, never before the move is done, and no answer is no news.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {notionChanges, rememberNotion, STAMPS} from '../../../lib/notion-after-move.js';

const DAY = 24 * 3600 * 1000;
test('asked once a day after the move, and a failed look keeps what was known', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-move-'));
  let settings = {serverMove: {state: 'commit', to: 'server'}}, answer = {code: 0, stdout: 'a line\n{"changed": 2}\n'}, asked = 0;
  const storage = {dir, path: name => path.join(dir, name), settings: () => settings, saveSettings: more => { settings = {...settings, ...more}; }, keptNotionKey: () => 'ntn_made_up'};
  const look = now => notionChanges(storage, {now, run: async () => { asked++; return answer; }});
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, STAMPS), '{"a": "10:00"}');
  rememberNotion(storage, dir);
  assert.deepEqual([await look(DAY * 10), asked], [0, 0], 'not before the account took over');
  settings.serverMove.state = 'done';
  assert.deepEqual([await look(DAY * 10), await look(DAY * 10 + 1), asked], [2, 2, 1]);
  answer = {code: 1, stdout: ''};
  assert.deepEqual([await look(DAY * 12), asked], [2, 2]);
  assert.deepEqual([await look(DAY * 12 + DAY / 48), asked], [2, 2], 'refused (the access was taken away): not asked again at once');
  assert.deepEqual([await look(DAY * 12 + DAY / 24 + 1), asked], [2, 3]);
  fs.rmSync(dir, {recursive: true});
});
