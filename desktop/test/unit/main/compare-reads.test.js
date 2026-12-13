// What a saved answer or detail changes for the checks already stored (lib/triage-match.js compareReads): the real store, the real answers page and the real kept verdicts; only the AI is played.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';
import {BACKGROUND_SECTION} from '../../../lib/background-apply-store.js';
import {pack, unpack} from '../../../lib/apply-readiness.js';
import {localEnv} from '../../../lib/server-env.js';
import {createStorage} from '../../../lib/storage.js';
import * as engine from '../../../lib/store/engine.js';
import * as questions from '../../../lib/questions.js';
import {compareReads, matchReads, missingOf} from '../../../lib/triage-match.js';
import {answerContext} from '../../../../app-core/src/extension.js';
import {queueMissing} from '../../../lib/queue-job-missing.js';
import * as verdicts from '../../../lib/question-verdicts.js';
import {keyOf} from '../../../renderer/question-filter.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-compare-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const PHONES = ['Phone', 'Mobile number', 'Téléphone', 'Telefonnummer'], KEYS = async (_, labels) => Object.fromEntries(labels.map(label => [label, PHONES.includes(label) ? 'phone' : '']));
// The AI of the test: Phone is named only when it is one of the facts it is given, as the real prompt asks.
function ai() {
  const calls = [];
  return {calls, client: {messages: {create: async request => {
    const text = request.messages[0].content, inside = name => JSON.parse(text.split(`<${name}>\n`)[1].split(`\n</${name}>`)[0]), labels = inside('questions'), facts = inside('facts');
    calls.push(labels);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: label.startsWith('Why') ? 'one_job' : 'reusable', covered_by: '', value: '', topic: label.toLowerCase(),
      fact: PHONES.includes(label) && facts.includes('Phone') ? 'Phone' : '', asks: '', country: '', sensitive: false, person_only: false}))})}], usage: {}};
  }}}};
}
const CITY = {label: 'City', value: 'Geneva'}, PHONE = {label: 'Phone', value: '+41 79 000 00 00'};

test('a saved phone number over 50 stored jobs asks the AI only about the phone questions, in one call', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, answered: [], contactKeys: KEYS};
  const reads = Array.from({length: 50}, (_, at) => ({url: `https://jobs.example/${at}`, questions: [PHONES[at % 4], `Can you work nights at site ${at}?`, ...Array.from({length: 5}, (__, n) => `Why question ${at}-${n}?`)]}));
  const before = await matchReads(s, reads, {...parts, facts: [CITY]});
  const OPEN = at => ({kind: 'answer', label: `Can you work nights at site ${at}?`, asked: `Can you work nights at site ${at}?`});
  assert.deepEqual(before[reads[0].url].missing, [{kind: 'detail', label: 'Phone', asked: 'Phone'}, OPEN(0)]);
  calls.length = 0;
  const after = await compareReads(s, reads, {...parts, facts: [CITY, PHONE]});
  assert.deepEqual(calls.map(labels => [...labels].sort()), [[...PHONES].sort()]);
  for (const [at, {url}] of reads.entries()) assert.deepEqual(after[url], {missing: [OPEN(at)], unjudged: 0, unnamed: 0}, 'the phone is settled, the other open question stays as it was');
  calls.length = 0;
  await compareReads(s, reads, {...parts, facts: [CITY, PHONE]});
  assert.equal(calls.length, 0, 'the next save asks nothing again');
});

test('an answer typed in the queue covers the same question of every stored job, with no AI call for it', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, facts: [CITY], contactKeys: KEYS}, ASKED = 'Do you have a driving licence?';
  const reads = ['a', 'b', 'c'].map(name => ({url: `https://jobs.example/${name}`, questions: name === 'c' ? [ASKED, 'Can you work nights?'] : [ASKED]}));
  const first = await matchReads(s, reads, parts);
  await queueMissing(s, {url: reads[0].url, company: 'Acme'}, {check: async () => ({questions: reads[0].questions, match: first[reads[0].url]}), questions, verdicts});
  const [open] = await questions.list(s);
  assert.equal((await questions.answerAll(s, [open.key], 'Yes, category B')).ok, true);
  calls.length = 0;
  const after = await compareReads(s, reads, parts);
  assert.deepEqual(calls, [['Can you work nights?']], 'only the question still open: the new answer may cover it');
  assert.deepEqual(reads.map(({url}) => after[url].missing.map(item => item.label)), [[], [], ['Can you work nights?']]);
});

