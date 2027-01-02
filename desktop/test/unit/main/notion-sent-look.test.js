// Guard: safety — after a move, nothing is sent automatically before the iPhone's presses are written and Notion was read for what was sent (lib/notion-sent-look.js). Made-up data, no engine, no network.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as pause from '../../../lib/moving-pause.js';
import {checkedByHand, holds, lookForSent, sendHold, shownHolds} from '../../../lib/notion-sent-look.js';

function home(move = {}, key = 'ntn_test') {
  let saved = {serverMove: move && {state: 'done', to: 'server', id: 'm1', ...move}, notionIds: {NOTION_APPLICATIONS_DB: 'db'}};
  return {settings: () => saved, saveSettings: patch => { saved = {...saved, ...patch}; }, keptNotionKey: () => key};
}
const engine = (code, said = {brought: 0}) => { const asked = []; return {asked, run: async (...call) => { asked.push(call); return {code, stdout: `a line\n${JSON.stringify(said)}\n`}; }}; };
const iPhone = (waiting, order = []) => ({uncollected: async () => ({left: waiting.length, unread: 0}), collect: async () => { order.push(...waiting.splice(0)); }});
const quiet = () => {};

test('held from the switch, while our site has not confirmed it too, and while a move is running', () => {
  assert.equal(sendHold(home({state: 'commit', pressesAt: 1, sentLookedAt: 1})), 'moving');
  assert.equal(sendHold(home({state: 'done'})), 'presses');
  assert.equal(sendHold(home({state: 'copying'})), '');
  assert.equal(sendHold(home(null)), '');
  assert.equal(sendHold(home({to: 'mac'})), '');
  const end = pause.begin();
  try { assert.equal(sendHold(home(null)), 'moving'); } finally { end(); }
});

test('the iPhone\'s presses are written before Notion is read, and the hold ends only when both are done; each once', async () => {
  const storage = home(), order = [], working = engine(0, {brought: 2});
  const run = (...call) => { order.push('notion'); return working.run(...call); };
  assert.equal(await lookForSent(storage, {phones: iPhone(['dismiss'], order), run, now: () => 5, log: quiet}), true);
  assert.deepEqual([order, sendHold(storage), working.asked[0][1], working.asked[0][3].NOTION_TOKEN], [['dismiss', 'notion'], '', ['src.stores.move_sent'], 'ntn_test']);
  await lookForSent(storage, {run, log: quiet});
  assert.equal(working.asked.length, 1);
});

test('presses that cannot be fetched keep the hold until the person says they checked the iPhone, each wait by its own word', async () => {
  const storage = home(), lost = {uncollected: async () => null, collect: async () => {}};
  assert.equal(await lookForSent(storage, {phones: lost, run: engine(1).run, log: quiet}), false);
  assert.deepEqual(holds(storage), ['presses', 'notion']);
  checkedByHand(storage, 'notion');
  assert.deepEqual(holds(storage), ['presses']);
  checkedByHand(storage, 'presses');
  assert.equal(sendHold(storage), '');
  const none = home({}, '');   // Notion disconnected: nothing to read, the presses are still fetched first
  assert.equal(sendHold(none), 'presses');
  assert.equal(await lookForSent(none, {run: engine(1).run, log: quiet}), true);
});

test('Notion refusing us is said as such at the first try; the person who checked ends the hold', async () => {
  const storage = home();
  await lookForSent(storage, {run: engine(1).run, log: quiet});
  assert.equal(sendHold(storage), 'notion');
  await lookForSent(storage, {run: engine(3, {refused: true}).run, log: quiet});
  assert.equal(sendHold(storage), 'notion_access');
  checkedByHand(storage, 'notion', () => 9);
  assert.equal(sendHold(storage), '');
});

test('a way back that has not finished keeps what held before it', () => {
  const before = {state: 'done', to: 'server', pressesAt: 1, lookTriedAt: 1};
  assert.equal(sendHold(home({to: 'mac', state: 'drop', before})), 'notion');
  assert.equal(sendHold(home({to: 'mac', state: 'drop', over: true, before})), '');
  const storage = home({to: 'mac', state: 'drop', before});
  checkedByHand(storage, 'notion', () => 9);
  assert.deepEqual([sendHold(storage), storage.settings().serverMove.before.sentCheckedAt], ['', 9]);   // kept on the record that is read, so it survives the restore
});

test('"I checked" counts only while that wait is open, and nothing is offered before the first look was tried', async () => {
  const unconfirmed = home({state: 'commit'}), never = home(null);
  for (const storage of [unconfirmed, never]) assert.deepEqual([checkedByHand(storage, 'notion'), checkedByHand(storage, 'presses')], [false, false]);
  assert.deepEqual([unconfirmed.settings().serverMove.sentCheckedAt, never.settings().serverMove], [undefined, null]);
  const storage = home();
  assert.deepEqual(shownHolds(storage), []);
  assert.equal(checkedByHand(storage, 'notion'), false, 'the first look still runs');
  await lookForSent(storage, {run: engine(1).run, log: quiet});
  assert.deepEqual(shownHolds(storage), ['notion']);
  assert.equal(checkedByHand(storage, 'presses'), false);
});
