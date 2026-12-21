// Guard: safety and data — a "Was it sent?" a day old is settled only by evidence (the Gmail check), a job is never called not sent without a Gmail read a day after its press, and nothing is filled or sent (A159, lib/unknown-settle.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DAY_MS, oldUnknown, settleOldUnknowns, startUnknownSettle, verdictOf} from '../../../lib/unknown-settle.js';
import {CHECKS} from '../../../renderer/state-checks.js';
import {cleanProblem, createProblemReporter} from '../../../lib/problem-report.js';

const NOW = Date.parse('2026-12-22T12:00:00Z'), HOUR = 3_600_000;
const held = (hoursAgo, more = {}) => ({state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: NOW - hoursAgo * HOUR, ...more});

test('only an outcome still unknown a day after its press is judged', () => {
  assert.equal(oldUnknown(held(25), NOW), NOW - 25 * HOUR);
  assert.equal(oldUnknown(held(23), NOW), 0, 'younger than a day');
  assert.equal(oldUnknown(held(90, {afterPress: 'moved'}), NOW), 0, 'a page that moved on keeps its place in Sent');
  assert.equal(oldUnknown(held(90, {reason: 'captcha_runtime'}), NOW), 0);
  assert.equal(oldUnknown(held(90, {state: 'receipt_confirmed'}), NOW), 0);
  assert.equal(oldUnknown(held(90, {afterPress: 'form'}), NOW), NOW - 90 * HOUR, 'a form still open is still unknown');
  assert.equal(oldUnknown(null, NOW), 0);
});

test('the evidence: the employer\'s answer in the Gmail check is Sent; a Gmail read a day after the press with none is not sent; anything less waits', () => {
  const pressedAt = NOW - 30 * HOUR;
  assert.equal(verdictOf({pressedAt, stage: 'Confirmation received', mailOkAt: 0}), 'sent');
  for (const stage of ['Rejected', 'Withdrawn', 'No response']) assert.equal(verdictOf({pressedAt, stage, mailOkAt: pressedAt + 2 * DAY_MS}), 'wait', `${stage} can be left from an earlier application: neither Sent nor not sent`);
  assert.equal(verdictOf({pressedAt, stage: 'Interviewing', mailOkAt: 0}), 'sent');
  assert.equal(verdictOf({pressedAt, stage: 'Applying', mailOkAt: pressedAt + DAY_MS}), 'not-sent');
  assert.equal(verdictOf({pressedAt, stage: 'Applying', mailOkAt: pressedAt + DAY_MS - 1}), 'wait', 'the mail was read too soon after the press');
  assert.equal(verdictOf({pressedAt, stage: 'Applying', mailOkAt: 0}), 'wait', 'Gmail is not connected or never read');
  assert.equal(verdictOf({pressedAt, stage: 'Applied', mailOkAt: 0}), 'wait', 'Applied alone is the app\'s own mark, not the employer\'s answer');
});

test('the owner\'s four jobs: each is reported, the confirmed one goes to Sent, the others end as not sent; a young one and a failing one change nothing else', async () => {
  const items = [
    {id: 'amboss', url: 'u1', background: held(17 + 24, {afterPress: 'form'})}, {id: 'quantexa', url: 'u2', background: held(26)}, {id: 'clera', url: 'u3', background: held(25)},
    {id: 'flink', url: 'u4', background: held(96)}, {id: 'young', url: 'u5', background: held(2)}, {id: 'filling', url: 'u6', background: {state: 'filling'}},
  ];
  const done = [], logged = [], reports = [];
  const out = await settleOldUnknowns({
    list: () => items, stages: async () => new Map([['u4', 'Confirmation received'], ['u1', 'Applying']]), mailOkAt: () => NOW - HOUR, now: NOW,
    sent: async item => { done.push(['sent', item.id]); }, notSent: async item => { if (item.id === 'clera') throw new Error('store busy'); done.push(['not-sent', item.id]); },
    report: fields => reports.push(fields), log: (text, fields) => logged.push([text, fields]),
  });
  assert.deepEqual(done, [['not-sent', 'amboss'], ['not-sent', 'quantexa'], ['sent', 'flink']]);
  assert.deepEqual(out, [{id: 'amboss', verdict: 'not-sent'}, {id: 'quantexa', verdict: 'not-sent'}, {id: 'flink', verdict: 'sent'}]);
  assert.equal(reports.length, 4, 'one report per old question, the failing one too');
  assert.deepEqual(reports.map(fields => fields.key), ['amboss', 'quantexa', 'clera', 'flink'], 'each with its own session, so the reporter tells each once');
  assert.ok(reports.every(fields => Object.keys(fields).join() === 'key,seconds' && Number.isInteger(fields.seconds)), 'the key stays in the app; only a whole number leaves');
  assert.match(logged.find(([, fields]) => fields.session === 'clera')[0], /not settled/);
  const amboss = logged.find(([, fields]) => fields.session === 'amboss');
  assert.deepEqual([amboss[0], amboss[1].after, amboss[1].mailReadAfterPress, amboss[1].hours], ['"Was it sent?" a day old: not-sent', 'form', true, 41], 'the log says what the verdict stood on');
});

