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

test('each step has its time, and the running one a line per part; "checked" and "changed" only once that part was compared with the account', () => {
  let now = 0;
  const story = moveStory({clock: () => now}), line = name => story.now().parts.find(each => each.name === name);
  story.stage('copying');
  story.step({entity: 'applications', done: 340, total: 340});
  story.step({entity: 'matches', done: 5, total: 900});
  assert.deepEqual(story.now().parts.map(each => [each.name, each.state]), [['applications', 'done'], ['matches', 'now'], ['other', 'waiting'], ['texts', 'waiting']]);
  assert.deepEqual([line('applications').done, line('matches').done, line('matches').total, line('applications').checked], [340, 5, 900, null]);
  now = 60_000; story.step({entity: 'files', done: 1, total: 9});
  now = 75_000; story.stage('checking');
  assert.deepEqual([story.now().step, story.now().took, story.now().stepSince], [2, [60_000, 15_000, null], 75_000]);
  story.step({entity: 'account', done: 3400, total: 0, reading: true});
  assert.deepEqual([story.now().part, story.now().done, story.now().total], ['account', 3400, 0]);
  story.step({entity: 'applications', done: 210, total: 386});
  assert.deepEqual([line('applications').state, line('applications').done, line('applications').total, line('applications').checked], ['now', 210, 386, null]);
  story.step({entity: 'applications', checked: 386, changed: 0});
  story.step({entity: 'events', checked: 40, changed: 1});
  assert.deepEqual([line('applications').state, line('applications').checked, line('applications').changed], ['done', 386, 0]);
  assert.equal(line('other').checked, null, 'one table of six compared is not the part compared');
  for (const entity of ['interviews', 'insights', 'employers', 'agent_runs', 'cron_runs']) story.step({entity, checked: 10, changed: entity === 'agent_runs' ? 1 : 0});
  assert.deepEqual([line('other').checked, line('other').changed, line('other').state], [90, 2, 'done']);
  story.step({entity: 'files', checked: 3, changed: 0});
  assert.equal(line('files').checked, 3);
  story.step({entity: 'account', done: 100, total: 0, reading: true, again: true});
  assert.equal(line('applications').checked, 386, 'the confirmation keeps the results');
  story.stage('checking');
  assert.equal(line('applications').checked, null, 'a check begun again starts its results anew');
});
