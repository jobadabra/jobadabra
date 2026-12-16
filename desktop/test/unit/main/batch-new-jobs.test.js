// Apply to N jobs takes N jobs with no application session yet (owner, 17 Dec 2026: three "Apply to 10" presses left Applying at 12, not 30): a job already
// Applying keeps its session for its own Apply only, and a job whose preparation failed is not taken again by the next press (lib/apply.js pick, pickMissing).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pick, start} from '../../../lib/apply.js';

const job = (id, more = {}) => ({code: `n${id}`, url: `https://jobs.example.test/n${id}`, title: `Role ${id}`, company: 'Acme', status: 'saved', stage: 'Kit ready', kit: true, fit: 99 - id, ...more});
const storage = {settings: () => ({apply: {mode: 'fill', chosenAt: '2026-12-17T00:00:00Z'}})};
// One press of Apply to n in the background: the queue marks each queued job Applying, as the app's hidden browser does.
async function press(jobs, n, prepare = null) {
  const queued = [];
  const result = await start(storage, {n, mode: 'background', applyMode: 'auto'}, () => assert.fail('no browser opens'), async () => ({jobs}), undefined, undefined, prepare, () => {},
    {release: async () => false, enqueue: async chosen => {
      chosen.forEach(each => { each.stage = 'Applying'; queued.push(each.code); });
      return {ok: true, outcomes: chosen.map(each => ({url: each.url, title: each.title, company: each.company, status: 'started'}))};
    }});
  return {result, queued};
}

test('two batches of 10 in a row start 20 different jobs', async () => {
  const jobs = Array.from({length: 25}, (_, i) => job(i));
  const first = await press(jobs, 10), second = await press(jobs, 10);
  assert.equal(first.queued.length, 10);
  assert.equal(second.queued.length, 10);
  assert.equal(new Set([...first.queued, ...second.queued]).size, 20);
});

test('fewer open jobs than asked: the batch starts the new ones and says how many were already applying', async () => {
  const jobs = [...Array.from({length: 3}, (_, i) => job(100 + i, {stage: 'Applying'})), ...Array.from({length: 7}, (_, i) => job(110 + i))];
  const {result, queued} = await press(jobs, 10);
  assert.equal(queued.length, 7);
  assert.equal(result.alreadyApplying, 3);
  assert.match(result.message, /7 new; 3 already applying/);
});

test('a job already applying is never picked for a batch', () => {
  assert.deepEqual(pick([job(200, {stage: 'Applying'}), job(201)], 2).map(each => each.code), ['n201']);
});

test('a job whose preparation failed is not taken again by the next press', async () => {
  const jobs = [job(300, {kit: false}), job(301, {kit: false})];
  const asked = [];
  const prepare = async each => { asked.push(each.code); if (each.code === 'n300') return {ok: false, error: 'No posting text'}; each.kit = true; return {ok: true}; };
  await press(jobs, 1, prepare);
  await press(jobs, 1, prepare);
  assert.deepEqual(asked, ['n300', 'n301'], 'the second press drafts the next job, not the one that just failed');
});
