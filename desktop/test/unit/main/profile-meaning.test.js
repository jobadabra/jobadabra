// A short label is asked by what its line means, and two lines are one fact when they say the same thing (owner's live test on 0.9.72, via coordinator 27,
// 19 Dec 2026: a "Target" line holding a monthly salary was asked as "What is your target job title?", and two copies of a one-month notice worded
// differently were shown as disagreeing). The AI judges both; these tests check the code hands it the line's section and saved value, and groups by
// the meaning it gives, not by the string. Fake AI, invented values.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createStorage} from '../../../lib/storage.js';
import {worded} from '../../../lib/open-wording.js';
import {judge, planOf} from '../../../lib/profile-move.js';

const plainCrypto = {encrypt: v => v, decrypt: v => v};
const fresh = settings => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-meaning-')), plainCrypto); s.saveSettings(settings); return s; };
const reply = body => ({content: [{type: 'text', text: JSON.stringify(body)}]});
const target = {question: 'Target', hint: '', value: '~EUR 6,000 net per month', details: {kind: 'unclear', fact: 'Target', where: 'Availability & compensation'}};

test('a bare label is worded with its section and saved value, and an old wording made without them is not reused', async () => {
  const storage = fresh({store: 'sqlite', questionWords: {'target|': {question: 'What is your target job title or role?', hint: ''}}});
  const sent = [];
  const client = {messages: {create: async request => { sent.push(request.messages[0].content); return reply({asks: [{field: 'f1', question: 'What monthly salary do you aim for?', hint: ''}]}); }}};
  const [asked] = await worded(storage, [target], {client});
  assert.equal(sent.length, 1, 'worded again, not from the wording kept without context');
  assert.match(sent[0], /Availability & compensation/);
  assert.match(sent[0], /EUR 6,000 net per month/);
  assert.equal(asked.question, 'What monthly salary do you aim for?');
});

const line = (id, value) => ({id, page: 'profile', key: id, check: id, label: 'Notice period', value, home: 'availability'});

test('two lines of one fact worded differently are one fact; a different meaning is still a conflict', () => {
  const lines = [line('profile:1', '1 month, ends at month-end'), line('profile:2', "1 month's notice, ending at month-end")];
  const same = new Map(lines.map(each => [each.id, {home: 'availability', topic: 'notice period', meaning: '1 month to month-end'}]));
  assert.deepEqual(planOf(lines, same).conflicts, []);
  const apart = [line('profile:1', '1 month'), line('profile:2', '3 months')];
  const differ = new Map([['profile:1', {home: 'availability', topic: 'notice period', meaning: '1 month'}], ['profile:2', {home: 'availability', topic: 'notice period', meaning: '3 months'}]]);
  assert.equal(planOf(apart, differ).conflicts.length, 1);
  assert.equal(planOf(apart, new Map()).conflicts.length, 1, 'no AI verdict: the string decides, as before');
});

test("the judge asks each line's meaning and keeps it", async () => {
  let schema = null;
  const client = {messages: {create: async request => { schema = request.output_config.format.schema; return reply({items: [{id: 'profile:1', home: 'availability', topic: 'notice period', clarity: 'clear', meaning: ' 1 Month To Month-End '}]}); }}};
  const verdicts = await judge([line('profile:1', '1 month, ends at month-end')], {client});
  assert.ok(schema.properties.items.items.required.includes('meaning'));
  assert.equal(verdicts.get('profile:1').meaning, '1 month to month-end');
});

test('a "same meaning" verdict never removes a line: each wording still moves as itself', () => {
  const lines = [{...line('profile:1', '2 months'), home: ''}, {...line('answers:1', 'two months'), page: 'answers', home: ''}];
  const verdicts = new Map(lines.map(each => [each.id, {home: 'availability', topic: 'notice period', meaning: '2 months'}]));
  const plan = planOf(lines, verdicts);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.moves.map(each => each.value).sort(), ['2 months', 'two months']);
});

// Claude review on #4962: the same words are never a conflict, whatever meanings the AI gave them (batches, or one line without a meaning).
test('identical values are never a conflict, even when their meanings are worded apart or one has none', () => {
  const lines = [line('profile:1', '2 months'), {...line('answers:1', '2 months'), page: 'answers'}];
  const apart = new Map([['profile:1', {home: 'availability', topic: 'notice period', meaning: '2 months'}], ['answers:1', {home: 'availability', topic: 'notice period', meaning: 'two months notice'}]]);
  assert.deepEqual(planOf(lines, apart).conflicts, []);
  const one = new Map([['profile:1', {home: 'availability', topic: 'notice period', meaning: '2 months'}]]);
  assert.deepEqual(planOf(lines, one).conflicts, []);
  const mixed = [line('profile:1', '1 month'), line('profile:2', '3 months')];
  assert.equal(planOf(mixed, new Map([['profile:1', {home: 'availability', topic: 'notice period', meaning: '1 month'}]])).conflicts.length, 1, 'a line without a meaning: its words decide');
});
