// Flow health of Tailor CV and the job's letter: each run tells one end, with the step and the reason it stopped at, and the window's answer is passed on as it was.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';
import {errorReason, trackTailoring} from '../../../lib/tailor-flow.js';

const listen = t => {
  const ends = [];
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, now: () => 0, setTimer: () => 1, clearTimer() {},
    record: (kind, said) => { if (said.act === 'end') ends.push([said.flow, said.route, said.outcome, said.step || '', said.reason || '']); }});
  t.after(() => startFlowHealth(null));
  return ends;
};

test('a tailoring tells the step and the reason it stopped at, never the error\'s text', async t => {
  const ends = listen(t);
  const answer = {ok: false, error: 'Müller GmbH: provider said no'};
  const given = await trackTailoring('tailor', 'you', async flow => { flow.step('write'); flow.why(Object.assign(new Error(answer.error), {status: 429})); return answer; });
  assert.equal(given, answer, 'the window gets its own answer');
  await trackTailoring('tailor', 'batch', async flow => { flow.step('posting'); flow.why('no-cv'); return {ok: false}; });
  await trackTailoring('letter', 'again', async flow => { flow.step('print'); flow.why(new Error('disk')); return {ok: false}; });
  assert.deepEqual(ends, [['tailor', 'you', 'failed', 'write', 'limit'], ['tailor', 'batch', 'handoff', 'posting', 'no-cv'], ['letter', 'again', 'failed', 'print', 'failed']]);
});

test('once the CV is kept the attempt is over: what follows it cannot turn it into a failure', async t => {
  const ends = listen(t);
  await trackTailoring('tailor', 'you', async flow => { flow.step('print'); flow.done(); flow.why(new Error('the notice')); return {ok: false}; });
  assert.deepEqual(ends, [['tailor', 'you', 'ok', 'print', '']]);
});

test('every reason an error can give, and every step and code the handlers name, is one the tracker lets through', () => {
  for (const error of [{status: 401}, {status: 402}, {status: 403}, {status: 429}, {kind: 'signed-out'}, {kind: 'limit'}, {kind: 'missing'}, {text: 'needs git-bash'}]) {
    for (const flow of ['tailor', 'letter']) assert.ok(FLOWS[flow].reasons.includes(errorReason(error)), `${flow}: ${errorReason(error)}`);
  }
  for (const [flow, file] of [['tailor', 'kit-handlers.js'], ['letter', 'job-letter-handlers.js'], ['tailor', 'prepare-cv.js']]) {
    const code = readFileSync(new URL(`../../../lib/${file}`, import.meta.url), 'utf8');
    assert.deepEqual([...code.matchAll(/flow\.step\('([^']+)'\)/g)].map(match => match[1]).filter(step => !FLOWS[flow].steps.includes(step)), []);
    assert.deepEqual([...code.matchAll(/flow\.why\('([^']+)'\)/g)].map(match => match[1]).filter(reason => !FLOWS[flow].reasons.includes(reason)), []);
  }
});
