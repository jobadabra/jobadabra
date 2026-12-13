// What a saved answer or detail changes for the checks already stored (lib/triage-match.js compareReads): the real store, the real answers page and the real kept verdicts; only the AI is played.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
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
  const reads = Array.from({length: 50}, (_, at) => ({url: `https://jobs.example/${at}`, questions: [PHONES[at % 4], ...Array.from({length: 6}, (__, n) => `Why question ${at}-${n}?`)]}));
  const before = await matchReads(s, reads, {...parts, facts: [CITY]});
  assert.deepEqual(before[reads[0].url].missing, [{kind: 'detail', label: 'Phone', asked: 'Phone'}]);
  calls.length = 0;
  const after = await compareReads(s, reads, {...parts, facts: [CITY, PHONE]});
  assert.deepEqual(calls.map(labels => [...labels].sort()), [[...PHONES].sort()]);
  assert.equal(reads.filter(({url}) => after[url].missing.length === 0 && after[url].unjudged === 0).length, 50);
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
