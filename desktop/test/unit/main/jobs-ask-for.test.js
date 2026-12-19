// Guard: data — "Jobs you match often ask for these" (lib/jobs-ask-for.js, Profile → Experience; owner, 12 Dec 2026): the counts are the code's, one AI reading a day at most, and
// what the person answered or added is never asked again. Plays the real handlers (lib/experience-handlers.js) over a real store with a made-up AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {addSkill} from '../../../lib/experience-added.js';
import {asked, counted, never, wordingsOf} from '../../../lib/jobs-ask-for.js';
import {createStorage} from '../../../lib/storage.js';

const store = () => createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-asks-')), {encrypt: v => v, decrypt: v => v});
const JOBS = [['Go', 'Kubernetes'], ['Golang', 'go'], ['Kafka'], ['Kafka', 'Golang']];
const ai = (items, calls = []) => ({calls, client: {messages: {create: async request => { calls.push(request); return {usage: {}, content: [{type: 'text', text: JSON.stringify({items})}]}; }}}});
const at = day => new Date(`2026-12-${day}T09:00:00Z`);
const person = async () => 'SRE at Acme';

test('the jobs are counted by the code: a job that says a thing twice is one job, and a single job is not "often"', () => {
  const wordings = wordingsOf(JOBS), number = text => wordings.findIndex(each => each.text === text) + 1;
  assert.deepEqual(counted({items: [{name: 'Kafka', wordings: [number('Kafka')]}, {name: 'Go', wordings: [number('Go'), number('Golang'), 99]}, {name: 'go', wordings: [number('Go')]},
    {name: 'Kubernetes', wordings: [number('Kubernetes')]}]}, wordings), [{name: 'Go', jobs: 3}, {name: 'Kafka', jobs: 2}]);
});

test('one reading a day; the same jobs are never read again; new jobs are read the next day', async () => {
  const storage = store(), {calls, client} = ai([{name: 'Kafka', wordings: [1]}]);
  const first = await asked(storage, JOBS, person, {client, now: at(12)});
  assert.equal(first.total, 4);
  assert.deepEqual(first.items.map(item => item.name), ['Kafka']);
  await asked(storage, [...JOBS, ['Rust']], person, {client, now: at(12)});
  await asked(storage, JOBS, person, {client, now: at(13)});
  assert.equal(calls.length, 1);
  await asked(storage, [...JOBS, ['Rust']], person, {client, now: at(13)});
  assert.equal(calls.length, 2);
});

test('the next day recounts synonyms when the jobs using them change', async () => {
  const storage = store(), {client, calls} = ai([{name: 'Go', wordings: [1, 2]}]);
  const both = [['Go', 'Golang'], ['Go', 'Golang']];
  const split = [['Go'], ['Go'], ['Golang'], ['Golang']];
  assert.deepEqual(await asked(storage, both, person, {client, now: at(12)}), {total: 2, items: [{name: 'Go', jobs: 2}]});
  assert.deepEqual(await asked(storage, split, person, {client, now: at(13)}), {total: 4, items: [{name: 'Go', jobs: 4}]});
  assert.equal(calls.length, 2);
});

test('the tab opened twice asks the AI once', async () => {
  const storage = store(), {calls, client} = ai([]);
  await Promise.all([asked(storage, JOBS, person, {client, now: at(12)}), asked(storage, JOBS, person, {client, now: at(12)})]);
  assert.equal(calls.length, 1);
});

test('what the person answered No or added is gone, today and after a new reading', async () => {
  const storage = store(), {client} = ai([{name: 'Kafka', wordings: [1]}, {name: 'Go', wordings: [2]}]);
  assert.equal((await asked(storage, JOBS, person, {client, now: at(12)})).items.length, 2);
  never(storage, 'kafka');
  addSkill(storage, 'Go');
  assert.deepEqual((await asked(storage, JOBS, person, {client, now: at(12)})).items, []);
  assert.deepEqual((await asked(storage, [...JOBS, ['Rust']], person, {client, now: at(14)})).items, []);
});

test('no AI, or a failed call: nothing is claimed, and the next opening tries again', async () => {
  const storage = store(), broken = {messages: {create: async () => { throw new Error('busy'); }}};
  assert.deepEqual((await asked(storage, JOBS, person, {now: at(12)})).items, []);
  assert.deepEqual((await asked(storage, JOBS, person, {client: broken, now: at(12)})).items, []);
  const {client} = ai([{name: 'Kafka', wordings: [1]}]);
  assert.equal((await asked(storage, JOBS, person, {client, now: at(12)})).items.length, 1);
});
