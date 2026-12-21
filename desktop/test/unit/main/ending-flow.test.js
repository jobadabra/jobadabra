// Flow health of Cancel application and Dismiss job (lib/ending-flow.js): what each ending reports, planted failures included.
// Guard: privacy — the answers name companies and errors; only a flow, a step, a code and seconds leave.
import assert from 'node:assert/strict';
import {afterEach, test} from 'node:test';
import {trackEnding} from '../../../lib/ending-flow.js';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';

afterEach(() => startFlowHealth(null));
function reports() {
  const sent = [];
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.80', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer: () => null, clearTimer: () => {}});
  return sent;
}
const ends = sent => sent.filter(item => item.act === 'end').map(item => [item.flow, item.route, item.outcome, item.step, item.reason || '']);

test('each ending is told once: done, nothing left to close, refused by the store, still open, left alone because it is being sent', async () => {
  const cases = [
    [say => { say.store(); return {ok: true, closed: true}; }, false, ['ok', 'store', '']],
    [say => { say.store(); return {ok: true, closed: false}; }, false, ['ok', 'store', '']],   // no page was left: the usual cancel of a closed form
    [say => { say.store(); return {ok: true, closed: false}; }, true, ['failed', 'close', 'form-not-closed']],
    [say => { say.store(); return {ok: false, error: 'Notion: Sam Clinic not updated'}; }, true, ['failed', 'store', 'store-refused']],
    [say => { say.leftAlone(); return {ok: false, error: 'Sam Clinic is being sent right now.'}; }, true, ['cancelled', 'close', '']],
  ];
  for (const flow of ['cancel', 'dismiss']) for (const [work, open, [outcome, step, reason]] of cases) {
    const sent = reports();
    let answer;
    assert.equal(await trackEnding(flow, 'background', async say => (answer = work(say)), () => open), answer, 'the window gets the same answer');
    assert.equal(sent.filter(item => item.act === 'start').length, 1);
    assert.deepEqual(ends(sent), [[flow, 'background', outcome, step, reason]]);
    assert.ok(!reason || FLOWS[flow].reasons.includes(reason));
    assert.doesNotMatch(JSON.stringify(sent), /Sam|Notion/);
  }
});

test('a throw goes on to the caller and says where it stopped', async () => {
  for (const [storing, reason] of [[false, 'form-not-closed'], [true, 'store-refused']]) {
    const sent = reports();
    await assert.rejects(trackEnding('cancel', 'chrome', async say => { if (storing) say.store(); throw new Error('Sam Clinic'); }), /Sam Clinic/);
    assert.deepEqual(ends(sent), [['cancel', 'chrome', 'failed', storing ? 'store' : 'close', reason]]);
    assert.doesNotMatch(JSON.stringify(sent), /Sam/);
  }
});
