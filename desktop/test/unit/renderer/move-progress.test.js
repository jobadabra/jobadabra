// Guard: data. What "Moving your data" says while it runs (renderer/move-progress.js): never an empty line, its four steps, what is finished, the time, and the last answer when no count moves.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {lasted, noteWords, partWords, progressView, stepWords} = await import('../../../renderer/move-progress.js');
const {moveWindow} = await import('../../../renderer/move-data.js');

test('the line is never empty, and a part is named before its first record arrives (owner, 2 Jan 2027: "seems stuck")', () => {
  assert.equal(stepWords({part: 'matches', verb: 'reading', done: 0, total: 0}), 'Jobs found: reading');
  assert.equal(stepWords({part: 'matches', verb: 'reading', done: 300, total: 0}), 'Jobs found: reading, 300 so far');
  assert.equal(stepWords({part: 'matches', verb: 'reading', done: 12, total: 412}), 'Jobs found: reading 12 of 412');
  assert.equal(stepWords({part: 'matches', verb: 'moving', done: 12, total: 412}), 'Jobs found: 12 of 412');
  assert.equal(stepWords({part: 'matches', verb: 'sending', done: 0, total: 0}), 'Jobs found: sending');
  assert.equal(stepWords({part: 'jobFiles', verb: 'sending', done: 2, total: 9}), 'Files of your applications: sending 2 of 9');
  assert.equal(stepWords({part: '', verb: 'waits'}), 'Waiting for a running search or task to finish');
  assert.deepEqual([stepWords(null), stepWords({part: '', verb: ''})], ['Getting ready', 'Getting ready']);
});

test('the small line: minutes left from the pace, else the last answer once nothing has moved for 20 seconds, else that none comes', () => {
  const at = more => ({verb: 'moving', movedAt: 0, aliveAt: 0, dueAt: 0, ...more});
  assert.equal(noteWords(at(), 5000), '');
  assert.equal(noteWords(at({dueAt: 245_000}), 5000), 'About 4 min left for this part');
  assert.equal(noteWords(at({dueAt: 245_000, aliveAt: 31_000}), 35_000), 'Still working. Last answer 0:04 ago.');
  assert.equal(noteWords(at(), 130_000), 'No answer for 2:10. Nothing is lost.');
  assert.equal(noteWords(null, 1), '');
});

test('the steps say done, now and waiting, with what is finished; the time goes on by itself, and ends with the move', () => {
  let now = 1000, tick = null, cleared = 0;
  const view = progressView({clock: () => now, every: work => { tick = work; return 1; }, clear: () => { cleared++; }});
  const [lead, , , line, , list] = view.nodes;
  const story = {percent: 72, step: 2, part: 'matches', verb: 'reading', done: 0, total: 0, finished: [[['applications', 340], ['other', 782], ['texts', 3]], [['files', 381]]], movedAt: 1000, aliveAt: 1000, dueAt: 0};
  view.draw({story, since: 1000, lead: 'Copying from Notion.'});
  assert.deepEqual([...list.children].map(row => row.className), ['is-done', 'is-done', 'is-now']);
  assert.match(list.textContent.replaceAll('\u00a0', ' '), /Read and copy.*Applications 340 · Interviews and history 782 · Profile and answers.*Done.*CV, letters and settings 381.*Last check.*Now/s);
  assert.doesNotMatch(list.textContent, /Compare once more/);
  assert.equal(lead.textContent, 'Copying from Notion.');
  now += 187_000; tick();
  assert.match(line.textContent, /Running for 3:07/);
  view.stop();
  assert.equal(cleared, 1);
  assert.equal(lasted(3_787_000), '1:03:07');
});

test('a new number keeps the window\'s nodes, so its movement is not begun anew', () => {
  const {dialog, draw} = moveWindow({start() {}, drop() {}}), body = () => [...dialog.children][1], foot = () => [...dialog.children][2];
  draw({state: 'copying', story: null});
  const [button] = foot().children;
  draw({state: 'copying', story: {percent: 9, step: 0, part: 'matches', verb: 'moving', done: 5, total: 9}});
  assert.equal(foot().children[0], button);
  assert.match(body().textContent, /Copying from Notion.*Jobs found: 5 of 9/s);
  draw({state: 'checking', story: null});
  assert.equal(foot().children.length, 0);
  assert.match(body().textContent, /Checking that everything arrived/);
});

