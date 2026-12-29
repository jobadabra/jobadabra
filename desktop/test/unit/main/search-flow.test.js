// Flow health of Find jobs (lib/search-flow.js): how a finished search is told, the one start and end it reports.
// Guard: privacy — the run's lines (which may name an employer) never leave the computer, only a code.
import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';
import {stoppedReason} from '../../../lib/pipeline-run.js';
import {queueEnding, searchEnding, searchFlow} from '../../../lib/search-flow.js';

const good = {ok: true, found: 180, new: 40, scored: 12, log: ['Digest ready: 10 jobs, 40 new.']};
const sent = [];
const track = () => { sent.length = 0; startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.60', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer: () => null, clearTimer: () => {}}); };
afterEach(() => startFlowHealth(null));

test('each ending: worked, its time up, stopped, no connection, gone quiet, not delivered, nothing found, nothing scored', () => {
  const cases = [
    [good, 'ok', ''], [{...good, endedByTime: true}, 'ok', ''], [{...good, endedByTime: true, scored: 0}, 'ok', ''], [{...good, ok: false, stopped: 'you'}, 'cancelled', ''], [null, 'cancelled', ''],
    [{ok: false, log: ['urllib.error.URLError: <urlopen error [Errno 8] nodename nor servname provided>']}, 'handoff', 'offline'],
    [{ok: false, log: [`⚠️ ${stoppedReason('no output for 15 min')} The last thing it did: reading Sam Clinic`, 'x']}, 'failed', 'went-quiet'],
    [{...good, ok: false, problem: 'Telegram refused the message'}, 'failed', 'not-delivered'],
    [{ok: false, log: ['TypeError: Sam Clinic']}, 'failed', 'failed'],
    [{...good, found: 0, new: 0, scored: 0}, 'failed', 'no-jobs'],
    [{...good, scored: 0}, 'failed', 'nothing-scored'], [{...good, scored: null}, 'failed', 'nothing-scored'],
    [{...good, new: 0, scored: 0}, 'ok', ''], [{ok: true, log: []}, 'ok', ''],   // nothing new to score; a run whose summary could not be read
  ];
  for (const [record, outcome, reason] of cases) {
    const ending = searchEnding(record);
    assert.deepEqual([ending.outcome, ending.reason], [outcome, reason], JSON.stringify(record));
    assert.ok(!ending.step || FLOWS.search.steps.includes(ending.step));
    assert.ok(['', 'failed', ...FLOWS.search.reasons].includes(ending.reason));
  }
  assert.equal(searchEnding({...good, scored: 0}, {ai: false}).outcome, 'ok', 'no AI set up: nothing is scored, by design');
});

// Gitar on #4624: a search whose time was up before its first score leaves the scores to the queue; that is no failure, unless the queue scores nothing either.
test('a search that left its scores to the queue is told when the queue ends, by what the queue scored', async () => {
  const unscored = {...good, endedByTime: true, scored: 0}, queue = (last, more = {}) => ({run: {ok: true, log: ['Scoring now: ab12', last], ...more}});
  for (const [record, done, want] of [
    [unscored, queue('Scored 9 of 12 job(s)'), ['ok', undefined]], [unscored, queue('Scored 0 of 12 job(s)'), ['failed', 'nothing-scored']], [unscored, queue('Scored 0 of 2 job(s)'), ['ok', undefined]],
    [{...good, scored: 0}, queue('Scored 4 of 12 job(s)'), ['ok', undefined]], [unscored, queue('x', {ok: false, stopped: 'you'}), ['cancelled', undefined]], [unscored, null, ['cancelled', undefined]],
    [good, queue('Scored 0 of 12 job(s)'), ['ok', undefined]],
  ]) {
    track();
    const run = searchFlow('you');
    let finish;
    run.begin();
    const told = run.end(record, new Promise(resolve => { finish = resolve; }));
    assert.equal(sent.length, record === good ? 2 : 1, 'a search with scores is told at once; the others wait for the queue');
    finish(done);
    await told;
    assert.deepEqual(sent.slice(1).map(item => [item.outcome, item.reason]), [want]);
  }
  assert.equal(queueEnding({ok: false, log: ['TypeError: Sam Clinic']}).reason, 'failed');
});

test('one start when it really runs, one end; a press that joined a running search sends nothing', () => {
  track();
  const run = searchFlow('schedule');
  run.begin(); run.end({ok: false, log: ['TypeError: Sam Clinic']}); run.end(good);
  searchFlow('you').end(good);
  searchFlow('somewhere').begin();
  assert.deepEqual(sent.map(item => [item.act, item.route, item.outcome, item.step, item.reason]),
    [['start', 'schedule', undefined, undefined, undefined], ['end', 'schedule', 'failed', 'search', 'failed'], ['start', 'other', undefined, undefined, undefined]]);
  assert.ok(!JSON.stringify(sent).includes('Sam'));
});

test('a search the free plan did not run is not a failed search', () => {
  assert.deepEqual(searchEnding({ok: false, notRun: true, log: ['⏸ not run']}), {outcome: 'cancelled', step: '', reason: ''});
});
