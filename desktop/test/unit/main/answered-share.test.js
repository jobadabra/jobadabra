// Profile → About you's ring: how many of the last forms' questions about the person were answered without them (lib/answered-share.js). Counts from this computer's own fill records only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answerChainsFor} from '../../../lib/answer-chain.js';
import {answeredShare, FORMS, shareOf} from '../../../lib/answered-share.js';
import {createStorage} from '../../../lib/storage.js';

const form = (known, guessed, left) => ({fields_from_profile: known, fields_guessed: guessed, fields_needed_person: left});

test('the newest forms that asked about the person are added up; a form that asked nothing, or was never counted, takes no place', () => {
  assert.deepEqual(shareOf([form(8, 1, 1), null, form(0, 0, 0), form(5, 0, 5)]), {forms: 2, known: 13, guessed: 1, left: 6});
  assert.deepEqual(shareOf([...Array(FORMS).fill(form(1, 0, 0)), form(0, 0, 100)]), {forms: FORMS, known: FORMS, guessed: 0, left: 0}, 'an older form is out');
});

test('no form yet, or none with a judged question: no number at all, never 0 %', () => {
  assert.equal(shareOf([]), null);
  assert.equal(shareOf([null, form(0, 0, 0)]), null);
});

test('read from the kept fill records: one form with one saved answer and one question left', () => {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-share-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({telemetry: false});
  assert.equal(answeredShare(storage), null);
  const said = {place: 'your details', result: 'found', value: 'v'};
  answerChainsFor(storage).note('https://jobs.example.com/acme/1', [
    {question: 'City', type: 'text', required: true, looked: [said], won: said, outcome: 'filled', wrote: 'v', kept: 'v'},
    {question: 'Years with Go', type: 'text', required: true, looked: [{place: 'AI', result: 'nothing', category: 'knockout'}], won: null, outcome: 'left', reason: 'no answer in the kit, Profile or your details'}]);
  assert.deepEqual(answeredShare(storage), {forms: 1, known: 1, guessed: 0, left: 1});
});
