// Guard: safety — an only-checked job starts through the Jobs row's own Apply and nothing else; readiness and recovery presses cannot create applications or external tabs.
// Why-changed: the row of a job that asks for a check opened its details — owner, 21 Dec 2026, on the picture: "Yes, as shown (Recommended)": it says Apply, and Apply starts it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const source = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
function load(file, names, deps) {
  const body = source(file).replace(/^import .*;.*$/gm, '').replace(/^export \{.*$/gm, '').replace(/export /g, '');
  return Function(...Object.keys(deps), `${body}\nreturn {${names}};`)(...Object.values(deps));
}
test('an only-checked job\'s button is the Jobs row\'s own Apply; the row itself only opens its details', () => {
  const opened = [], applied = [], starts = [];
  const mod = load('pages/ready-tab.js', 'needRowOf, setDeps: given => {deps = given}', {jobStep: () => ['Apply', {check: true}], askedHere: () => null, t: key => key});
  mod.setDeps({sessions: () => [], logo: () => null, open: {dismissing: () => false, details: job => opened.push(job.url), apply: given => applied.push(given.url), form: () => starts.push('fill')}});
  const job = {url: 'https://jobs.example.test/1', title: 'Engineer'};
  const row = mod.needRowOf({job, read: {captcha: true}});
  row.open();
  assert.deepEqual([opened, applied], [[job.url], []], 'opening the row starts nothing');
  row.press();
  assert.deepEqual([opened, applied, starts, row.tell], [[job.url], [job.url], [], 'pagesApplying.readinessOnly'], 'the same state reads the same wording as the other only-checked rows (A133)');
});
test('unavailable consent remains pending; mixed queues open their local questions without a browser fallback', async () => {
  const unsafe = [], opened = [], toasts = [];
  const job = {url: 'https://jobs.example.test/2', company: 'Fictional'};
  const make = (keys, queued = {ok: true, unavailable: ['Privacy consent']}) => load('pages/jobs-readiness-queue.js', 'openReadinessQueue', {
    window: {pilot: {queueJobMissing: async () => queued, applyReadinessStored: async () => ({match: {missing: [{label: 'Privacy consent'}]}})}},
    questionsNow: () => ({read: false}), queueScope: () => ({drawer: 'learned', keys}), loadQuestions: async () => {},
    queueRoute: ({keys}) => keys.length ? 'queue-and-name' : 'elsewhere', setRead() {}, nextPart: new Map(), openJobPanel() {},
    openQuestionReview: async args => opened.push(args), rescopeQuestions: () => 'kept', openDetailsTab() {},
    toastMessage: (...args) => toasts.push(args), t: key => key, jobPlace: () => ({}), plainError: x => x,
    askAnswerHere: () => assert.fail('consent must not become a reusable answer'), shared: {},
  });
  await make([]).openReadinessQueue(job, {queue: 'learned', labels: ['Privacy consent']}, {fallback: () => unsafe.push('fill'), stay: true});
  await make(['local']).openReadinessQueue(job, {queue: 'learned', labels: ['Privacy consent', 'Notice period']}, {fallback: () => unsafe.push('fill'), stay: true});
  assert.deepEqual(unsafe, []);
  await make(['local'], {ok: false, reason: 'Store unavailable'}).openReadinessQueue(job, {queue: 'learned', labels: ['Notice period']}, {stay: true});
  assert.deepEqual(opened.map(each => each.jobKeys), [['local'], ['local']]);
  assert.ok(toasts.length >= 2);
});

test('a late reread from the same job cannot replace a newer readiness view', async () => {
  let release, reading;
  const gate = new Promise(resolve => { release = resolve; });
  const began = new Promise(resolve => { reading = resolve; });
  let calls = 0;
  const reads = [], shown = [];
  const mod = load('pages/jobs-readiness-queue.js', 'openReadinessQueue', {
    window: {pilot: {queueJobMissing: async () => ({ok: true, unavailable: ['Privacy consent']}), applyReadinessStored: async () => { if (++calls === 1) { reading(); await gate; return {version: 'old'}; } return {version: 'new'}; }}},
    questionsNow: () => ({read: false}), queueScope: () => ({keys: []}), loadQuestions: async () => {}, queueRoute: () => 'elsewhere',
    setRead: (url, read) => reads.push(read.version), nextPart: new Map(), openJobPanel: () => shown.push('panel'),
    toastMessage() {}, t: x => x, plainError: x => x, askAnswerHere: () => assert.fail('stale answer prompt'),
  });
  const job = {url: 'https://jobs.example.test/2'};
  const plan = {queue: 'learned', labels: ['Privacy consent']};
  const old = mod.openReadinessQueue(job, plan, {stay: true});
  await began;
  await mod.openReadinessQueue(job, plan, {stay: true});
  release(); await old;
  assert.deepEqual(reads, ['new']);
  assert.deepEqual(shown, []);
});
test('a held-page answer from before relaunch cannot close the newer page with the same id', async () => {
  let release;
  const old = new Promise(resolve => { release = resolve; });
  let reads = 0, changed = 0;
  const item = {id: 'original', background: {state: 'needs_user_handoff'}};
  const mod = load('pages/held-pages.js', 'askHeldPages, pageClosed', {formGone: () => false,
    window: {pilot: {livePage: () => ++reads === 1 ? old : Promise.resolve({open: true})}}});
  const first = mod.askHeldPages([item], () => changed++, () => 20000);
  await mod.askHeldPages([], () => changed++, () => 21000);
  await mod.askHeldPages([item], () => changed++, () => 22000);
  release({open: false}); await first;
  assert.equal(mod.pageClosed(item), false);
  assert.equal(changed, 0);
});
