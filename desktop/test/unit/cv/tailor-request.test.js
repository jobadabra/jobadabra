// Guard: data — a request about a tailored CV (lib/tailor-request.js): only what the person wrote can become a fact, and only a confirmed fact is saved or used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {readAdded} from '../../../lib/experience-added.js';
import {withExtras} from '../../../lib/experience.js';
import {createStorage} from '../../../lib/storage.js';
import {asFeedback} from '../../../lib/tailor-feedback.js';
import {checkFacts, newFacts, saveFacts} from '../../../lib/tailor-request.js';

const CV = {name: 'Ada Example', summary: 'SRE.', jobs: [{company: 'Acme', roles: [{title: 'SRE', period: '2024', bullets: ['Ran incidents.']}]}]};
const WORDS = 'Add that I led the Kafka migration for 12 teams, and I know Rust';

test('the AI reads the request against the CV and Profile; its answer is checked', async () => {
  const asked = [];
  const client = {messages: {create: async request => { asked.push(request); return {stop_reason: 'end_turn', usage: {}, content: [{type: 'text', text: JSON.stringify({facts: [{kind: 'skill', text: 'Rust', job: -1, role: -1}]})}]}; }}};
  const {facts} = await newFacts(WORDS, {cv: CV, profile: 'Lives in Zurich', client});
  assert.deepEqual(facts, [{kind: 'skill', text: 'Rust', job: -1, role: -1, where: ''}]);
  for (const part of [/Ran incidents/, /Lives in Zurich/, /led the Kafka migration/]) assert.match(asked[0].messages[0].content, part);
});

test('a number the person never wrote drops the fact; a role that does not exist makes it a general one; each once', () => {
  const answer = {facts: [{kind: 'bullet', text: 'Led the Kafka migration for 12 teams.', job: 0, role: 0}, {kind: 'bullet', text: 'Cut costs by 40%.', job: 0, role: 0},
    {kind: 'bullet', text: 'Knows Rust.', job: 4, role: 0}, {kind: 'bullet', text: 'knows rust.', job: 0, role: 0}]};
  assert.deepEqual(checkFacts(answer, WORDS, CV), [
    {kind: 'bullet', text: 'Led the Kafka migration for 12 teams.', job: 0, role: 0, where: 'SRE · Acme'}, {kind: 'other', text: 'Knows Rust.', job: -1, role: -1, where: ''}]);
});

test('confirmed facts join Experience and the CV tailoring reads; the main CV stays as it is', () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-tailor-request-')), {encrypt: v => v, decrypt: v => v});
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  const before = JSON.stringify(CV);
  saveFacts(storage, CV, [{kind: 'bullet', text: 'Led the Kafka migration.', job: 0, role: 0}, {kind: 'skill', text: 'Rust', job: -1, role: -1}, {kind: 'other', text: 'Speaks Dutch.', job: -1, role: -1}]);
  assert.deepEqual(readAdded(storage).map(item => item.kind), ['bullet', 'skill', 'correction']);
  const read = withExtras(storage, CV);
  assert.ok(read.jobs[0].roles[0].bullets.includes('Led the Kafka migration.'));
  assert.equal(JSON.stringify(CV), before);
});

test('the tailoring prompt: confirmed facts may be used, declined ones are named as left out, no request says nothing', () => {
  assert.equal(asFeedback(''), '');
  assert.match(asFeedback('Shorter'), /"Shorter".*only facts from the CV/);
  assert.match(asFeedback(WORDS, {use: [{text: 'Knows Rust.'}]}), /confirmed these as true.*"Knows Rust\."/);
  assert.match(asFeedback(WORDS, {skip: [{text: 'Knows Rust.'}]}), /leave them out completely: "Knows Rust\."/);
});
