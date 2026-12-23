// Guard: privacy — what the app counts about learning holds numbers and fixed words only, never a question, an answer or an address (lib/learning-counts.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answerChainsFor} from '../../../lib/answer-chain.js';
import {fieldCounts, formCounts, noteForm} from '../../../lib/learning-counts.js';
import {heldIn} from '../../../lib/learning-day.js';
import {createStorage} from '../../../lib/storage.js';

const JOB = 'https://jobs.example.com/acme/1';
const filled = (question, step, more = {}) => ({question, type: 'text', required: true, looked: [step], won: step, outcome: 'filled', wrote: 'v', kept: 'v', ...more});
const left = (question, category, reason, looked = [{place: 'AI', result: 'nothing', category}]) => ({question, type: 'text', required: true, looked, won: null, outcome: 'left', reason});
const ai = (category, fact) => ({place: 'AI', result: 'found', value: 'v', category, fact, confidence: 'high'});
function rig() {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-counts-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({telemetry: false});
  return storage;
}

test('one form: answered from what is saved, guessed, needed the person and why; a consent, an own text, one job\'s and an unjudged question stay apart', () => {
  const verdictOf = question => ({'Why us?': {reuse: 'one_job'}})[question];
  const fields = [filled('City', {place: 'your details', result: 'found', value: 'v'}), filled('Notice', ai('knockout', 'notice_period')), filled('Team size', ai('normal', 'none')),
    left('Years with Go', 'knockout', 'no answer in the kit, Profile or your details'), left('Relocate?', 'knockout', 'proposed for you to confirm', [{...ai('knockout', 'none'), reason: 'shown to you, not typed'}]),
    left('Country', 'normal', 'dropdown clicked, but its menu did not open'), left('I accept the terms', 'legal', 'legal: yours to tick'), filled('Cover note', ai('written', 'none')), left('Why us?', 'normal', 'no answer'),
    left('Something', '', 'no answer'), filled('Salary', {place: 'you', result: 'found', value: 'v'}, {looked: [{place: 'you', result: 'found', value: 'v', category: 'normal'}]})];
  assert.deepEqual(fieldCounts({fields: Object.fromEntries(fields.map((each, at) => [at, each]))}, verdictOf),
    {fields_from_profile: 2, fields_guessed: 1, fields_needed_person: 4, fields_needed_why: {not_known: 2, proposed: 1, click_failed: 1}, fields_unjudged: 1, fields_changed: 0});
});

test('a refill adds what it taught and never counts a question asked twice; what is not known is absent, never 0', () => {
  const storage = rig();
  assert.equal(formCounts(storage, JOB), null);
  noteForm(storage, JOB, {learned_gained: 2, asks_again: 1});
  noteForm(storage, JOB, {learned_gained: 1, asks_again: 1, asks_added: 1});
  assert.deepEqual(formCounts(storage, JOB), {learned_gained: 3, asks_again: 1, asks_added: 1});
  answerChainsFor(storage).note(JOB, [filled('City', {place: 'your details', result: 'found', value: 'v'})]);
  assert.equal(formCounts(storage, JOB).fields_from_profile, 1);
});

test('nothing kept names a question, an answer or a site; an unknown count is refused', () => {
  const storage = rig();
  noteForm(storage, JOB, {learned_gained: 1, 'Would you relocate?': 1, asks_added: 'MARK'});
  const kept = JSON.stringify(storage.settings().learningCounts);
  assert.ok(!/relocate|MARK|acme|example/i.test(kept), kept);
  assert.deepEqual(formCounts(storage, JOB), {learned_gained: 1});
});

test('the records held are counted by state', () => {
  const line = (text, id) => ({id, type: 'bulleted_list_item', text});
  assert.deepEqual(heldIn([{id: 'h', type: 'heading_2', text: 'Learned from forms'}, line('Travel: Yes', 'a'), line('Tools: Go (new)', 'b'), line('Team: Small (guess)', 'c'), line('Office: ❓', 'd')]),
    {records_confirmed: 1, records_new: 1, records_guess: 1, records_conflict: 0, asks_open: 1});
});

test('a question still open on the page is counted as asked again; one already answered is not', async () => {
  const {collect} = await import('../../../lib/questions.js'), storage = rig();
  storage.saveSettings({store: 'sqlite'});
  const field = label => ({label, type: 'text', required: true, outcome: 'left', reason: 'no answer in the kit, Profile or your details'}), told = [];
  const run = {trace: [field('How many people did you lead?')]}, seen = (labels, {again}) => { told.push(again); };
  await collect(storage, run, 'Alpha', undefined, null, seen);
  await collect(storage, run, 'Beta', undefined, null, seen);
  assert.deepEqual(told, [0, 1]);
});
