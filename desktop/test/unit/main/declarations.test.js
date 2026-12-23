// Guard: safety — office days and declarations are kept only as the AI reads them and the person confirmed them; an agreement or an unsure reading keeps nothing.
// Owner, 23 Dec 2026: "asked once, saved and reused, visible and changeable in Profile". Fictional people and questions; a fake AI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as declarations from '../../../lib/declarations.js';
import * as sections from '../../../lib/profile-sections.js';
import {createStorage} from '../../../lib/storage.js';

const store = () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-declared-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite'});
  return storage;
};
const says = (reply, asked = []) => ({client: {messages: {create: async request => { asked.push(request); if (reply instanceof Error) throw reply; return {content: [{type: 'text', text: typeof reply === 'string' ? reply : JSON.stringify(reply)}]}; }}}});
const NOW = new Date('2026-12-23T10:00:00Z');
const lines = async storage => (await sections.read(storage)).declarations;

test('a declaration is kept by its meaning, with the day it was confirmed', async () => {
  const storage = store(), asked = [];
  const kept = await declarations.remember(storage, 'Are you NOT a public official?', 'Yes', {ai: says({kind: 'declaration', label: 'Held a public official role', value: 'No'}, asked), now: NOW});
  assert.deepEqual(kept, {kind: 'declaration', label: 'Held a public official role'});
  assert.deepEqual(await lines(storage), [{label: 'Held a public official role', value: 'No', note: 'Confirmed 23 Dec 2026.'}]);
  assert.deepEqual(JSON.parse(asked[0].messages[0].content), {question: 'Are you NOT a public official?', answer: 'Yes'});
});

test('the same statement again replaces the older answer; another statement is added beside it', async () => {
  const storage = store(), say = (label, value) => ({ai: says({kind: 'office_days', label, value}), now: NOW});
  await declarations.remember(storage, 'q1', 'No', say('Office 3 days a week, London', 'No'));
  await declarations.remember(storage, 'q2', 'Yes', say('Office 2 days a week, Zurich', 'Yes'));
  await declarations.remember(storage, 'q3', 'Yes', say('office 3 days a week, london', 'Yes'));
  assert.deepEqual((await lines(storage)).map(line => [line.label, line.value]), [['Office 2 days a week, Zurich', 'Yes'], ['office 3 days a week, london', 'Yes']]);
});

test('not one of the kinds, no reading, a broken reply or a busy AI: nothing is kept', async () => {
  for (const [reply, kind] of [[{kind: 'none', label: '', value: ''}, 'none'], [{kind: 'declaration', label: '', value: 'No'}, 'none'], [{kind: 'other', label: 'x', value: 'Yes'}, 'unjudged'],
    ['not json', 'unjudged'], [new Error('busy'), 'unjudged']]) {
    const storage = store();
    assert.equal((await declarations.remember(storage, 'q', 'Yes', {ai: says(reply)})).kind, kind, String(reply.kind || reply));
    assert.deepEqual(await lines(storage), []);
  }
  assert.equal((await declarations.remember(store(), 'q', 'Yes', {ai: {}})).kind, 'unjudged', 'no AI set up');
});

test('the AI is told that agreements, private traits and this employer\'s questions are never kept', () => {
  for (const never of ['consent', 'arbitration', 'true or their own work', 'health', 'relatives there']) assert.ok(declarations.INSTRUCTIONS.includes(never), never);
});

// Owner, 23 Dec 2026: "It shows where it was used." Counted per form, from the answer's own quoted line; only addresses are kept.
test('a kept line counts each form it was typed on once, and a new answer starts again', async () => {
  const storage = store(), say = {ai: says({kind: 'declaration', label: 'Held a public official role', value: 'No'}), now: NOW};
  await declarations.remember(storage, 'q', 'No', say);
  const typed = {use: 'fill', value: 'No', source: 'Held a public official role: No (note: Confirmed 23 Dec 2026.) [text]'};
  declarations.noteUse(storage, 'https://forms.example.test/a?x=1', [typed]);
  declarations.noteUse(storage, 'https://forms.example.test/a', [typed]);
  declarations.noteUse(storage, 'https://forms.example.test/b', [typed, {...typed, use: 'propose'}]);
  declarations.noteUse(storage, 'https://forms.example.test/c', [{...typed, use: 'propose'}, {...typed, source: 'Languages: English'}]);
  assert.equal(declarations.withUses(storage, await sections.read(storage)).declarations[0].used, 2);
  await declarations.remember(storage, 'q', 'No', say);
  assert.equal(declarations.withUses(storage, await sections.read(storage)).declarations[0].used, 0);
});

// What each fill is given is the Profile as it is now: a changed or removed line counts from the next one.
test('a line changed or removed in Profile is what the next read gives', async () => {
  const storage = store();
  await declarations.remember(storage, 'q', 'No', {ai: says({kind: 'declaration', label: 'Held a public official role', value: 'No'}), now: NOW});
  await sections.save(storage, 'declarations', [{label: 'Held a public official role', value: 'Yes'}]);
  assert.deepEqual((await lines(storage)).map(line => line.value), ['Yes']);
  await sections.save(storage, 'declarations', []);
  assert.deepEqual(await lines(storage), []);
});

