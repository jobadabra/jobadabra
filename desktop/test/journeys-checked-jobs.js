// Journeys of a checked job (13 Dec 2026, seen in the staging app and on 10 real jobs): what one saved answer, or a posting that is gone, does to the jobs already checked. The app's own handlers and the real store on disk; no browser, no AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerApplyHandlers} from '../lib/apply-handlers.js';
import {BACKGROUND_SECTION, createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {pack, unpack} from '../lib/apply-readiness.js';
import {mayTake, skipCancelled} from '../lib/scheduled-apply.js';
import {createStorage} from '../lib/storage.js';
import * as engine from '../lib/store/engine.js';
import {openStore} from '../lib/store/index.js';
import * as questions from '../lib/questions.js';
import * as verdicts from '../lib/question-verdicts.js';
import {queueMissing} from '../lib/queue-job-missing.js';
import {localEnv} from '../lib/server-env.js';
import {setWindowSignal} from '../lib/server-hooks.js';
import {jobWrites} from '../renderer/job-writes.js';
import {keyOf} from '../renderer/question-filter.js';
import {readyGroups} from '../renderer/ready-groups.js';
import {consentMatch} from '../renderer/apply-triage-mode.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-checked-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };

// The app's own handlers over `storage`, with a browser that only reads what `background` says. -> the handlers by name.
function handlersOf(storage, {toWindow = () => {}, background = {}} = {}) {
  const handles = new Map();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '', background: {handle: () => ({}), cannotRead: () => '', canRead: () => true, ...background}, applyRunner: {},
    ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log() {}, here: path.resolve(import.meta.dirname, '..'), toWindow, track() {}, prepareKitFor: async () => ({ok: true}), startClaude: () => ({}), getRecipeReporter: () => null, cloud: {}, storage});
  return handles;
}

test('scenario: a 404 closes a saved job, and leaves one whose filled form waits in the hidden browser', async () => {
  for (const [name, held, stage] of [['plain', '', 'Closed'], ['filled', '{"version":1,"state":"ready_for_review"}', 'Kit ready']]) {
    const s = fresh(), url = `https://jobs.example/${name}`, app = await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Kit ready'});
    if (held) await engine.call(s, 'applications', 'set_section', {app_id: app.id, name: BACKGROUND_SECTION, markdown: held});
    const handles = handlersOf(s, {background: {triageRead: async () => ({unreadable: true, why: 'posting_gone', answered: 404})}});
    await handles.get('applyReadiness')({}, {url, code: 'ab12', title: 'SRE', kit: true});
    const after = await engine.call(s, 'applications', 'get', {url});
    assert.equal(after.stage, stage, name);
    assert.equal(unpack(after.apply_readiness).read.why, 'posting_gone', name);
  }
});

// The wait after a save is the only clock, moved by hand.
test('scenario: "Answer it" on one checked job, answered in the queue: the other job that asked the same is ready too, and the window hears both', async t => {
  const s = fresh(), ASKED = 'Do you have a driving licence?', urls = ['https://jobs.example/open', 'https://jobs.example/other'], match = {missing: [{kind: 'answer', label: ASKED, asked: ASKED}], unjudged: 0, unnamed: 0};
  const read = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: 'a simple form', questions: [ASKED]};
  s.saveSettings({questionVerdicts: {[keyOf(ASKED)]: {reuse: 'reusable', covered_by: '', question: ASKED, v: 9, sig: '', sensitive: false, person_only: false}}});
  for (const url of urls) {
    const app = await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Saved'});
    await engine.call(s, 'applications', 'update', {app_id: app.id, fields: {apply_readiness: pack({...read, match}, {posted: ''})}});
  }
  await queueMissing(s, {url: urls[0], company: 'Acme'}, {check: async () => ({questions: [ASKED], match}), questions, verdicts});
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const heard = new Map(), both = new Promise(resolve => handlersOf(s, {toWindow: (name, value) => { if (name === 'readinessStored') { heard.set(value.url, value.read.match.missing); if (heard.size === 2) resolve(); } }}));
  const [open] = await questions.list(s);
  assert.equal((await questions.answerAll(s, [open.key], 'Yes, category B')).ok, true);
  t.mock.timers.tick(1200);
  await both;
  for (const url of urls) {
    assert.deepEqual(heard.get(url), []);
    assert.deepEqual(unpack((await engine.call(s, 'applications', 'get', {url})).apply_readiness).read.match.missing, [], url);
  }
});

