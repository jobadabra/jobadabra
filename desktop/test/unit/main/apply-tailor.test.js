// "Tailor each CV first" in Apply to jobs (owner, 13 Dec 2026): the missing CVs are made before the batch starts, and a job whose CV failed is left out with its reason, never sent with the main CV.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {start} from '../../../lib/apply.js';
import {finishJob} from '../../../lib/apply-tailor.js';

const job = (id, more = {}) => ({code: `c${id}`, url: `https://jobs.example.test/${id}`, title: `Role ${id}`, company: 'Acme', status: 'saved', stage: 'Kit ready', kit: true, fit: 90 - id, ...more});
const storage = {settings: () => ({apply: {mode: 'fill', chosenAt: '2026-12-13T00:00:00Z'}})};
async function batch(jobs, {tailor = null, n = jobs.length} = {}) {
  const queued = [], said = [];
  const result = await start(storage, {n, mode: 'background', applyMode: 'fill'}, () => assert.fail('no browser opens'), async () => ({jobs}), undefined, undefined, null, text => said.push(text),
    {tailor, release: async () => false, enqueue: async chosen => { queued.push(...chosen.map(each => each.code)); return {ok: true, outcomes: chosen.map(each => ({url: each.url, title: each.title, company: each.company, status: 'started'}))}; }});
  return {result, queued, said};
}

test('each chosen job without a tailored CV gets one first; a tailored job is not made again', async () => {
  const made = [], {queued, said} = await batch([job(1), job(2, {tailored: true}), job(3)], {tailor: async each => { made.push(each.code); return {ok: true}; }});
  assert.deepEqual([made, queued], [['c1', 'c3'], ['c1', 'c2', 'c3']]);
  assert.match(said[1], /Tailoring CV 2 of 2: Role 3 · Acme/);
});

test('a job whose CV could not be tailored is not started and says why; the others go on', async () => {
  const {result, queued} = await batch([job(1), job(2)], {tailor: async each => { if (each.code === 'c1') throw new Error('No posting text'); return {ok: true}; }});
  assert.deepEqual(queued, ['c2']);
  const left = result.outcomes.find(item => item.url.endsWith('/1'));
  assert.equal(left.status, 'not-started'); assert.match(left.reason, /could not be tailored, so it was not sent: No posting text/);
});

test('no CV could be tailored: nothing starts, and the reason is the batch\'s answer', async () => {
  const {result, queued} = await batch([job(1)], {tailor: async () => ({ok: false, error: 'No AI credit left'})});
  assert.deepEqual([queued, result.ok], [[], false]); assert.match(result.error, /No AI credit left/);
});

test('the box not ticked: the batch starts as before', async () => {
  assert.deepEqual((await batch([job(1)])).queued, ['c1']);
});

test('a job whose CV is there and whose letter failed gets only the letter; without a kept CV both are made', async () => {
  const run = async (flags, {kept = {name: 'CV'}, read = {ok: true, title: 'Role'}, made = {ok: true}} = {}) => {
    const calls = [];
    const result = await finishJob(job(1, flags), {kept: () => kept, posting: async () => read, letter: async (of, cv) => { calls.push(['letter', of.code, cv]); return made; }, both: async () => { calls.push(['both']); return {ok: true, letter: true}; }});
    return {result, calls};
  };
  assert.deepEqual(await run({tailored: true}), {result: {ok: true, letter: true}, calls: [['letter', 'c1', {name: 'CV'}]]});
  assert.deepEqual((await run({tailored: true}, {made: {ok: false, error: 'busy'}})).result, {ok: true, letter: false, error: 'busy'});
  assert.deepEqual(await run({tailored: true}, {read: {ok: false, error: 'gone'}}), {result: {ok: false, error: 'gone'}, calls: []});
  for (const [flags, given] of [[{}, {}], [{tailored: true}, {kept: null}]]) assert.deepEqual((await run(flags, given)).calls, [['both']]);
});

// Why (16 Dec 2026, owner: the batch in the background, with Stop; lib/apply-batch-state.js): a batch stopped while it prepares queues nothing, and its tailoring step tells its numbers.
test('a stopped batch queues and opens nothing; each tailoring step carries its numbers for the batch card', async () => {
  const controller = new AbortController(), steps = [], queued = [];
  const result = await start(storage, {n: 2, mode: 'background', applyMode: 'fill'}, () => assert.fail('no browser opens'), async () => ({jobs: [job(1), job(2)]}), undefined, undefined, null,
    (text, info) => { if (info) steps.push(info); }, {signal: controller.signal, release: async () => false, tailor: async each => { controller.abort(); return {ok: true, code: each.code}; },
      enqueue: async chosen => { queued.push(...chosen); return {ok: true, outcomes: []}; }});
  assert.deepEqual([result.ok, result.stopped, queued.length], [false, true, 0]);
  assert.deepEqual(steps[0], {step: 'tailor', at: 1, total: 2, job: 'Role 1 · Acme'});
});
