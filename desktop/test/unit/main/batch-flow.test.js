// Flow health of Apply to jobs… (lib/batch-flow.js): how a batch's answer is told, with the one start and end it reports and the count of started jobs.
// Guard: privacy — the answer names jobs and errors; only a code and a count leave.
import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {createCheckFirst} from '../../../lib/apply-check-first.js';
import {NO_CHROME} from '../../../lib/apply.js';
import {batchEnding, trackBatch} from '../../../lib/batch-flow.js';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';

afterEach(() => startFlowHealth(null));
const rows = (...statuses) => statuses.map(status => ({status, title: 'Nurse', company: 'Sam Clinic', reason: 'Sam said no'}));

test('each answer: started, held for its check, no browser, a kit that failed, a form nobody could read, nothing left to start', () => {
  const cases = [
    [{ok: true, outcomes: rows('started', 'failed')}, 'ok', ''], [{ok: true, check: {plan: 'p1', jobs: []}}, 'handoff', 'form-check'],
    [{ok: false, code: 'BACKGROUND_BROWSER_MISSING', error: 'x', outcomes: rows('not-started')}, 'handoff', 'no-browser'], [{ok: false, error: NO_CHROME}, 'failed', 'no-browser'],
    [{ok: false, error: 'x', outcomes: rows('ineligible', 'failed')}, 'failed', 'not-prepared'], [{ok: false, error: 'x', outcomes: [...rows('skipped'), {status: 'skipped', fault: 'not-read'}]}, 'failed', 'not-read'],
    [{ok: false, error: 'x', outcomes: [{status: 'failed', fault: 'not-saved'}]}, 'failed', 'not-saved'], [{ok: false, error: 'x', outcomes: rows('skipped', 'skipped')}, 'handoff', 'none-to-start'],
    [{ok: false, error: 'x', outcomes: rows('ineligible', 'busy', 'not-started')}, 'handoff', 'none-to-start'], [{ok: false, error: 'None of your open jobs can start'}, 'handoff', 'none-to-start'],
  ];
  for (const [answer, outcome, code] of cases) {
    const said = batchEnding(answer);
    assert.deepEqual([said.ok ? 'ok' : said.handoff ? 'handoff' : 'failed', said.code || ''], [outcome, code]);
    assert.ok(!code || FLOWS.batch.reasons.includes(code));
  }
});

test('a batch reports one start and one end and passes its answer on; a started one counts its jobs once, a held one does not', async () => {
  const sent = [], used = [], track = (name, props) => used.push([name, props]);
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.60', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer: () => null, clearTimer: () => {}});
  const started = {ok: true, outcomes: rows('started', 'started', 'busy')}, held = {ok: true, check: {plan: 'p1', jobs: rows('x')}};
  assert.equal(await trackBatch('fill', track, async () => started), started);
  assert.equal(await trackBatch('auto', track, async () => held), held);
  assert.equal((await trackBatch('chrome', track, async () => ({ok: true, jobs: ['Nurse · Sam Clinic']}))).ok, true);
  await trackBatch('agents', track, async () => ({ok: true, inApp: true, sessions: 3}));
  await assert.rejects(trackBatch('checked', track, async () => { throw new Error('Sam Clinic'); }), /Sam Clinic/);
  assert.deepEqual(sent.filter(item => item.act === 'end').map(item => [item.route, item.outcome, item.step, item.reason]),
    [['fill', 'ok', 'prepare', undefined], ['auto', 'handoff', 'prepare', 'form-check'], ['chrome', 'ok', 'prepare', undefined], ['agents', 'ok', 'prepare', undefined], ['checked', 'failed', 'start', 'failed']]);
  assert.deepEqual(used, [['apply_started', {how: 'background', batch: true, jobs: 2}], ['apply_started', {how: 'extension', batch: true, jobs: 1}], ['apply_started', {how: 'claude', batch: true, jobs: 3}]]);
  assert.ok(!/Sam|Nurse/.test(JSON.stringify([sent, used])));
});

// Why (12 Dec 2026, Gitar on #4632): "skipped" says not eligible and busy too, and a batch of not eligible jobs was told as a form check that could not read.
test('a checked batch whose jobs are all not eligible is no failure; one whose forms could not be read is', async () => {
  const answerFor = async read => {
    const batches = createCheckFirst({read: async () => read, enqueue: async () => ({ok: true, outcomes: []}), openInChrome: async () => ({ok: true, outcomes: []})});
    const held = await batches.hold([{url: 'https://jobs.example/a', title: 'Nurse', company: 'Sam Clinic'}]);
    await batches.readOne(held.check.plan, 'https://jobs.example/a');
    return batchEnding(await batches.confirm(held.check.plan, []));
  };
  assert.deepEqual(await answerFor({unreadable: true, why: 'not eligible'}), {ok: false, code: 'none-to-start', handoff: true});
  assert.deepEqual(await answerFor({unreadable: true, why: 'busy'}), {ok: false, code: 'none-to-start', handoff: true});
  assert.deepEqual(await answerFor({unreadable: true, why: 'timeout'}), {ok: false, code: 'not-read'});
  assert.deepEqual(await answerFor(null), {ok: false, code: 'not-read'});
});
