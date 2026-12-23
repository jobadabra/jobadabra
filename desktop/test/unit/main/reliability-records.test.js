// The record per job behind the reliability numbers (lib/reliability-records.js).
// Guard: privacy — no address, employer or session id is written, only our own salted hashes and fixed words.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCheckFlow} from '../../../lib/check-resume.js';
import {createExtensionNews} from '../../../lib/background-news.js';
import {createReliabilityRecords, KEEP_DAYS, reliability, startReliabilityRecords} from '../../../lib/reliability-records.js';

const URL_A = 'https://boards.greenhouse.io/samclinic/jobs/77?gh_jid=77';
function begin({now = () => 1_000_000, version = '1.0.0', files = new Map()} = {}) {
  const storage = {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text)};
  return {records: createReliabilityRecords({storage, version, now}), files};
}
const run = (records, session, more = {}) => records.outcome({session, url: URL_A, mode: 'background', ended: 'started', ...more});

test('two fills of one job are one record, and nothing of the job is written', () => {
  const {records, files} = begin();
  run(records, 's1', {ended: 'failed', reason: 'no-form'});
  run(records, 's2', {url: `${URL_A}#apply`, ended: 'sent'});
  const [job, ...more] = records.list();
  assert.equal(more.length, 0);
  assert.deepEqual([job.attempts, job.ended, job.mode, job.version], [2, 'sent', 'background', '1.0.0']);
  const written = files.get('reliability.json');
  for (const private_ of ['samclinic', 'greenhouse', '"s1"', '"s2"']) assert.ok(!written.includes(private_), private_);
});

test('hand-overs the person had to act on are counted; a form ready for their Send is not one', () => {
  const {records} = begin();
  run(records, 's1', {ended: 'handed', reason: 'required-question'});
  run(records, 's1', {ended: 'handed', reason: 'ready-to-send'});
  run(records, 's1', {ended: 'handed', reason: 'consent'});
  assert.equal(records.list()[0].steps, 2);
});

test('what went wrong is a flag on the job, so it counts once however often it happens', () => {
  const {records} = begin();
  run(records, 's1');
  for (const flag of ['refused', 'refused', 'corrected', 'clicksDropped', 'nonsense']) records.mark('s1', flag);
  const {flags} = records.list()[0];
  assert.deepEqual(flags.sort(), ['clicksDropped', 'corrected', 'refused']);
});

test('a flag that comes before the job is known waits for it', () => {
  const {records} = begin();
  records.mark('s1', 'corrected');
  assert.equal(records.list().length, 0);
  run(records, 's1');
  assert.deepEqual(records.list()[0].flags, ['corrected']);
});

test('flags of sessions that never report do not pile up: past 200 the oldest is dropped, a recent one still reaches its job', () => {
  const {records} = begin();
  for (let n = 0; n <= 200; n++) records.mark(`s${n}`, 'refused');
  run(records, 's0', {url: 'https://jobs.example.test/oldest'});
  run(records, 's1', {url: 'https://jobs.example.test/second'});
  run(records, 's200', {url: 'https://jobs.example.test/newest'});
  assert.deepEqual(records.list().map(job => job.flags), [[], ['refused'], ['refused']]);
});

test('the reason it was held, and a field the form did not take, are read from the hand-over itself', () => {
  const {records} = begin();
  run(records, 's1', {ended: 'handed', reason: 'statement-not-saved', form: {reasons: [{label: 'Country', reason: 'not_kept'}]}});
  assert.deepEqual(records.list()[0].flags.sort(), ['held', 'notTaken']);
});

test('a field left for want of an answer, or one still being filled, is not "not taken"', () => {
  const {records} = begin();
  run(records, 's1', {ended: 'handed', reason: 'required-question', form: {reasons: [{reason: 'no_answer'}]}});
  run(records, 's1', {ended: 'started', form: {reasons: [{reason: 'not_kept'}]}});
  assert.deepEqual(records.list()[0].flags, []);
});

test('a check is real, false, cleared by itself, back, or not known', () => {
  const {records} = begin();
  run(records, 's1');
  for (const kind of ['realCheck', 'falseCheck', 'clearedCheck', 'checkBack', 'unknownCheck']) records.mark('s1', kind);
  assert.equal(records.list()[0].flags.length, 5);
});

test('old jobs are dropped, and the record outlives the app', () => {
  const files = new Map();
  let now = 1_000_000;
  run(begin({now: () => now, files}).records, 's1');
  assert.equal(begin({now: () => now, files}).records.list().length, 1);
  now += (KEEP_DAYS + 1) * 86_400_000;
  const {records} = begin({now: () => now, files});
  records.outcome({session: 's9', url: 'https://jobs.lever.co/other/1', mode: 'standard', ended: 'started'});
  assert.equal(records.list().length, 1);
});

test('a storage that fails never reaches applying', () => {
  const records = createReliabilityRecords({storage: {readText: () => '{broken', writeText: () => { throw new Error('disk'); }}});
  records.outcome({session: 's1', url: URL_A, mode: 'standard', ended: 'started'});
  records.mark('s1', 'refused');
});

test('how a check ended: solved is real, gone with no press or click cleared by itself, gone after they acted is not known', () => {
  const marked = [], flow = createCheckFlow({mark: (session, flag) => marked.push(flag), start: () => ({step: () => {}, end: () => {}})});
  flow.passed('s1', true, false);
  flow.passed('s2', false, false);
  flow.passed('s3', false, true);
  flow.still('s4', 1);
  assert.deepEqual(marked, ['realCheck', 'clearedCheck', 'unknownCheck', 'checkBack']);
});

test('a check asked for with nothing to solve on the page is a false one; on a page\'s first look it cannot be told', async () => {
  const files = new Map();
  startReliabilityRecords({storage: {readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text)}});
  const news = createExtensionNews({store: {}, checks: {}, log: () => {}, stopAsked: () => false, cache: () => {}, latest: new Map(), markManualFor: async () => ({ok: true}), now: Date.now, keeper: {}});
  for (const [session, widget, post] of [['s1', false, 'judge'], ['s2', false, 'background'], ['s3', true, 'judge']]) {
    reliability.outcome({session, url: `${URL_A}&n=${session}`, mode: 'background', ended: 'started'});
    await news.other({action: 'manual', reason: 'captcha_runtime', widget, post}, {id: session}, 'owner');
  }
  assert.deepEqual(JSON.parse(files.get('reliability.json')).jobs && Object.values(JSON.parse(files.get('reliability.json')).jobs).map(job => job.flags[0]).sort(), ['falseCheck', 'realCheck', 'unknownCheck']);
  startReliabilityRecords(null);
});
