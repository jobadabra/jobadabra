// Guard: data. What "Moving your data" says while it runs (renderer/move-progress.js): the part from the moment its reading starts, a running count, the time since the start, and never a 100 or a step back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {lasted, percentOf, progressView, stepWords} = await import('../../../renderer/move-progress.js');
const {moveWindow} = await import('../../../renderer/move-data.js');

const ORDER = ['applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'texts', 'files'];   // src/stores/move.py _rounds

test('a part is named before its first record arrives, then counted (owner, 2 Jan 2027: "seems stuck")', () => {
  assert.equal(stepWords({entity: 'matches', done: 0, total: 0, reading: true}), 'Jobs found: reading');
  assert.equal(stepWords({entity: 'matches', done: 300, total: 0, reading: true}), 'Jobs found: reading, 300 so far');
  assert.equal(stepWords({entity: 'matches', done: 12, total: 412, reading: true}), 'Jobs found: reading 12 of 412');
  assert.equal(stepWords({entity: 'matches', done: 12, total: 412}), 'Jobs found: 12 of 412');
  assert.equal(stepWords({entity: 'employers', done: 1, total: 2}), 'Interviews and history: 1 of 2');
  assert.deepEqual([stepWords(null), stepWords({entity: 'new', done: 1, total: 2})], ['', '']);
});

test('through a whole move the number only grows, and never says 100', () => {
  const look = more => ORDER.flatMap(entity => [[0, 0, true], [200, 0, true], [100, 412, true], [412, 412, true], [1, 412], [412, 412]].map(([done, total, reading = false]) => ({entity, done, total, reading, ...more})));
  const seen = [...look({}).map(step => percentOf(step)), ...look({again: true}).map(step => percentOf(step)), ...look({}).map(step => percentOf(step, 'checking'))];
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
  assert.deepEqual([seen[0], seen.at(-1)], [0, 99]);
});

test('the list says done, now and waiting; the time goes on by itself, and ends with the move', () => {
  let now = 1000, tick = null, cleared = 0;
  const view = progressView({clock: () => now, every: work => { tick = work; return 1; }, clear: () => { cleared++; }});
  const [, , line, , list] = view.nodes;
  view.draw({state: 'copying', since: 1000, step: {entity: 'matches', done: 0, total: 0, reading: true}});
  assert.deepEqual([...list.children].map(row => row.className), ['is-done', 'is-now', 'is-waiting', 'is-waiting', 'is-waiting']);
  assert.match(list.textContent, /Applications.*Done.*Jobs found.*Now.*Waiting/s);
  now += 187_000; tick();
  assert.match(line.textContent, /Running for 3:07/);
  view.stop();
  assert.equal(cleared, 1);
  assert.equal(lasted(3_787_000), '1:03:07');
});

test('a new number keeps the window\'s nodes, so its movement is not begun anew', () => {
  const {dialog, draw} = moveWindow({start() {}, drop() {}}), body = () => [...dialog.children][1];
  draw({state: 'copying', step: null});
  const [lead] = body().children;
  draw({state: 'copying', step: {entity: 'matches', done: 5, total: 9}});
  assert.equal(body().children[0], lead);
  assert.match(body().textContent, /Jobs found: 5 of 9/);
  draw({state: 'checking', step: null});
  assert.notEqual(body().children[0], lead);
  assert.match(body().textContent, /Checking that everything arrived/);
});