test('scenario: a required menu about this one employer keeps a form from "Can be applied automatically"; the same words in a text box do not', async () => {
  const s = fresh(), ASKED = 'Have you worked for us before?', url = 'https://jobs.example/menu';
  const app = await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Kit ready'});
  s.saveSettings({questionVerdicts: {[keyOf(ASKED)]: {reuse: 'one_job', covered_by: '', question: ASKED, v: 9, sig: '', sensitive: false, person_only: false}}});
  const match = handlersOf(s).get('applyReadinessMatch');
  assert.deepEqual((await match({}, [{url, questions: [ASKED], picks: [0]}]))[url].missing.map(item => item.label), [ASKED]);
  assert.deepEqual((await match({}, [{url, questions: [ASKED]}]))[url].missing, []);
  assert.ok(app.id);
});

test('scenario: an ordinary consent on a supported control reaches the match with its control and is covered by the current settings (#5072)', async () => {
  const s = fresh(), ASKED = 'You may contact me about this application', url = 'https://jobs.example/consent';
  await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Kit ready'});
  s.saveSettings({questionVerdicts: {[keyOf(ASKED)]: {reuse: 'consent', covered_by: '', question: ASKED, v: 8, sig: '', sensitive: false, person_only: false, ordinaryConsent: true}}});
  const found = (await handlersOf(s).get('applyReadinessMatch')({}, [{url, questions: [ASKED], consentControls: [0]}]))[url];
  assert.deepEqual(found.consents, [{label: ASKED, ordinary: true, control: 'tick'}]);
  assert.deepEqual([consentMatch(found, {}).missing.length, consentMatch(found, {acceptConsents: false}).missing.length], [0, 1]);
});

test('scenario: a job handed over at a bot check and cancelled after a restart is applied to again, and no schedule starts it by itself', async () => {
  const s = fresh(), url = 'https://jobs.example/again', config = {mode: 'fill', chosenAt: '2026-12-14T08:00:00Z'};
  await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Kit ready'});
  const store = createBackgroundApplyStore(s);
  await store.queue(url, 'first', 'fill', config);
  await store.claim(url, 'first', 'browser-1');
  await store.handoff(url, 'first', 'browser-1', 'captcha_runtime');
  assert.equal((await store.queue(url, 'second', 'fill', config)).session, 'first', 'positive control: while it waits for the person it stays theirs');
  await store.handoff(url, 'first', 'browser-2', 'cancelled');
  skipCancelled(s, url);
  assert.equal((await store.queue(url, 'second', 'fill', config)).session, 'second');
  const job = {url, code: 'J1', status: 'saved', stage: 'Kit ready', kit: true, fit: 90};
  assert.deepEqual([mayTake([job]).length, mayTake([job], {taken: s.settings().scheduledApply.taken}).length], [1, 0]);
});

