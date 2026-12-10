// The Find jobs progress row's words for each state (owner, 9 Dec 2026 sketch "Find jobs progress: one compact row"): running, starting, done, done with problems,
// failed and refused; every number from the run's own log or record, none invented. Renderer: renderer/find-row-model.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findCard} from '../../../renderer/find-card-model.js';
import {boardsRead, findRow} from '../../../renderer/find-row-model.js';

const RUNNING = ['Job boards first: reading the 4 that gave you jobs in this field before, beside the employer sites: Jobup, Indeed CH (public), Monster, Xing',
  'Job boards: no web search: searched 2026-12-01T10:00, next after 2027-01-01T10:00; rested',
  'Job boards found: Jobup 12 job(s), 3 relevant', '⏳ Reading employer job sites: 27 of 80', 'Added 6 new job(s): Zurich 6'];
const words = row => row.parts.map(part => [part.label, part.value].filter(Boolean).join(' '));

test('running: employers and job boards as "N of M", the jobs added so far, the resting sources behind "+N later"', () => {
  const row = findRow(findCard({running: {kind: 'search', log: RUNNING}}), {log: RUNNING});
  assert.equal(row.kind, 'running');
  assert.deepEqual(words(row), ['Employers 27 of 80', 'Job boards 1 of 4', '+6 jobs so far']);
  assert.equal(row.later.length, 2, 'the rested web search and the wider search wait');
  assert.match(row.later[0], /rested until/);
  assert.ok(row.log.length <= 4 && row.log.length > 0, 'four log lines at most');
  assert.deepEqual(row.bar, {percent: 34});
});

test('starting: no numbers yet says Starting and the sources it named, the bar slides', () => {
  const log = [RUNNING[0]];
  const row = findRow(findCard({running: {kind: 'search', log}}), {log});
  assert.equal(row.kind, 'starting');
  assert.deepEqual(words(row), ['Starting', '4 job boards']);
  assert.deepEqual(row.bar, {sliding: true});
  assert.equal(findRow(findCard({running: {kind: 'search', log: []}}), {log: []}).parts.length, 1, 'nothing named: Starting alone');
});

test('the job boards are counted only from the engine\'s own lines; "Job boards: done" reads them all', () => {
  assert.equal(boardsRead(['Job boards: done, 3 job(s) for your search']), null, 'no names said: no number');
  assert.deepEqual(boardsRead([RUNNING[0], 'Job boards: done, 40 job(s) for your search']), {done: 4, total: 4});
});

test('done: new jobs, strong ones, the sources and the minutes; Show N new and ×', () => {
  const run = {ok: true, new: 14, startedAt: '2026-12-09T10:00:00Z', endedAt: '2026-12-09T10:04:10Z', log: [...RUNNING, '⏳ Reading employer job sites: 80 of 80', 'Job boards: done, 9 job(s) for your search']};
  const row = findRow(findCard({last: run, finishedHere: true, listed: 20}), {run, strong: 3});
  assert.equal(row.kind, 'done');
  assert.deepEqual(words(row), ['14 new jobs', '3 strong', '80 employers, 4 job boards', '4 min']);
  assert.deepEqual(row.actions, {details: false, show: 14, dismiss: true});
});

test('done with problems: the time limit or the boards that did not answer, in warn, with Details', () => {
  const run = {ok: true, new: 11, endedByTime: true, log: [...RUNNING, 'Employers: read 39 of 2278 sites in the time', 'Warning: free job API Jobicy: its late read failed: timeout',
    'Warning: free job API Himalayas: its late read failed: 503']};
  const row = findRow(findCard({last: run, finishedHere: true, listed: 20}), {run, strong: 2});
  assert.equal(row.kind, 'problems');
  assert.deepEqual(row.parts.filter(part => part.tone === 'warn').length, 2);
  assert.match(words(row).join(' · '), /39 of 2,278.*2 job boards didn’t answer/);
  assert.equal(row.actions.details, true);
  assert.equal(row.actions.dismiss, true);
});

test('failed and refused: why, Try again, Details for a failure, × on both', () => {
  const failed = findRow(findCard({last: {ok: false, problem: 'The AI didn\'t answer (usage limit)'}, finishedHere: true}));
  assert.deepEqual([failed.kind, ...words(failed)], ['failed', 'The AI didn\'t answer (usage limit)', '0 new jobs']);
  assert.deepEqual(failed.actions, {details: true, retry: true, dismiss: true});
  const refused = findRow({state: 'refused', problem: 'No AI credit left'});
  assert.deepEqual([refused.kind, refused.actions.retry, refused.actions.dismiss], ['refused', true, true]);
});

test('the big first-run card and the hidden idle card are not rows', () => {
  assert.equal(findRow({state: 'empty'}), null);
  assert.equal(findRow({state: 'none'}), null);
});

// Owner, 9 Dec 2026: "add this compact version, that can be expanded in what we have as a current": the row by default, the full card when expanded, the choice kept.
test('the row is the default view; its expand opens today\'s full card, kept across reloads; × on a finished search in both views', async () => {
  const fs = await import('node:fs');
  const read = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
  const find = read('pages/jobs-find.js'), row = read('pages/find-row.js');
  assert.match(find, /if \(row && !expanded\(\)\) drawRow\(/, 'collapsed: the row');
  assert.match(find, /function drawCard\(card, model\) \{[\s\S]*model\.state === 'searching'\) \{/, 'expanded: today\'s card still draws every state');
  assert.match(find, /const expanded = \(\) => stored\(EXPANDED\) === '1'/, 'collapsed unless the person expanded it');
  assert.match(find, /expand: \(\) => \{ store\(EXPANDED, '1'\)/);
  assert.match(find, /collapse: \(\) => \{ store\(EXPANDED, '0'\)/);
  assert.match(row, /if \(on\.expand\) actions\.append\(iconButton\('maximize'/);
  assert.match(row, /export function rowTools[\s\S]*'find-row-collapse'[\s\S]*row\.actions\?\.dismiss && on\.dismiss/);
});

// Why (owner, 12 Nov 2026, "Yes, one bar, a count (Recommended)"): while the queue checks the jobs a search had no time for, its result says so; the row keeps the card's line.
test('a done row keeps the card\'s "checking N" line while the queue checks what the search had no time for, and only then', () => {
  const run = {ok: true, new: 3, log: []}, model = findCard({last: run, finishedHere: true, listed: 20});
  assert.equal(findRow(model, {run, checking: 0}).parts.some(part => /checking/i.test(part.label)), false);
  assert.match(words(findRow(model, {run, checking: 5})).join(' · '), /checking 5/i);
});
