// Guard: data. One number for the whole move that never goes back and never says 100, and no word about time that was not measured (lib/move-story.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {moveStory} from '../../../lib/move-story.js';

const ORDER = ['account', 'applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'texts', 'cvs', 'files', 'job_files'];   // src/stores/move.py _rounds
const look = (more = {}, order = ORDER) => order.flatMap(entity => [{reading: true, done: 0, total: 0}, {reading: true, done: 200, total: 0}, {reading: true, done: 381, total: 381}, {done: 381, total: 381}, {sending: true, done: 5, total: 5}].map(each => ({entity, ...each, ...more})));

/** Plays a move and gives what the window shows after each line. */
function play(...acts) {
  const story = moveStory({clock: () => 0}), seen = [];
  for (const [what, given] of acts) for (const each of [given].flat()) { story[what](each); seen.push(story.now()); }
  return seen;
}

test('the owner\'s move of 2 Jan 2027: after the files the second look goes on from there, it does not begin at 1 again', () => {
  const old = ORDER.filter(entity => !['account', 'cvs', 'job_files'].includes(entity));   // that engine told these nowhere
  const seen = play(['stage', 'copying'], ['step', look({}, old)], ['step', look({again: true}, old)], ['stage', 'checking'], ['step', look({}, old)]);
  const numbers = seen.map(each => each.percent), again = seen.findIndex(each => each.step === 2);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
  assert.ok(numbers[again - 1] <= 85 && numbers[again] >= 85, 'the files of the first look are not the end of the move');
  assert.deepEqual([...new Set(seen.map(each => each.step))], [0, 1, 2]);
});

test('four rounds, then a last check begun again by the iPhone: always forward, never 100, and each look still moves it', () => {
  const again = ['step', look({again: true})], last = [['stage', 'checking'], ['step', look()]];
  const seen = play(['stage', 'copying'], ['step', look()], again, again, again, ...last, again, ...last, ...last);
  const numbers = seen.map(each => each.percent);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
  assert.ok(numbers.at(-1) < 100 && numbers.at(-1) > 90);
  const third = seen.slice(1 + look().length * 2, 1 + look().length * 3).map(each => each.percent);
  assert.ok(third.at(-1) > third[0]);
});

test('what is finished keeps the numbers of the first look; a part still running is not in it', () => {
  const story = moveStory({clock: () => 0});
  story.stage('copying');
  story.step({entity: 'applications', done: 340, total: 340});
  assert.deepEqual(story.now().finished, [[], []]);
  story.step({entity: 'events', done: 10, total: 10});
  assert.deepEqual(story.now().finished, [[['applications', 340]], []]);
  story.step({entity: 'agent_runs', done: 772, total: 772});
  story.step({entity: 'files', done: 381, total: 381});
  assert.deepEqual(story.now().finished, [[['applications', 340], ['other', 782]], []]);
  story.step({entity: 'applications', done: 1, total: 341, again: true});
  assert.deepEqual(story.now().finished, [[['applications', 340], ['other', 782]], [['files', 381]]]);
});

test('a way back that only checks does not call steps done that it has not made', () => {
  const story = moveStory({clock: () => 0});
  story.stage('copying'); story.step({waits: true}); story.stage('checking');
  story.step({entity: 'applications', done: 1, total: 2});
  assert.equal(story.now().step, 0);
  story.step({entity: 'files', done: 1, total: 2}); story.step({entity: 'applications', done: 1, total: 2, again: true});
  assert.equal(story.now().step, 2);
});

test('a sign of life is not a count, an unknown part changes nothing, and waiting for a search is said', () => {
  let now = 0;
  const story = moveStory({clock: () => now});
  story.stage('copying'); story.step({entity: 'matches', done: 5, total: 10});
  const before = story.now();
  now = 30_000; story.step({alive: true}); story.step({entity: 'new', done: 1, total: 2});
  assert.deepEqual(story.now(), {...before, aliveAt: 30_000});
  story.step({waits: true});
  assert.deepEqual([story.now().verb, story.now().percent], ['waits', before.percent]);
});

test('the minutes left come from the pace of this part: none before 20 seconds, without a total, or in the next part', () => {
  let now = 0;
  const story = moveStory({clock: () => now}), read = (done, total = 1000, entity = 'agent_runs') => { story.step({entity, done, total, reading: true}); return story.now().dueAt; };
  story.stage('copying');
  assert.equal(read(0), 0);
  now = 10_000; assert.equal(read(10), 0);
  now = 30_000; assert.equal(read(30), 30_000 + 970_000);
  now = 100_000; read(700);
  now = 120_000; assert.equal(read(710), 120_000 + 290 * 20_000 / 10, 'it slowed down: the newest pace counts, not that of the start');
  now = 170_000; read(720);
  now = 190_000; assert.equal(read(724), 190_000 + 276 * 20_000 / 4);
  assert.equal(read(0, 0, 'cron_runs'), 0);
});

test('the owner\'s one copy and one check: three steps, and the check has the rest of the bar to itself', () => {
  const seen = play(['stage', 'copying'], ['step', look()], ['stage', 'checking'], ['step', look()]);
  assert.deepEqual([...new Set(seen.map(each => each.step))], [0, 1, 2]);
  const check = seen.filter(each => each.step === 2).map(each => each.percent);
  assert.ok(check[0] <= 86 && check.at(-1) >= 95 && check.at(-1) < 100, `${check[0]}..${check.at(-1)}`);
});
