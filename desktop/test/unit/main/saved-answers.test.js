// Every way to save an answer or a detail is heard once (lib/saved-answers.js), so the stored form checks are compared again (13 Dec 2026, staging app: only the opened job moved up).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as contact from '../../../lib/contact.js';
import * as sections from '../../../lib/profile-sections.js';
import * as questions from '../../../lib/questions.js';
import {answerSaved, onAnswerSaved} from '../../../lib/saved-answers.js';
import {createStorage} from '../../../lib/storage.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-saved-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
// Timers held by the test: `fire()` runs the last one that was not dropped.
const clock = () => { let due = null; return {later: run => { due = run; return run; }, drop: timer => { if (due === timer) due = null; }, waiting: () => !!due, fire: () => { const run = due; due = null; return run?.(); }}; };

test('a contact detail, a Your details fact, a remembered answer and a queue answer are each heard', async () => {
  const storage = fresh(), time = clock();
  let heard = 0;
  onAnswerSaved(storage, async () => { heard += 1; }, time);
  const ways = {
    contact: () => contact.save(storage, {phone: '+41 79 000 00 00'}),
    section: () => sections.save(storage, Object.keys(sections.SECTIONS)[0], [{label: 'Notice period', value: '1 month'}]),
    remembered: () => questions.remember(storage, 'Do you have a driving licence?', 'Yes'),
  };
  for (const [name, save] of Object.entries(ways)) { heard = 0; await save(); assert.ok(time.waiting(), name); await time.fire(); assert.equal(heard, 1, name); }
  const [row] = (await questions.collect(storage, {trace: [{label: 'Do you speak French?', required: true, reason: questions.NO_ANSWER}]}, 'Acme'), await questions.list(storage));
  assert.equal((await questions.answerAll(storage, [row.key], 'Yes')).ok, true);
  assert.ok(time.waiting(), 'queue');
});

test('several saves in a row are one comparison; a save during one starts one more; a failing comparison never reaches the save', async () => {
  const storage = {}, time = clock();
  let runs = 0, end;
  onAnswerSaved(storage, () => { runs += 1; return new Promise((resolve, reject) => { end = reject; }); }, time);
  answerSaved(storage); answerSaved(storage);
  const first = time.fire();
  assert.equal(runs, 1);
  answerSaved(storage);
  await time.fire();
  assert.equal(runs, 1, 'never two at a time');
  end(new Error('store gone'));
  await first;
  assert.ok(time.waiting());
  time.fire();
  assert.equal(runs, 2);
  answerSaved({});   // a store nobody listens to
});
