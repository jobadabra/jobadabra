// Guard: safety — after a move, Full automation must not send before Notion was read once for what was sent there (lib/notion-sent-look.js). Made-up data, no engine, no network.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {lookForSent, sentUnchecked} from '../../../lib/notion-sent-look.js';

function home(settings = {}, key = 'ntn_test') {
  let saved = {serverMove: {state: 'done', to: 'server', id: 'm1'}, notionIds: {NOTION_APPLICATIONS_DB: 'db'}, ...settings};
  return {settings: () => saved, saveSettings: patch => { saved = {...saved, ...patch}; }, keptNotionKey: () => key};
}
const answers = (code, brought = 0) => { const asked = []; return {asked, run: async (...call) => { asked.push(call); return {code, stdout: `a line\n${JSON.stringify({brought})}\n`}; }}; };

test('held until one look worked; then never asked again', async () => {
  const storage = home(), failing = answers(1), working = answers(0, 2);
  assert.equal(sentUnchecked(storage), true);
  assert.equal(await lookForSent(storage, {run: failing.run, log: () => {}}), false);
  assert.equal(sentUnchecked(storage), true);
  assert.equal(await lookForSent(storage, {run: working.run, now: () => 5, log: () => {}}), true);
  assert.deepEqual([sentUnchecked(storage), storage.settings().serverMove.sentLookedAt, working.asked[0][1], working.asked[0][3].NOTION_TOKEN], [false, 5, ['src.stores.move_sent'], 'ntn_test']);
  await lookForSent(storage, {run: working.run, log: () => {}});
  assert.equal(working.asked.length, 1);
});

test('nothing is held without a move to our servers, or without the Notion key', () => {
  assert.equal(sentUnchecked(home({serverMove: undefined})), false);
  assert.equal(sentUnchecked(home({serverMove: {state: 'copying', to: 'server'}})), false);
  assert.equal(sentUnchecked(home({serverMove: {state: 'done', to: 'local'}})), false);
  assert.equal(sentUnchecked(home({}, '')), false);
});