// The same question in other words (lib/question-verdicts.js ensure asks the open ones again when the saved answers changed): the comparison has to hand it those questions.
test('a new saved answer sends the open questions to the AI once more, with their details unchanged, and only once', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, facts: [CITY], contactKeys: KEYS};
  const reads = [{url: 'a', questions: ['When can you start?', 'Why us?']}, {url: 'b', questions: ['Can you work nights?']}];
  await matchReads(s, reads, {...parts, answered: []});
  calls.length = 0;
  const answered = [{question: 'Notice period', answer: 'Two months'}];
  await compareReads(s, reads, {...parts, answered});
  assert.deepEqual(calls.map(labels => [...labels].sort()), [['Can you work nights?', 'When can you start?']]);
  await compareReads(s, reads, {...parts, answered});
  assert.equal(calls.length, 1, 'the next comparison asks nothing again');
});

// Why (13 Dec 2026): what `remember` writes is a line, which every reader of the saved answers took for guidance: the AI was never told of it, and never asked again.
test('an answer the app saved settles the same question in other words on 50 stored jobs, in at most two AI calls', async () => {
  const s = fresh(), calls = [], START = 'When can you start?', SAVED = 'What is your notice period?';
  const client = {messages: {create: async request => {
    const text = request.messages[0].content, inside = name => JSON.parse(text.split(`<${name}>\n`)[1].split(`\n</${name}>`)[0]), labels = inside('questions'), saved = inside('saved_answers').map(each => each.question);
    calls.push(labels);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: 'reusable', covered_by: label === START && saved.includes(SAVED) ? SAVED : '', value: 'Two months', topic: label.toLowerCase(),
      fact: '', asks: '', country: '', sensitive: false, person_only: false}))})}], usage: {}};
  }}};
  const parts = {ai: {client}, facts: [CITY], contactKeys: KEYS}, reads = Array.from({length: 50}, (_, at) => ({url: `https://jobs.example/${at}`, questions: [START, `Can you work nights at site ${at}?`]}));
  assert.equal((await matchReads(s, reads, parts))[reads[0].url].missing.length, 2);
  calls.length = 0;
  await questions.remember(s, SAVED, 'Two months');
  const after = await compareReads(s, reads, parts);
  assert.ok(calls.length >= 1 && calls.length <= 2, `${calls.length} calls`);
  for (const [at, {url}] of reads.entries()) assert.deepEqual(after[url].missing.map(item => item.label), [`Can you work nights at site ${at}?`]);
});

// Coordinator, 13 Dec 2026: the saved words settle a reusable question only; an answer given to another employer never settles this one's.
test('the same words on the answers page settle a reusable question only: one employer\'s, unjudged, private, person-only and still open ones stay as they were', async () => {
  const s = fresh(), parts = {ai: {}, facts: [CITY], contactKeys: KEYS}, one = async (question, verdict, saved = true) => {
    s.saveSettings({questionVerdicts: verdict ? {[keyOf(question)]: {covered_by: '', question, v: 8, sig: 'City', sensitive: false, person_only: false, ...verdict}} : {}});
    const held = saved && await questions.answeredKeys(s);
    if (held) assert.ok(held.has(keyOf(question)), `${question}: the line is there`);
    const reads = [{url: 'u', questions: [question]}];
    const compared = (await compareReads(s, reads, parts)).u;
    assert.deepEqual((await matchReads(s, reads, parts)).u, compared, 'a fresh check says the same');
    return compared;
  };
  const LICENCE = 'Do you have a driving licence?', WHY = 'Why do you want to work here?', HEALTH = 'Do you have a disability?', TRUE = 'I confirm I wrote this myself', NEW = 'Do you own a car?', OPEN = 'Can you work nights?';
  for (const question of [LICENCE, WHY, HEALTH, TRUE, NEW]) await questions.remember(s, question, 'Yes');
  const blocks = label => ({missing: [{kind: 'answer', label, asked: label}], unjudged: 0, unnamed: 0});
  assert.deepEqual(await one(LICENCE, {reuse: 'reusable'}), {missing: [], unjudged: 0, unnamed: 0});
  assert.deepEqual(await one(HEALTH, {reuse: 'reusable', sensitive: true}), blocks(HEALTH));
  assert.deepEqual(await one(TRUE, {reuse: 'reusable', person_only: true}), blocks(TRUE));
  assert.deepEqual(await one(WHY, {reuse: 'one_job', person_only: true}), blocks(WHY));
  assert.deepEqual(await one(NEW, null), {missing: [], unjudged: 1, unnamed: 0}, 'never judged: still not compared');
  await queueMissing(s, {url: 'u', company: 'Acme'}, {check: async () => ({questions: [OPEN], match: blocks(OPEN)}), questions, verdicts: {...verdicts, cached: () => ({[keyOf(OPEN)]: {reuse: 'reusable', covered_by: '', question: OPEN}})}});
  assert.deepEqual(await one(OPEN, {reuse: 'reusable'}, false), blocks(OPEN));
});

