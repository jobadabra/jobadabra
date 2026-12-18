// Apply to N jobs takes N jobs with no application session yet (owner, 17 Dec 2026: three "Apply to 10" presses left Applying at 12, not 30): a job already
// Applying keeps its session for its own Apply only, and a job whose preparation failed is not taken again by the next press (lib/apply.js pick, pickMissing).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pick, start} from '../../../lib/apply.js';

const job = (id, more = {}) => ({code: `n${id}`, url: `https://jobs.example.test/n${id}`, title: `Role ${id}`, company: 'Acme', status: 'saved', stage: 'Kit ready', kit: true, fit: 99 - id, ...more});
const storage = {settings: () => ({apply: {mode: 'fill', chosenAt: '2026-12-17T00:00:00Z'}})};
// One press of Apply to n in the background: the queue marks each queued job Applying, as the app's hidden browser does.
async function press(jobs, n, prepare = null, release = async () => false) {
  const queued = [];
  const result = await start(storage, {n, mode: 'background', applyMode: 'auto'}, () => assert.fail('no browser opens'), async () => ({jobs}), undefined, undefined, prepare, () => {},
    {release, enqueue: async chosen => {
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

// Review of #4824: a job whose hidden-browser run ended with no answer was released and started again before; it must not be stuck at Applying for good.
test('a job whose hidden-browser run ended with no answer is released and started again, only as many as the batch needs', async () => {
  const jobs = [job(400), job(401, {stage: 'Applying'}), job(402, {stage: 'Applying'}), job(403, {stage: 'Applying'})];
  const ended = new Set([jobs[1].url, jobs[3].url]), released = [];
  const release = async url => { if (!ended.has(url)) return false; released.push(url); return true; };
  const {queued, result} = await press(jobs, 2, null, release);
  assert.deepEqual(queued, ['n400', 'n401'], 'the new job, then the best ended run');
  assert.deepEqual(released, [jobs[1].url], 'n403 ended too but was not needed: its card stays');
  assert.equal(result.alreadyApplying, undefined, 'the batch got its 2');
});

test('nothing new to start: the batch still says why its own drafted jobs failed', async () => {
  const jobs = [job(500, {kit: false}), job(501, {stage: 'Applying'})];
  const {result} = await press(jobs, 1, async () => ({ok: false, error: 'No posting text'}));
  assert.equal(result.ok, false);
  assert.deepEqual(result.outcomes.map(item => [item.status, item.reason]), [['failed', 'No posting text']]);
});

// Review of #4824: a stopped batch queues and opens nothing, so it releases no ended run either.
test('a stopped batch releases no ended run', async () => {
  const jobs = [job(600, {stage: 'Applying'})], released = [], stop = new AbortController();
  stop.abort();
  const result = await start(storage, {n: 1, mode: 'background', applyMode: 'auto'}, () => assert.fail('no browser opens'), async () => ({jobs}), undefined, undefined, null, () => {},
    {signal: stop.signal, release: async url => { released.push(url); return true; }, enqueue: async () => assert.fail('nothing is queued')});
  assert.deepEqual(released, []);
  assert.equal(result.ok, false);
});

// Owner, 18 Dec 2026 (via coordinator 27): "Apply to jobs…", Background, 7: the pick took the 7 best matches, 3 already held a background form waiting in Needs you (their stage is not
// Applying), the queue skipped them as busy and 4 started with nothing said. A job with an open application session, in any mode, is never picked: the next best fills its place.
test('the owner\'s case: jobs whose form waits in Needs you are not picked; the next best fill the batch, and the count left is said', async () => {
  const terminals = await import('../../../lib/terminals.js');
  const jobs = Array.from({length: 10}, (_, i) => job(500 + i));
  for (const each of jobs.slice(0, 3)) { terminals.startForm({id: `held-${each.code}`, url: each.url, company: 'Acme'}); terminals.record(`held-${each.code}`).background = {mode: 'fill', state: 'needs_user_handoff', manualOverride: true}; }
  terminals.startForm({id: 'filling-n530', url: job(530).url, company: 'Acme'}); terminals.record('filling-n530').background = {mode: 'fill', state: 'filling', manualOverride: false};   // still filling in the hidden browser
  try {
    const {queued, result} = await press(jobs, 7);
    assert.deepEqual(queued, jobs.slice(3, 10).map(each => each.code), 'the 7 next best, none of the 3 held');
    assert.equal(result.alreadyApplying, undefined, 'the batch got its 7');
    const few = await press(Array.from({length: 5}, (_, i) => job(520 + i)).concat(jobs.slice(0, 3), [job(530)]), 9);
    assert.equal(few.queued.length, 5);
    assert.deepEqual([few.result.waitingForYou, few.result.alreadyApplying], [3, 1], 'a form waiting for the person is told apart from one still filling');
    assert.match(few.result.message, /5 new; 3 waiting for you in Applying; 1 already applying/);
  } finally { for (const each of jobs.slice(0, 3)) terminals.remove(`held-${each.code}`); terminals.remove('filling-n530'); }
});

test('a form open in the person\'s Chrome is not skipped: the batch refocuses its one tab (the one-tab rule)', () => {
  return import('../../../lib/terminals.js').then(terminals => {
    const open = job(550);
    terminals.startForm({id: 'chrome-n550', url: open.url, company: 'Acme'});
    try { assert.deepEqual(pick([open], 1).map(each => each.code), ['n550']); } finally { terminals.remove('chrome-n550'); }
  });
});

test('positive control: a job whose session ended (an outcome) is picked again', () => {
  return import('../../../lib/terminals.js').then(terminals => {
    const done = job(540), row = terminals.startForm({id: 'ended-n540', url: done.url, company: 'Acme'});
    terminals.setOutcome(row.id, 'cancelled');
    try { assert.deepEqual(pick([done], 1).map(each => each.code), ['n540']); } finally { terminals.remove('ended-n540'); }
  });
});
