// Add a job board (renderer/pages/employers-board.js, its words in renderer/employers-view.js): every answer of the check has its own words, in every language, and the ways in are wired.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {boardWords, detailLines} from '../../../renderer/employers-view.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('every reason the check can give has its own sentence', () => {
  const engine = read('../../../../src/sources/added_board_check.py'), main = read('../../../lib/job-boards-handlers.js');
  const reasons = new Set([...`${engine}\n${main}`.matchAll(/'?reason'?: '(\w+)'/g)].map(found => found[1]));
  for (const extra of ['login', 'address', 'private', 'refuses', 'unreadable', 'no_jobs', 'gone']) reasons.add(extra);
  assert.ok(reasons.has('search_lost') && reasons.has('full') && reasons.has('already'), 'the reasons are read from the code (positive control)');
  const fallback = boardWords({ok: false, reason: 'nothing of the kind'}).text;
  for (const reason of reasons) if (reason !== 'later') assert.notEqual(boardWords({ok: false, reason}).text, fallback, reason);
});

test('a partly matching board says what adding it does: its own search, or only the jobs that fit', () => {
  const partly = {ok: true, partly: true, kind: 'board', name: 'Harbour Jobs', jobs: 2, fit: 0};
  assert.match(boardWords({...partly, searched: true}).text, /searches it with your roles and places/);
  assert.match(boardWords({...partly, searched: false}).text, /no search Jobadabra can use/);
});

test('a board that works says the jobs that match and the ones that fit', () => {
  assert.equal(boardWords({ok: true, kind: 'board', name: 'Harbour Jobs', jobs: 28, fit: 6}).title, 'Harbour Jobs: 28 jobs match this search, 6 fit you');
  assert.match(boardWords({ok: true, kind: 'employer', name: 'Northwind', jobs: 12, fit: 3}).text, /added as an employer/);
});

test("a row's detail says what the last search read", () => {
  const said = last => detailLines({last}).map(([, value]) => value)[0];
  assert.equal(said({state: 'ok', fit: 6}), '6 of its jobs fit you');
  assert.match(said({state: 'browser', fit: 0}), /refused/);
  assert.deepEqual(detailLines({}), []);
});

test('the ways in: the page, ⌘K, Add a job, and the answers at start-up', () => {
  assert.match(read('../../../renderer/pages/nav.js'), /button\('employers', 'emp-board',/);
  assert.match(read('../../../renderer/pages/employers.js'), /addBoardButton\(/);
  assert.match(read('../../../renderer/pages/employers.js'), /offerWholeBoard\(\)/);
  assert.match(read('../../../renderer/app.js'), /sayBoardNews\(toastMessage\)/);
  for (const name of ['boardCheck', 'boardAdd', 'boardRemove', 'boardAsk', 'boardNews']) assert.match(read('../../../preload.cjs'), new RegExp(`${name}: call\\('${name}'\\)`));
});