test('a motivation is one employer\'s: a saved answer in the same words changes nothing about it', async () => {
  const WHY = 'Why do you want to work here?', verdict = {[keyOf(WHY)]: {reuse: 'one_job', covered_by: ''}};
  assert.deepEqual(missingOf([WHY], verdict, [], undefined, new Set([keyOf(WHY)])), missingOf([WHY], verdict, [], undefined, new Set()));
});

test('what counts as saved is what the fill reads: the same line, word for word, is in the text its AI answers from', async () => {
  const s = fresh(), ASKED = 'Do you have a driving licence?';
  await questions.remember(s, ASKED, 'Yes, category B');
  const held = await questions.answeredKeys(s), {standard} = await answerContext(localEnv(s), 'https://jobs.example/a');
  assert.ok(held.has(keyOf(ASKED)));
  assert.ok(standard.includes(`${ASKED}: Yes, category B`), standard);
  for (const key of held) assert.ok(standard.split('\n').some(line => keyOf(line).includes(key)), key);
});

// The app's own handlers over `storage`, with a browser that only reads what `background` says. -> the handlers by name.
function handlersOf(storage, {toWindow = () => {}, background = {}} = {}) {
  const handles = new Map();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '', background: {handle: () => ({}), cannotRead: () => '', canRead: () => true, ...background}, applyRunner: {},
    ipcMain: {handle: (name, fn) => handles.set(name, fn)}, log() {}, here: path.resolve(import.meta.dirname, '../../..'), toWindow, track() {}, prepareKitFor: async () => ({ok: true}), startClaude: () => ({}), getRecipeReporter: () => null, cloud: {}, storage});
  return handles;
}

test('in the app, a 404 closes a saved job, and leaves one whose filled form waits in the hidden browser', async () => {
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

// The whole way, nothing between played: the app's handlers, the store on disk, and a saved answer. The wait after a save is the only clock, moved by hand.
test('an answer saved in the app moves a stored check nobody has open, and the window hears it', async t => {
  const s = fresh(), JOB = 'https://jobs.example/open', ASKED = 'Do you have a driving licence?', read = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: 'a simple form', questions: [ASKED]};
  s.saveSettings({questionVerdicts: {[keyOf(ASKED)]: {reuse: 'reusable', covered_by: '', question: ASKED, v: 8, sig: '', sensitive: false, person_only: false}}});
  const app = await engine.call(s, 'applications', 'create', {job: {url: JOB, title: 'SRE', company: 'Acme'}, stage: 'Saved'});
  await engine.call(s, 'applications', 'update', {app_id: app.id, fields: {apply_readiness: pack({...read, match: {missing: [{kind: 'answer', label: ASKED, asked: ASKED}], unjudged: 0, unnamed: 0}}, {posted: ''})}});
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const heard = new Promise(resolve => handlersOf(s, {toWindow: (name, value) => { if (name === 'readinessStored') resolve(value); }}));
  await questions.remember(s, ASKED, 'Yes, category B');
  t.mock.timers.tick(1200);
  assert.deepEqual(await heard, {url: JOB, read: {...read, match: {missing: [], unjudged: 0, unnamed: 0}}});
  assert.deepEqual(unpack((await engine.call(s, 'applications', 'get', {url: JOB})).apply_readiness).read.match.missing, []);
});