// Why (2 Jan 2027, the owner): "Step 2 of 3" beside the title, said to a screen reader when the step changes and not with every second's numbers.
test('the count beside the title names the step of the list, and is written only when the step changes', () => {
  const {dialog, draw} = moveWindow({start() {}, drop() {}}), head = [...dialog.children][0], count = [...head.children].find(node => node.className.includes('move-count'));
  assert.equal(count.getAttribute('aria-live'), 'polite');
  const writes = [];
  let text = '';
  Object.defineProperty(count, 'textContent', {get: () => text, set: value => { text = value; writes.push(value); }});
  const story = (step, done) => ({percent: 9, step, part: 'matches', verb: 'moving', done, total: 9, finished: [[], []], movedAt: 0, aliveAt: 0, dueAt: 0});
  for (const [state, step, done] of [['copying', 0, 1], ['copying', 0, 2], ['copying', 1, 1], ['copying', 1, 2], ['checking', 2, 1], ['checking', 2, 2]]) draw({state, story: story(step, done)});
  draw({state: 'done'});
  assert.deepEqual(writes, ['Step 1 of 3', 'Step 2 of 3', 'Step 3 of 3', '']);
});

// Why (2 Jan 2027, the owner): what each part came to, with its numbers, and the list that stays when the move is over.
test('a part says its result only from counts that are there', () => {
  const part = more => ({name: 'matches', state: 'done', done: 0, total: 0, checked: null, changed: null, ...more});
  assert.equal(partWords(part({checked: 340, changed: 0}), true), '340 checked · all the same');
  assert.equal(partWords(part({checked: 5431, changed: 2}), true), '5,431 checked · 2 changes brought over');
  assert.equal(partWords(part({checked: 5431, changed: 1}), true), '5,431 checked · 1 change brought over');
  assert.equal(partWords(part({checked: 340, changed: null}), true), 'Done', 'no word about changes that were not counted');
  assert.equal(partWords(part({done: 340, total: 340}), true), 'Done');
  assert.equal(partWords(part({checked: 0, changed: 0}), true), 'Done');
  assert.equal(partWords(part({state: 'now', done: 210, total: 386}), true), '210 of 386 checked');
  assert.equal(partWords(part({state: 'now', done: 210, total: 386}), true, true), 'Now', 'read is not checked');
  assert.equal(partWords(part({state: 'now', done: 210}), true), 'Now');
  assert.equal(partWords(part({done: 1204, total: 1204})), '1,204');
  assert.equal(partWords(part({state: 'waiting'})), 'Waiting');
});

test('each finished step says how long it took; the running one lists its parts, and the results stay when the move is over', () => {
  const {dialog, draw} = moveWindow({start() {}, drop() {}}), body = () => [...dialog.children][1];
  const parts = [{name: 'applications', state: 'done', done: 340, total: 340, checked: 340, changed: 0}, {name: 'matches', state: 'now', done: 210, total: 386, checked: null, changed: null}];
  const story = {percent: 90, step: 2, part: 'matches', verb: 'moving', done: 210, total: 386, finished: [[['applications', 1340]], []], took: [275_000, 61_000, null], stepSince: 1000, parts, movedAt: 0, aliveAt: 0, dueAt: 0};
  draw({state: 'checking', story});
  const lines = () => [...body().querySelectorAll('.move-lines')].flatMap(list => [...list.children]);
  const [first] = lines();
  assert.match(body().textContent.replaceAll('\u00a0', ' '), /Read and copy.*Applications 1,340.*Done in 4:35.*Copy the files.*Done in 1:01.*Last check.*Now.*Applications.*340 checked · all the same.*Jobs found.*210 of 386 checked/s);
  const ended = {...story, parts: [parts[0], {...parts[1], state: 'done', checked: 386, changed: 2}]};
  draw({state: 'checking', story: ended});
  assert.equal(lines()[0], first, 'a new number moves no line');
  draw({state: 'done', story: ended, endedAt: 64_000});
  assert.match(body().textContent, /now keeps your data on our servers.*Last check.*Done in 1:03.*340 checked · all the same.*386 checked · 2 changes brought over/s);
  assert.doesNotMatch(body().textContent, /Now|Waiting|Running for/);
  assert.equal(body().querySelectorAll('.move-parts')[0].getAttribute('aria-live'), 'off');
});
