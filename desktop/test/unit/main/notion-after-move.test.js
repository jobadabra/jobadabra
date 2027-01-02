// Whether Notion still changes after the move (lib/notion-after-move.js): asked once a day, never before the move is done, and no answer is no news.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {notionChanges, rememberNotion, STAMPS} from '../../../lib/notion-after-move.js';

const DAY = 24 * 3600 * 1000;
test('asked once a day after the move; a warning stays until a look succeeds and finds nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-move-'));
  let settings = {serverMove: {state: 'commit', to: 'server'}}, answer = {code: 0, stdout: 'a line\n{"changed": 2}\n'}, asked = 0;
  const storage = {dir, path: name => path.join(dir, name), settings: () => settings, saveSettings: more => { settings = {...settings, ...more}; }, keptNotionKey: () => 'ntn_made_up'};
  const look = now => notionChanges(storage, {now, run: async () => { asked++; return answer; }});
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, STAMPS), '{"a": "10:00"}');
  rememberNotion(storage, dir);
  const kept = () => settings.serverMove.notionChanged;   // what the window says from: undefined nothing, null "couldn't check"
  assert.deepEqual([await look(DAY * 10), asked, kept()], [0, 0, undefined], 'not before the account took over');
  settings.serverMove.state = 'done';
  assert.deepEqual([await look(DAY * 10), await look(DAY * 10 + 1), asked], [2, 2, 1]);
  answer = {code: 1, stdout: ''};
  assert.deepEqual([await look(DAY * 12), asked, kept()], [2, 2, 2], 'a failed look keeps the warning');
  assert.deepEqual([await look(DAY * 12 + DAY / 48), asked], [2, 2], 'refused (the access was taken away): not asked again at once');
  answer = {code: 0, stdout: '{"changed": 0}\n'};
  assert.deepEqual([await look(DAY * 12 + DAY / 24 + 1), asked, kept()], [0, 3, 0], 'a look that finds nothing ends it');
  answer = {code: 1, stdout: ''};
  assert.deepEqual([await look(DAY * 14), kept()], [0, null], 'no warning before: said as not checked');
  answer = {code: 0, stdout: '{"changed": null}\n'};   // nothing seen, with a page inside a page: not all could be
  assert.deepEqual([await look(DAY * 16), kept()], [0, null], 'never said as nothing changed');
  settings.serverMove.notionChanged = 3;
  assert.deepEqual([await look(DAY * 18), kept()], [3, 3], 'an earlier warning stays');
  fs.rmSync(path.join(dir, 'data', 'notion-at-the-move.json'));
  delete settings.serverMove.notionChanged;
  await look(DAY * 20);
  assert.equal(kept(), null, 'nothing to compare with: said as not checked');
  // The one read is done and Notion refuses: the access was removed. No line, and asked again only at the daily time.
  settings.serverMove = {state: 'done', to: 'server', sentLookedAt: 1, notionChanged: 0};
  fs.writeFileSync(path.join(dir, 'data', 'notion-at-the-move.json'), '{}');
  answer = {code: 3, stdout: '{"refused": true}\n'};
  const before = asked;
  assert.deepEqual([await look(DAY * 30), kept(), await look(DAY * 30 + DAY / 2), asked - before], [0, undefined, 0, 1]);
  settings.serverMove.notionChanged = 3;
  assert.deepEqual([await look(DAY * 32), kept()], [3, 3], 'an earlier warning stays: what it names may be missing here');
  fs.rmSync(dir, {recursive: true});
});

test('with Data & backup open and "You can now remove" shown, Notion is asked again after minutes, and a refusal takes the words away', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-move-open-'));
  let settings = {serverMove: {state: 'done', to: 'server', sentCheckedAt: 1, notionChanged: 0, lookedAt: DAY * 10}}, asked = 0;
  const storage = {dir, path: name => path.join(dir, name), settings: () => settings, saveSettings: more => { settings = {...settings, ...more}; }, keptNotionKey: () => 'ntn_made_up'};
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(storage.path(path.join('data', 'notion-at-the-move.json')), '{}');
  const look = (now, opened) => notionChanges(storage, {now, opened, run: async () => { asked++; return {code: 3, stdout: '{"refused": true}\n'}; }});
  await look(DAY * 10 + 60_000, true);
  await look(DAY * 10 + 20 * 60_000, false);
  assert.equal(asked, 0, 'not within minutes of the last look, and not in the background');
  await look(DAY * 10 + 20 * 60_000, true);
  assert.deepEqual([asked, settings.serverMove.notionChanged], [1, undefined], 'access removed: neither "you can remove" nor "could not check"');
});

