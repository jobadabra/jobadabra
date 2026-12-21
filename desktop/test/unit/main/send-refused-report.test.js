// A Send the page did not take is reported once with what the page said (lib/state-checks.js sendRefused, through lib/background-apply-controller.js), and a Send that went on, or one never read, is not (A65; A128, 22 Dec 2026: the evidence of what a press did).
// Guard: privacy — only the check, its code and the attempt leave; a session id stays in this computer's file (lib/problem-report.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {startProblemReports} from '../../../lib/problem-report.js';

const URL_ = 'https://jobs.example.test/1', NOW = Date.parse('2026-12-22T09:00:00Z');
const READY = {answer: 'ready', step: 'final', submitControl: 'Send my application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'page-1'};
const CONFIG = {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: '2026-12-01T00:00:00Z', answers: 'facts', auto: {waitMin: 0}};
async function rig() {
  const sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), sent = [], files = new Map();
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return {id: 'app', url: URL_, stage: 'Kit ready'};
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    return [];
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, stopped: () => false});
  const terminals = {list: () => [...records.values()], record: id => records.get(id) || null, byUrl: url => [...records.values()].find(item => item.url === url) || null, remove: id => records.delete(id), report: () => {},
    startForm: item => { records.set(item.id, {...item, startedAt: new Date(NOW).toISOString()}); return records.get(item.id); }};
  const controller = createBackgroundApplyController({}, {store, terminals, now: () => NOW, started: NOW - 1000, uuid: () => 'session1-0000', stop: () => false,
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: async () => true, pageSocket: async () => null, closeSession: async () => true, reveal: async () => true}, waiting: {add: () => {}},
    config: () => CONFIG, token: () => 't', notify: () => {}, log: () => {}});
  startProblemReports({storage: {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text)}, record: (kind, fields) => sent.push([kind, fields]), flush: async () => {}, enabled: () => true, now: () => NOW});
  assert.equal((await controller.enqueue([{url: URL_, title: 'Nurse', company: 'Demo Klinik'}], 'auto')).ok, true);
  await controller.handle({action: 'poll', owner: 'o1'});
  const id = [...records.keys()][0];
  await store.ready(URL_, id, 'o1', READY);
  assert.equal((await store.reserve(URL_, id, 'o1', READY, CONFIG)).submit, true, 'the press is made');
  return {sent, id, unknown: (afterPress, readAt) => controller.handle({action: 'manual', owner: 'o1', session: id, reason: 'submission_outcome_unknown', afterPress, readAt})};   // words-ok: our own hand-off reason id
}

test('a form the page kept open after Send is reported once as a refused Send, and the same read again is not told twice', async t => {
  t.after(() => startProblemReports(null));
  const r = await rig();
  await r.unknown('form', NOW + 4000);
  await r.unknown('form', NOW + 9000);
  assert.deepEqual(r.sent, [['problem', {signal: 'state', check: 'send-refused', code: 'form-open'}]]);
});

test('a Send that went on, or whose page was not read within a minute of it, is not reported', async t => {
  t.after(() => startProblemReports(null));
  const moved = await rig();
  await moved.unknown('moved', NOW + 4000);
  assert.deepEqual(moved.sent, []);
  const late = await rig();
  await late.unknown('refused', NOW + 61_000);
  assert.deepEqual(late.sent, []);
});
