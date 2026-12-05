// Jobs list selection (owner, 4 Dec 2026: "Build list selection now", the Actions card "Tailor CV + cover letter for top N" moving beside the jobs): a box at
// each row's start, the shared sticky bar while any job is picked ("N selected · Tailor CV + cover letter · Clear"), and Tailor for selected running the
// tracked Tailor task on exactly those jobs. Pure part: renderer/job-pick.js; page: pages/jobs-pick.js; engine: lib/kit-handlers.js tailorTop(count, codes).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_PICK, pickable, togglePick} from '../../../renderer/job-pick.js';

const read = file => readScreenSource(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('only a job with a code can be picked (tailoring needs it), and at most 10 at once', () => {
  assert.equal(pickable({code: 'a1', url: 'u'}), true);
  assert.equal(pickable({code: '', url: 'u'}), false);
  let picked = [];
  for (let i = 0; i < 12; i++) picked = togglePick(picked, `c${i}`);
  assert.equal(picked.length, MAX_PICK);
  assert.deepEqual(togglePick(['a', 'b'], 'a'), ['b'], 'a second tick unpicks');
});

test('each row draws its box; the bar shows while any job is picked and starts Tailor on exactly those jobs', () => {
  const render = read('pages/jobs-render.js'), page = read('pages/jobs-pick.js'), html = read('index.html');
  assert.match(render, /pickBox\(job, renderJobs\)/, 'every row gets its box');
  assert.match(render, /paintPickBar\(renderJobs, toastMessage\)/, 'the bar follows the list');
  assert.match(html, /id="jobs-pick-bar" class="foldbar jobs-pick-bar" hidden/, 'the shared sticky bar (components.css .foldbar)');
  assert.match(page, /window\.pilot\.tailorTop\(codes\.length, codes\)/);
  assert.match(read('../lib/kit-handlers.js'), /ipcMain\.handle\('tailorTop', async \(_, count, codes\) =>[\s\S]{0,1600}apply\.pickChosen\(jobs, chosen\)/);
});
