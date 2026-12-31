// How long the person waits for a form, and how a Continue ends (lib/open-flow.js): one start and one end per press, a lost answer is a failure, nothing but codes and seconds leaves.
// Guard: privacy — the answers name jobs and errors; only a code and seconds leave.
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {trackBatch} from '../../../lib/batch-flow.js';
import {FLOWS, startAttempt, startFlowHealth} from '../../../lib/flow-health.js';
import {answersOffered} from '../../../lib/continue-report.js';
import {createOpenFlow} from '../../../lib/open-flow.js';

let sent, at;
beforeEach(() => { sent = []; at = 0; startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '1', record: (_kind, fields) => sent.push(fields), track: () => {}, now: () => at, setTimer: () => null, clearTimer: () => {}}); });
afterEach(() => startFlowHealth(null));
const ends = () => sent.filter(each => each.act === 'end').map(({flow, outcome, reason = '', seconds, step}) => [flow, outcome, reason, seconds, step].join(' '));
const make = (states = {}) => createOpenFlow({stateOf: id => states[id] || '', start: startAttempt});
const moved = (flow, id, state, reason = '') => flow.session('update', {id, background: {state, reason}});

test('a Continue ends when the browser takes the form, with the seconds from the press; still queued says nothing', async () => {
  const flow = make({s1: 'queued'});
  await flow.continued('notion', () => true, async () => { at = 9000; return {ok: true, how: 'kept', sessions: ['s1']}; });
  moved(flow, 's1', 'queued');
  assert.deepEqual(ends(), []);
  at = 14_000; moved(flow, 's1', 'preflight'); moved(flow, 's1', 'ready_for_review');
  assert.deepEqual([ends(), sent[0].route], [['continue ok kept 14 open'], 'notion']);
});

test('a Continue that starts empty although there were answers is a failure; with none it is ok once it opens', async () => {
  const flow = make({s2: 'preflight'});
  await flow.continued('sqlite', () => true, async () => ({ok: true, how: 'fresh', sessions: ['s1']}));
  await flow.continued('sqlite', () => false, async () => ({ok: true, how: 'fresh', sessions: ['s2']}));
  assert.deepEqual(ends(), ['continue failed answers-lost 0 press', 'continue ok fresh 0 open']);
});

test('a form filled again with no saved copy says so to the person; with a copy, or with no answers before, it says nothing', async () => {
  const flow = make({});
  const said = async (had, noCopy) => (await flow.continued('sqlite', () => had, async () => ({ok: true, how: 'fresh', sessions: ['s1']}), () => noCopy)).answersLost === true;
  assert.deepEqual([await said(true, true), await said(true, false), await said(false, true)], [true, false, false]);
});

test('each refusal says its own code: a right one is the person\'s turn, a browser or a store that did not answer is a failure', async () => {
  const cases = [[{code: 'BACKGROUND_BROWSER_MISSING'}, 'handoff', 'no-browser'], [{code: 'no-room'}, 'handoff', 'no-room'], [{code: 'sent-unsure', error: 'Acme said no'}, 'handoff', 'sent-unsure'], [{code: 'linkedin-paused'}, 'handoff', 'linkedin-paused'],
    [{outcomes: [{status: 'busy'}]}, 'handoff', 'held'], [{outcomes: [{status: 'ineligible'}]}, 'handoff', 'not-eligible'], [{busy: true}, 'failed', 'browser-silent'], [{code: 'not-read'}, 'failed', 'not-read'], [{code: 'no-session'}, 'failed', 'no-session'],
    [{outcomes: [{status: 'failed', fault: 'not-saved', company: 'Acme'}]}, 'failed', 'not-saved'], [{error: 'Acme said no'}, 'failed', 'other']];
  for (const [answer, outcome, code] of cases) {
    sent.length = 0;
    const given = {ok: false, ...answer};
    assert.equal(await make().continued('notion', () => true, async () => given), given);
    assert.deepEqual(ends(), [`continue ${outcome} ${code} 0 press`]);
    assert.ok(code === 'other' || FLOWS.continue.reasons.includes(code));
    assert.doesNotMatch(JSON.stringify(sent), /Acme/);
  }
});

test('a batch ends with its first form; ended before any opened: cancelled by the person, else a failure', async () => {
  const flow = make({a: 'queued', b: 'queued'}), batch = (work = async () => ({ok: true, sessions: ['a', 'b']}), prepared) => flow.batch('notion', work, prepared);
  await batch(); at = 25_000; moved(flow, 'b', 'preflight'); moved(flow, 'a', 'preflight');
  await batch(undefined, () => true); moved(flow, 'a', 'preflight');
  await batch(); moved(flow, 'a', 'needs_user_handoff', 'cancelled'); flow.session('update', {id: 'b', removed: true});
  await batch(); moved(flow, 'a', 'needs_user_handoff', 'cancelled'); moved(flow, 'b', 'needs_user_handoff', 'browser_session_unavailable');
  await batch(async () => ({ok: false, stopped: true})); await batch(async () => ({ok: false, outcomes: []})); await batch(async () => ({ok: true, check: {jobs: []}}));
  assert.deepEqual(ends().map(each => each.split(' ').slice(1, 4).join(' ')), ['ok ready 25', 'ok prepared 0', 'cancelled  0', 'failed never-opened 0', 'cancelled  0', 'handoff none-to-start 0', 'handoff form-check 0']);
});

test('a throw is a failure and still reaches the caller; a report that breaks never breaks the press', async () => {
  await assert.rejects(make().continued('notion', () => true, async () => { throw new Error('Acme'); }), /Acme/);
  assert.deepEqual(ends(), ['continue failed failed 0 press']);
  const broken = createOpenFlow({start: () => { throw new Error('no tracker'); }, stateOf: () => ''});
  assert.deepEqual(await broken.batch('notion', async () => ({ok: true, sessions: ['a']})), {ok: true, sessions: ['a']});
});

test('one job of a batch the store did not take is told, though the batch worked', async () => {
  await trackBatch('fill', () => {}, async () => ({ok: true, sessions: ['a'], outcomes: [{status: 'started'}, {status: 'failed', fault: 'not-saved', company: 'Acme'}]}));
  assert.deepEqual(ends().sort(), ['background failed not-saved 0 queue', 'batch ok  0 prepare']);
});

test('answers typed before a restart and only offered after it are a failed Continue; none says nothing', () => {
  answersOffered('sqlite', 0);
  assert.deepEqual(sent, []);
  answersOffered('sqlite', 3);
  assert.deepEqual(ends(), ['continue failed answers-offered 0 ']);   // not "answers-lost", which is told as a form that started empty
});

test('a Continue on a form a restart is still bringing back ends when it opens, not at the press (21 Dec 2026)', async () => {
  const flow = make({s1: 'queued', s2: 'filling'});
  await flow.continued('notion', () => true, async () => ({ok: true, how: 'running', sessions: ['s1']}));
  assert.deepEqual(ends(), [], 'still in line');
  at = 42_000; moved(flow, 's1', 'preflight');
  await flow.continued('notion', () => true, async () => ({ok: true, how: 'running', sessions: ['s2']}));
  assert.deepEqual(ends(), ['continue ok running 42 open', 'continue ok running 0 press']);
});
