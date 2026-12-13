// What a saved answer or detail changes for the checks already stored (lib/triage-match.js compareReads): the real store, the real answers page and the real kept verdicts; only the AI is played.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';
import {pack, unpack} from '../../../lib/apply-readiness.js';
import {createStorage} from '../../../lib/storage.js';
import * as engine from '../../../lib/store/engine.js';
import * as questions from '../../../lib/questions.js';
import {compareReads, matchReads} from '../../../lib/triage-match.js';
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

test('an answer typed in the queue covers the same question of every stored job, with no AI call', async () => {
  const s = fresh(), {calls, client} = ai(), parts = {ai: {client}, facts: [CITY], contactKeys: KEYS}, ASKED = 'Do you have a driving licence?';
  const reads = ['a', 'b', 'c'].map(name => ({url: `https://jobs.example/${name}`, questions: name === 'c' ? [ASKED, 'Can you work nights?'] : [ASKED]}));
  const first = await matchReads(s, reads, parts);
  await queueMissing(s, {url: reads[0].url, company: 'Acme'}, {check: async () => ({questions: reads[0].questions, match: first[reads[0].url]}), questions, verdicts});
  const [open] = await questions.list(s);
  assert.equal((await questions.answerAll(s, [open.key], 'Yes, category B')).ok, true);
  calls.length = 0;
  const after = await compareReads(s, reads, parts);
  assert.equal(calls.length, 0);
  assert.deepEqual(reads.map(({url}) => after[url].missing.map(item => item.label)), [[], [], ['Can you work nights?']]);
});

test('a question still open on the answers page, or one only the person may answer, is never covered by its line', async () => {
  const s = fresh(), parts = {ai: {}, facts: [CITY], contactKeys: KEYS}, OPEN = 'Do you have a driving licence?', OWN = 'Do you have a disability?';
  s.saveSettings({questionVerdicts: Object.fromEntries([OPEN, OWN].map(question => [keyOf(question), {reuse: 'reusable', covered_by: '', question, v: 8, sig: 'City', sensitive: question === OWN, person_only: false}]))});
  await questions.remember(s, OWN, 'No');
  await queueMissing(s, {url: 'u', company: 'Acme'}, {check: async () => ({questions: [OPEN], match: {missing: [{kind: 'answer', label: OPEN, asked: OPEN}]}}), questions, verdicts});
  const found = await compareReads(s, [{url: 'u', questions: [OPEN, OWN]}], parts);
  assert.deepEqual(found.u.missing.map(item => item.label), [OPEN, OWN]);
});

// The whole way, nothing between played: the app's handlers, the store on disk, and a saved answer. The wait after a save is the only clock, moved by hand.
test('an answer saved in the app moves a stored check nobody has open, and the window hears it', async t => {
  const s = fresh(), JOB = 'https://jobs.example/open', ASKED = 'Do you have a driving licence?', read = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: 'a simple form', questions: [ASKED]};
  s.saveSettings({questionVerdicts: {[keyOf(ASKED)]: {reuse: 'reusable', covered_by: '', question: ASKED, v: 8, sig: '', sensitive: false, person_only: false}}});
  const app = await engine.call(s, 'applications', 'create', {job: {url: JOB, title: 'SRE', company: 'Acme'}, stage: 'Saved'});
  await engine.call(s, 'applications', 'update', {app_id: app.id, fields: {apply_readiness: pack({...read, match: {missing: [{kind: 'answer', label: ASKED, asked: ASKED}], unjudged: 0, unnamed: 0}}, {posted: ''})}});
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const heard = new Promise(resolve => registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '', background: {handle: () => ({})}, applyRunner: {},
    ipcMain: {handle() {}}, log() {}, here: path.resolve(import.meta.dirname, '../../..'), toWindow: (name, value) => { if (name === 'readinessStored') resolve(value); }, track() {}, prepareKitFor: async () => ({ok: false}), startClaude: () => ({}), getRecipeReporter: () => null, cloud: {}, storage: s}));
  await questions.remember(s, ASKED, 'Yes, category B');
  t.mock.timers.tick(1200);
  assert.deepEqual(await heard, {url: JOB, read: {...read, match: {missing: [], unjudged: 0, unnamed: 0}}});
  assert.deepEqual(unpack((await engine.call(s, 'applications', 'get', {url: JOB})).apply_readiness).read.match.missing, []);
});
