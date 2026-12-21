// Guard: privacy — a problem report (lib/problem-report.js) carries only fixed words, whole numbers and a random id: never a sentence, an address, a path or an employer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DAY_CAP, createProblemReporter, reportProblem, startProblemReports} from '../../../lib/problem-report.js';
import {CHECKS} from '../../../renderer/state-checks.js';
import {applyFlowWatch} from '../../../lib/apply-flow-watch.js';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {create} from '../../../lib/telemetry.js';

function app({files = {}, settings = {}} = {}) {
  const posts = [], clock = {at: Date.parse('2026-12-21T10:00:00Z')};
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = create(storage, {version: '1', now: () => clock.at, fetcher: async (_url, init) => { posts.push(...JSON.parse(init.body).events); return {ok: true}; }});
  return {posts, files, settings, clock, storage, telemetry, report: createProblemReporter({storage, record: telemetry.record, flush: telemetry.flush, enabled: telemetry.enabled, now: () => clock.at})};
}
const A69 = {signal: 'state', check: 'ready-open-question', code: 'answer-named', flow: 'background', step: 'ready', key: 's1'};

test('nothing a person wrote or read leaves, whichever field it is put in; a report made while another is being sent is not lost', async () => {
  const one = app(), leaks = ['Do you need a visa?', 'https://jobs.harbor.example/42', '/Users/sam/cv.pdf', 'harbor-mobility'];
  for (const leak of leaks) {
    one.report({...A69, key: leak, code: leak, flow: leak, step: leak, attempt: leak, store: leak, seconds: leak, n: leak, button: leak, trail: [[leak, 3], [leak, leak], leak], company: leak});
    assert.equal(one.report({...A69, check: leak}), false);
    assert.equal(one.report({...A69, signal: leak}), false);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(one.posts.length, leaks.length);
  const sent = JSON.stringify([one.posts, one.telemetry.shown()]);
  for (const leak of leaks) assert.ok(!sent.includes(leak), leak);
  assert.deepEqual([one.posts[0].kind, one.posts[0].code, one.posts[0].button, one.posts[0].trail], ['problem', 'other', 'other', [['other', 3]]]);
});

test('sent at once, once per application and cause, also after a restart, and shown in "See what\'s sent"', () => {
  const one = app();
  assert.deepEqual([one.report(A69), one.report(A69), app({files: one.files}).report(A69), one.report({...A69, key: 's2'})], [true, false, false, true]);
  assert.equal(one.posts[0].check, 'ready-open-question');
  assert.equal(one.telemetry.shown()[0].kind, 'problem');
});

test('a report made while a send is on its way leaves in that same send, not at the next tick', async () => {
  const files = {}, settings = {}, posts = [], answers = [];
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = create(storage, {version: '1', now: () => Date.parse('2026-12-21T10:00:00Z'), fetcher: (_url, init) => { posts.push(JSON.parse(init.body).events.map(item => item.code)); return new Promise(resolve => { answers.push(() => resolve({ok: true})); }); }});
  const report = createProblemReporter({storage, record: telemetry.record, flush: telemetry.flush, enabled: telemetry.enabled, now: () => Date.parse('2026-12-21T10:00:00Z')});
  report(A69);
  report({...A69, code: 'answer'});
  assert.deepEqual(posts, [['answer-named']], 'the second waits for the first');
  answers[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posts, [['answer-named'], ['answer']]);
});

test('at most 20 a day; nothing sent or written with reports off; a full disk never reaches the caller', () => {
  const one = app();
  for (let i = 0; i < DAY_CAP + 5; i++) one.report({...A69, key: `s${i}`});
  assert.equal(JSON.parse(one.files['problems-told.json']).n, DAY_CAP);
  one.clock.at += 86400_000;
  assert.equal(one.report({...A69, key: 'tomorrow'}), true);
  const off = app({settings: {telemetry: false}});
  assert.deepEqual([off.report(A69), off.posts, off.files], [false, [], {}]);
  const full = createProblemReporter({storage: {readText: () => '', writeText: () => { throw new Error('disk full'); }}, record: () => assert.fail('sent'), flush: () => {}, enabled: () => true});
  assert.equal(full(A69), false);
});

test('a problem of the window gets the flow attempt it belongs to, never its session', async () => {
  const one = app(), direct = {storage: one.storage, record: one.telemetry.record, flush: one.telemetry.flush, enabled: one.telemetry.enabled}, session = 'harbor-mobility';
  startFlowHealth({...direct, version: '1', track: () => {}, setTimer: () => null, clearTimer: () => {}});
  startProblemReports(direct);
  applyFlowWatch.session('update', {id: session, kind: 'form', startedAt: new Date().toISOString(), background: {state: 'ready_for_review', mode: 'fill', reason: ''}});   // words-ok: our own state; clock: relative the app's one watcher runs on the real clock and takes only a session started now
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reportProblem({signal: 'state', key: session, check: 'ready-open-question', code: 'fields-left', seconds: 5}), true);
  startFlowHealth(null); startProblemReports(null);
  assert.equal(reportProblem({...A69, key: 's9'}), false, 'reporting never started: demo, a run from source');
  await new Promise(resolve => setImmediate(resolve));
  const flow = one.posts[0], problem = one.posts.at(-1);
  assert.deepEqual([problem.kind, problem.check, problem.code, problem.flow, problem.step, problem.attempt, problem.seconds, problem.trail], ['problem', 'ready-open-question', 'fields-left', 'background', 'ready', flow.attempt, 5, [['queue', 0], ['ready', 0]]]);
  assert.ok(!JSON.stringify(one.posts).includes(session));
});

test('every code has the shape the site keeps', () => {
  for (const code of Object.values(CHECKS).flat()) assert.match(code, /^[a-z][a-z0-9_-]{0,39}$/);
});
