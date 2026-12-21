// Guard: safety — readiness and recovery presses cannot create applications or external tabs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const source = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');
function load(file, names, deps) {
  const body = source(file).replace(/^import .*;.*$/gm, '').replace(/^export \{.*$/gm, '').replace(/export /g, '');
  return Function(...Object.keys(deps), `${body}\nreturn {${names}};`)(...Object.values(deps));
}
test('readiness-only CAPTCHA opens saved details, with zero fill requests or external opens on repeated presses', () => {
  const opened = [], starts = [];
  const mod = load('pages/ready-tab.js', 'needRowOf, setDeps: given => {deps = given}', {jobStep: () => ['SolveCheck', {}], askedHere: () => null, t: () => 'Readiness only · Application not started'});
  mod.setDeps({sessions: () => [], logo: () => null, open: {dismissing: () => false, details: job => opened.push(job.url), form: () => starts.push('fill')}});
  const job = {url: 'https://jobs.example.test/1', title: 'Engineer'};
  const row = mod.needRowOf({job, read: {captcha: true}});
  row.press(); row.press(); row.open();
  assert.deepEqual(starts, []);
  assert.equal(opened.length, 3);
  assert.match(row.tell, /not started/i);
});
test('recovery and verification steps open only the existing session identity, never a refill or external page', async () => {
  const opened = [], unsafe = [];
  const shared = {};
  const mod = load('pages/step-press.js', 'doStep', {shared, openSession: id => opened.push(id),
    openForm: () => unsafe.push('external'), reopenClosedTab: () => unsafe.push('reopen'), fillAgainSession: () => unsafe.push('fill'), restartSession: () => unsafe.push('restart'), skipSession() {}, renewLinkedin() {}});
  for (const background of [{reason: 'captcha_runtime'}, {reason: 'expired'}, {cloudAt: 1}, undefined]) {
    for (const step of ['SolveCheck', 'Continue', 'FillAgain', 'ReopenForm', 'StartAgain', 'OpenBrowser', 'OpenPage', 'SignIn']) await mod.doStep({id: 'original', background}, [step, {}]);
  }
  assert.deepEqual(unsafe, []);
  assert.ok(opened.every(id => id === 'original'));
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
test('drawer recovery checks the original page at action time and leaves missing or remote pages pending', async () => {
  const shared = {}, revealed = [], notes = [], unsafe = [];
  let page = {open: true};
  const item = {id: 'original', url: 'https://jobs.example.test/1', background: {kept: true}};
  const mod = load('pages/session-actions.js', 'restartSession, fillAgainSession', {shared,
    openSession: async id => { shared.openSessionId = id; }, pressedUnsure: () => false, servedForm: () => false,
    window: {pilot: {livePage: async id => { assert.equal(id, 'original'); return page; }, sessionFillAgain: () => unsafe.push('fill'), sessionRestart: () => unsafe.push('restart')}},
    toastMessage: (...args) => notes.push(args), t: x => x, sessionPlace: () => ({view: 'sessions'}),
    sessionJob: value => value, jobPlace: () => ({view: 'jobs'}),
  });
  shared.revealHeldPreview = id => revealed.push(id);
  await mod.fillAgainSession(item); await mod.restartSession(item);
  for (const answer of [{open: false}, {open: null}]) { page = answer; await mod.fillAgainSession(item); }
  assert.deepEqual(revealed, ['original', 'original']);
  assert.deepEqual(notes.map(([, , target]) => target.view), ['jobs', 'sessions']);
  assert.deepEqual(unsafe, []);
});