// Why (14 Dec 2026, live test): three applications our servers had sent stood in Ready to send with an Apply button, because nothing told the window's list; a person could apply twice.
test('scenario: a job the app applied to by itself leaves the window\'s "Can be applied automatically" without a restart', async t => {
  const s = fresh(), url = 'https://jobs.example/sent', read = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: [], match: {missing: [], unjudged: 0}};
  const app = await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme'}, stage: 'Kit ready'});
  const rows = async () => { const {stage} = await engine.call(s, 'applications', 'get', {url}); return {jobs: [{url, title: 'SRE', company: 'Acme', fit: 90, stage, status: stage === 'Applied' ? 'applied' : 'saved'}]}; };
  let shown = (await rows()).jobs;
  const offered = () => readyGroups(shown, [], () => read).auto.length, writes = jobWrites({read: rows, paint: fresh => { shown = fresh.jobs; }});
  setWindowSignal((channel, steps) => { if (channel === 'moved' && steps.includes('applied')) writes.changed(); });   // as renderer/pages/jobs.js hearMoves
  t.after(() => setWindowSignal(() => {}));
  assert.equal(offered(), 1);
  const env = localEnv(s, () => {}, {find: async () => shown[0], setStatus: async () => { await engine.call(s, 'applications', 'update', {app_id: app.id, fields: {stage: 'Applied'}}); return {ok: true}; }, runs: {receiptRun: async () => ({ok: true})}});
  assert.equal((await env.markApplied(url, 'our servers')).ok, true);
  await writes.settled();
  assert.equal(offered(), 0);
});

// Why (A76, 21 Dec 2026, seen live): a salary saved for the job's country, and the languages spoken, said "needs your answer" on jobs the fill then answered: the check read only the names of Your details.
test('scenario: a question the Profile answers for this job\'s country does not hold it back; the same question on a job in another country still asks, and a second look asks no AI', async t => {
  const s = fresh(), PAY = 'Salary Expectations', LANGUAGES = 'Which languages do you speak?', PAY_LINE = 'Salary expectation, UK (GBP): 70000 GBP/year', saved = globalThis.fetch, asked = [];
  await openStore(s).page('profile').write(`## Details\n- ${PAY_LINE}\n- English: C1\n`);
  s.saveSettings({aiEngine: 'gemini'});
  s.setSecret('GEMINI_API_KEY', 'test-key');
  const jobs = [['https://jobs.example/london', 'London, UK'], ['https://jobs.example/tokyo', 'Tokyo, Japan']];
  for (const [url, location] of jobs) await engine.call(s, 'applications', 'create', {job: {url, title: 'SRE', company: 'Acme', location}, stage: 'Kit ready'});
  const LINES = {[LANGUAGES]: () => 'English: C1', [PAY]: job => (/UK/.test(job.place) ? PAY_LINE : '')};
  const firstJudgment = question => ({label: question, verdict: 'reusable', covered_by: '', value: '', topic: question, fact: '', asks: '', country: '', sensitive: false, person_only: false, market_pay: false});
  const lookUp = system => ({id, question, job}) => { const line = LINES[question](job); return {id, kind: 'plain', lines: [line], says: line && system.includes(line) ? 'answered' : 'open'}; };
  globalThis.fetch = async (_url, {body}) => {   // the AI alone, told apart by the answer's shape: it reads the job's place and the saved lines from what it was sent, as the real one does
    const sent = JSON.parse(body), schema = JSON.stringify(sent.generationConfig.responseFormat?.text.schema || {}), questions = sent.contents[0].parts[0].text.match(/<questions>\n(.*)\n<\/questions>/s);
    const items = questions ? JSON.parse(questions[1]) : [], isLookUp = schema.includes('"says"');
    if (isLookUp) asked.push(...items);
    const answer = isLookUp ? {verdicts: items.map(lookUp(sent.systemInstruction.parts[0].text))} : schema.includes('"covered_by"') ? {verdicts: items.map(firstJudgment)} : {};
    return new Response(JSON.stringify({candidates: [{finishReason: 'STOP', content: {parts: [{text: JSON.stringify(answer)}]}}]}));
  };
  t.after(() => { globalThis.fetch = saved; });
  const match = handlersOf(s).get('applyReadinessMatch'), reads = jobs.map(([url]) => ({url, questions: [PAY, LANGUAGES]}));
  for (const look of ['first', 'second']) {
    const found = await match({}, reads);
    assert.deepEqual(jobs.map(([url]) => [found[url].unjudged, found[url].missing.map(item => item.label)]), [[0, []], [0, [PAY]]], look);
    assert.equal(asked.length, 4, look);
  }
});
