// The score after Tailor CV (lib/score-after-tailoring.js): the engine's answer reaches the window, and a failure never fails the tailoring (owner, 12 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scoresJobs} from '../../../lib/pipeline-args.js';
import {scoreAfterTailoring} from '../../../lib/score-after-tailoring.js';
import {scoreGain, tailoredNow} from '../../../renderer/score-gain.js';

const evidence = {reachable: 83, before: 75, requirements: []};

test('the new score and its gain reach the job on screen; the run gets the CVs', async () => {
  let asked;
  const made = await scoreAfterTailoring({}, 'https://jobs.example/1', {run: async (_, args) => { asked = args; return {code: 0, stdout: `a line\n${JSON.stringify({scored: true, fit: 83, evidence})}\n`}; }});
  assert.ok(scoresJobs(asked), 'without the About you file the engine has no tailored CV to read');
  const job = {fit: 75, fit_detail: {gaps: 'Go'}};
  tailoredNow(job, {ok: true, ...made});
  assert.deepEqual([job.tailored, job.fit, job.fit_detail.gaps, scoreGain(job)], [true, 83, 'Go', {gained: 8, from: 75}]);
});

test('no list yet, a failed run or unreadable output: the ring keeps its number', async () => {
  for (const answer of [{code: 0, stdout: '{"scored": false}'}, {code: 1, stdout: ''}, {code: 0, stdout: 'not json'}]) {
    assert.equal(await scoreAfterTailoring({}, 'https://jobs.example/1', {run: async () => answer}), null);
  }
  const job = {fit: 75};
  tailoredNow(job, {ok: true, ...null});
  assert.deepEqual(job, {fit: 75, tailored: true});
});

test('something new for the Experience asks for a whole new score, not only a look at the CV', async () => {
  const asked = [];
  const run = async (_, args) => { asked.push(args.includes('--anew')); return {code: 0, stdout: '{"scored": false}'}; };
  await scoreAfterTailoring({}, 'https://jobs.example/1', {anew: true, run});
  await scoreAfterTailoring({}, 'https://jobs.example/1', {run});
  assert.deepEqual(asked, [true, false]);
});
