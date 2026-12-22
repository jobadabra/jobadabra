// Guard: safety and data — a "Was it sent?" a day old is settled only by evidence (the Gmail check), a job is never called not sent without a Gmail read a day after its press, and nothing is filled or sent (A159, lib/unknown-settle.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DAY_MS, LATE_MS, oldUnknown, settleOldUnknowns, startUnknownSettle, stuckWhy, verdictOf} from '../../../lib/unknown-settle.js';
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

test('the owner\'s four jobs: the confirmed one goes to Sent, the others end as not sent, and none is reported: the app settled them itself; a young one and a failing one change nothing else', async () => {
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
  // Why (23 Dec 2026, via coordinator 27): the owner was alerted twice of questions the same pass then settled.
  assert.deepEqual(reports, [], 'settled, or failed for the first time: no problem yet');
  assert.match(logged.find(([, fields]) => fields.session === 'clera')[0], /not settled/);
  const amboss = logged.find(([, fields]) => fields.session === 'amboss');
  assert.deepEqual([amboss[0], amboss[1].after, amboss[1].mailReadAfterPress, amboss[1].hours], ['"Was it sent?" a day old: not-sent', 'form', true, 41], 'the log says what the verdict stood on');
});

test('what the app cannot settle, and why; a question that only waits for the next Gmail check is no problem', () => {
  const pressedAt = NOW - 30 * HOUR, base = {pressedAt, stage: 'Applying', mailOkAt: NOW - 10 * HOUR, gmailOn: true, awakeFor: 5 * HOUR, now: NOW};
  assert.equal(stuckWhy(base), '', 'read 20 h after the press: the next check settles it');
  assert.equal(stuckWhy({...base, gmailOn: false}), 'gmail-off');
  assert.equal(stuckWhy({...base, stage: 'Rejected'}), 'earlier-end', 'no Gmail check will ever settle it');
  const late = {...base, pressedAt: NOW - 90 * HOUR, mailOkAt: NOW - 80 * HOUR};
  assert.equal(stuckWhy(late), 'gmail-old');
  assert.equal(stuckWhy({...late, mailOkAt: 0}), 'gmail-never');
  assert.equal(stuckWhy({...late, awakeFor: 10 * 60_000}), '', 'a laptop closed for a weekend: its Gmail check has not had its turn yet');
  assert.equal(stuckWhy({...late, mailOkAt: NOW - LATE_MS + 1}), '', 'twice the longest schedule (once a day) has not passed since the last read');
  assert.equal(stuckWhy({...base, pressedAt: NOW - LATE_MS + 1, mailOkAt: 0}), '', 'nor since the press');
  assert.equal(LATE_MS, 2 * DAY_MS);
});

test('without a Gmail read after the press nothing is changed, only reported with its reason; with no old question the jobs are not even read', async () => {
  const done = [], reports = [];
  const deps = {mailOkAt: () => NOW - 75 * HOUR, gmailOn: () => true, awakeFor: () => DAY_MS, now: NOW, sent: async () => done.push('sent'), notSent: async () => done.push('not-sent'), report: fields => reports.push(fields), log() {}};
  assert.deepEqual(await settleOldUnknowns({...deps, list: () => [{id: 'a', url: 'u', background: held(80)}], stages: async () => new Map()}), [{id: 'a', verdict: 'wait'}]);
  assert.deepEqual([done, reports], [[], [{key: 'a', code: 'gmail-old', seconds: 80 * 3600, n: 75}]]);
  assert.deepEqual(await settleOldUnknowns({...deps, list: () => [{id: 'b', url: 'u', background: held(2)}], stages: async () => { throw new Error('must not be read'); }}), []);
  assert.equal(reports.length, 1);
});

test('settling that fails is a problem the second time in a row, not the first; the jobs not being readable counts too', async () => {
  const reports = [], failed = new Map(); let broken = true, unreadable = false;
  const deps = {mailOkAt: () => NOW - HOUR, gmailOn: () => true, awakeFor: () => DAY_MS, now: NOW, failed, list: () => [{id: 'a', url: 'u', background: held(50)}], stages: async () => { if (unreadable) throw new Error('store'); return new Map(); },
    sent: async () => {}, notSent: async () => { if (broken) throw new Error('store busy'); }, report: fields => reports.push(fields.code), log() {}};
  await settleOldUnknowns(deps); assert.deepEqual(reports, []);
  broken = false; await settleOldUnknowns(deps); broken = true; await settleOldUnknowns(deps); assert.deepEqual(reports, [], 'it worked in between');
  unreadable = true; await settleOldUnknowns(deps); assert.deepEqual(reports, ['not-settled']);
});

test('settling as not sent does what the person\'s own "It was not sent" does, in its order, and never fills or sends; nothing is reported; the reasons are ones the reporter lets out', async () => {
  const calls = [], item = {id: 's1', url: 'https://jobs.example/apply', background: held(30)};
  let ended = null;
  const pass = startUnknownSettle({
    pipeline: {jobs: async () => ({jobs: [{url: item.url, stage: 'Applying'}]}), unapply: async (_, url) => { calls.push(['unapply', url]); return {ok: true}; }, setStatus: async () => { calls.push(['setStatus']); return {ok: true}; }, onRunEnd: run => { ended = run; }},
    storage: {settings: () => ({lastMailOkAt: new Date(Date.now() - HOUR).toISOString()})}, terminals: {list: () => [{...item, background: {...item.background, submittedAt: Date.now() - 30 * HOUR}}], setOutcome: (id, outcome) => calls.push(['outcome', outcome]), remove: id => calls.push(['remove', id])},
    background: () => ({notSent: async url => { calls.push(['notSent', url]); return true; }}), leaveOut: (_, url) => calls.push(['leaveOut', url]), report: fields => calls.push(['report', Object.keys(fields).join()]), log() {}, after() {},
  });
  await pass();
  assert.deepEqual(calls, [['unapply', item.url], ['outcome', 'not submitted'], ['notSent', item.url], ['leaveOut', item.url], ['remove', 's1']]);
  assert.equal(typeof ended, 'function', 'it looks again after every run that ended');
  assert.deepEqual(CHECKS['sent-unknown-long'], ['gmail-off', 'gmail-old', 'gmail-never', 'earlier-end', 'not-settled']);
  const said = {signal: 'state', check: 'sent-unknown-long', code: 'gmail-old', seconds: 90_000, n: 75};
  assert.deepEqual(cleanProblem(said), said);
});

test('through the real reporter each stuck job is told once, however many passes run; a wait is logged once', async () => {
  let kept = '';
  const told = [], logged = [], waited = new Set();
  const reporter = createProblemReporter({storage: {readText: () => kept, writeText: (_, text) => { kept = text; }}, record: (kind, fields) => told.push(fields), flush() {}, enabled: () => true, now: () => NOW});
  const deps = {list: () => ['a', 'b', 'c', 'd'].map(id => ({id, url: id, background: held(50)})), stages: async () => new Map(), mailOkAt: () => 0, gmailOn: () => false, awakeFor: () => DAY_MS, now: NOW, waited, sent: async () => {}, notSent: async () => {},
    report: fields => reporter({...fields, signal: 'state', check: 'sent-unknown-long'}), log: text => logged.push(text)};
  for (let pass = 0; pass < 3; pass += 1) await settleOldUnknowns(deps);
  assert.equal(told.length, 4, 'four jobs, four reports, none again');
  assert.ok(told.every(fields => !('key' in fields)), 'the session id never leaves');
  assert.equal(logged.length, 4);
});