test('without a Gmail read after the press nothing is changed, only reported; with no old question the jobs are not even read', async () => {
  const done = [], reports = [];
  const deps = {mailOkAt: () => 0, now: NOW, sent: async () => done.push('sent'), notSent: async () => done.push('not-sent'), report: fields => reports.push(fields), log() {}};
  assert.deepEqual(await settleOldUnknowns({...deps, list: () => [{id: 'a', url: 'u', background: held(50)}], stages: async () => new Map()}), [{id: 'a', verdict: 'wait'}]);
  assert.deepEqual([done, reports.length], [[], 1]);
  assert.deepEqual(await settleOldUnknowns({...deps, list: () => [{id: 'b', url: 'u', background: held(2)}], stages: async () => { throw new Error('must not be read'); }}), []);
});

test('settling as not sent does what the person\'s own "It was not sent" does, in its order, and never fills or sends; the report is one the reporter lets out', async () => {
  const calls = [], item = {id: 's1', url: 'https://jobs.example/apply', background: held(30)};
  let ended = null;
  const pass = startUnknownSettle({
    pipeline: {jobs: async () => ({jobs: [{url: item.url, stage: 'Applying'}]}), unapply: async (_, url) => { calls.push(['unapply', url]); return {ok: true}; }, setStatus: async () => { calls.push(['setStatus']); return {ok: true}; }, onRunEnd: run => { ended = run; }},
    storage: {settings: () => ({lastMailOkAt: new Date(Date.now() - HOUR).toISOString()})}, terminals: {list: () => [{...item, background: {...item.background, submittedAt: Date.now() - 30 * HOUR}}], setOutcome: (id, outcome) => calls.push(['outcome', outcome]), remove: id => calls.push(['remove', id])},
    background: () => ({notSent: async url => { calls.push(['notSent', url]); return true; }}), leaveOut: (_, url) => calls.push(['leaveOut', url]), report: fields => calls.push(['report', Object.keys(fields).join()]), log() {}, after() {},
  });
  await pass();
  assert.deepEqual(calls, [['report', 'key,seconds'], ['unapply', item.url], ['outcome', 'not submitted'], ['notSent', item.url], ['leaveOut', item.url], ['remove', 's1']]);
  assert.equal(typeof ended, 'function', 'it looks again after every run that ended');
  assert.deepEqual(CHECKS['sent-unknown-long'], ['day']);
  assert.deepEqual(cleanProblem({signal: 'state', check: 'sent-unknown-long', code: 'day', seconds: 90_000}), {signal: 'state', check: 'sent-unknown-long', code: 'day', seconds: 90_000});
});

test('through the real reporter each stuck job is told once, however many passes run; a wait is logged once', async () => {
  let kept = '';
  const told = [], logged = [], waited = new Set();
  const reporter = createProblemReporter({storage: {readText: () => kept, writeText: (_, text) => { kept = text; }}, record: (kind, fields) => told.push(fields), flush() {}, enabled: () => true, now: () => NOW});
  const deps = {list: () => ['a', 'b', 'c', 'd'].map(id => ({id, url: id, background: held(50)})), stages: async () => new Map(), mailOkAt: () => 0, now: NOW, waited, sent: async () => {}, notSent: async () => {},
    report: ({key, seconds}) => reporter({key, signal: 'state', check: 'sent-unknown-long', code: 'day', seconds}), log: text => logged.push(text)};
  for (let pass = 0; pass < 3; pass += 1) await settleOldUnknowns(deps);
  assert.equal(told.length, 4, 'four jobs, four reports, none again');
  assert.ok(told.every(fields => !('key' in fields)), 'the session id never leaves');
  assert.equal(logged.length, 4);
});
