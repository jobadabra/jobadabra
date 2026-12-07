// The jobs the person ticked in the Jobs list's Select mode (owner, 4 + 7 Dec 2026): Tailor and a batch Apply take exactly those jobs.
// Split from app-apply.test.js (500-line cap).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as apply from '../../../lib/apply.js';

// The launcher reads the browser's last-used profile from HOME / LOCALAPPDATA: point both at an empty folder so no test reads the owner's real browser.
const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-home-'));
process.env.HOME = emptyHome;
process.env.LOCALAPPDATA = emptyHome;
const {createStorage} = await import('../../../lib/storage.js');
const fakeCrypto = {encrypt: v => Buffer.from(v).reverse().toString('base64'), decrypt: s => Buffer.from(s, 'base64').reverse().toString()};
const tempStorage = () => createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-')), fakeCrypto);

// Tailor for selected (owner, 4 Dec 2026: "Build list selection now"): the jobs the person ticked in the list, in their order, even one already tailored (asked again on purpose), at most 10.
test('Tailor for selected: exactly the ticked jobs with a code, in the order ticked, capped at 10', () => {
  const jobs = [{code: 'a', status: 'unreviewed', fit: 90}, {code: 'b', status: 'saved', fit: 50, tailored: true}, {code: '', status: 'saved', fit: 99}, {code: 'c', status: 'unreviewed', fit: 10}];
  assert.deepEqual(apply.pickChosen(jobs, ['c', 'b', 'gone']).map(job => job.code), ['c', 'b']);
  assert.deepEqual(apply.pickChosen(jobs, []), []);
  const many = Array.from({length: 12}, (_, i) => ({code: `j${i}`, status: 'unreviewed'}));
  assert.equal(apply.pickChosen(many, many.map(job => job.code)).length, 10);
});
// Apply to jobs… from the Jobs list's selection (owner, 7 Dec 2026): the batch takes only the ticked jobs, never a better match the person did not tick.
test('a batch with jobCodes applies to exactly those jobs', async () => {
  const spawned = [];
  const fakeSpawn = (cmd, args) => { spawned.push([cmd, ...args]); return {unref() {}}; };
  const fakeList = async () => ({jobs: [
    {code: 'top', url: 'https://jobs.lever.co/a/1', status: 'unreviewed', fit: 95, title: 'SRE', company: 'A', kit: true},
    {code: 'mine', url: 'https://jobs.lever.co/b/2', status: 'unreviewed', fit: 60, title: 'DevOps', company: 'B', kit: true}]});
  const result = await apply.start(tempStorage(), {n: 1, mode: 'chrome', jobCodes: ['mine']}, fakeSpawn, fakeList);
  assert.equal(result.ok, true);
  const opened = spawned.flat().flatMap(arg => String(arg).match(/https?:\/\/[^\s"#]+/g) || []);   // any launcher (macOS open -a, Windows start): the job addresses it was given
  assert.deepEqual(opened, ['https://jobs.lever.co/b/2']);
});

// Gitar on #4517: the list read sends the best 200 rows; a job ticked after "Show more" lies past them and was dropped without a word.
test('a ticked job past the first 200 rows is read by a wider list read, not dropped', async () => {
  const top = {code: 'top', url: 'https://jobs.lever.co/a/1', status: 'unreviewed', fit: 95, title: 'SRE', company: 'A', kit: true};
  const far = {code: 'far', url: 'https://jobs.lever.co/b/2', status: 'unreviewed', fit: 20, title: 'DevOps', company: 'B', kit: true};
  const asked = [];
  const list = async (storage, limit) => { asked.push(limit); return {jobs: limit > 200 ? [top, far] : [top]}; };
  const read = await apply.onlyThese(list, ['far'])({});
  assert.deepEqual(read.jobs.map(job => job.code), ['far']);
  assert.equal(asked.length, 2, 'one wider read, only because a ticked job was missing');
});

test('when none of the ticked jobs is in the list any more, the batch says so', async () => {
  const list = async () => ({jobs: [{code: 'other', url: 'u', status: 'unreviewed'}]});
  await assert.rejects(apply.onlyThese(list, ['gone'])({}), /The jobs you picked are no longer in your list/);
});
