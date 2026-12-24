// Our own mark for an open question ("❓"), or a text of ours with no letter or digit, is no answer: a kept form never gives one back, never shows one and never stores one, also when an older build kept it.
// Guard: data — A330 (24 Dec 2026, seen live): a kept form held "❓" as a sure answer of an optional day-rate question for two days, beside a page where that box was empty.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const JOB = 'https://boards.example.test/acme/jobs/1', RATE = {id: 'question_1', name: 'question_1', type: 'text', label: 'What is your expected day rate (outside IR35 / inside IR35, where applicable)?'};
const TOWN = {id: 'town', name: 'town', type: 'text', label: 'Town', value: 'Lisbon', ours: true};
const kept = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-marks-')); return {dir, forms: createKeptForms(dir, {now: () => NOW})}; };
const page = fields => ({url: JOB, snapshot: {fields}});
const entry = (field, label, value, more = {}) => ({field, label, answer: {field, value, confidence: 'high', note: 'filled before the hand-over', category: 'normal', use: 'fill', fact: 'none', link_box: 'none', declares: 'settled', ...more}});
// A form as an older build left it on disk.
const old = (dir, answers) => fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({version: 1, session: 's1', jobUrl: JOB, start: JOB, since: NOW, at: NOW, addresses: [JOB], pages: [JOB], answers, cleared: [], proven: [], blanks: [], emptied: [], boxes: []}));
const held = forms => Object.fromEntries(forms.read('s1').answers.map(each => [each.field, each.answer.value]));

test('an older build kept the mark: it is not an answer any more, and the next read stores the form without it', () => {
  const {dir, forms} = kept();
  old(dir, [entry(RATE.id, RATE.label, '❓'), entry('town', 'Town', 'Lisbon'), entry('dash', 'Current salary', '—'), entry('mine', 'Anything else?', '-', {mine: true})]);
  assert.deepEqual(held(forms), {town: 'Lisbon', mine: '-'}, 'the person\'s own "-" is theirs');
  assert.deepEqual(forms.theirsFor(JOB).values.map(each => each.field).sort(), ['mine', 'town']);
  const asked = forms.answersFor(JOB, [{field: RATE.id, label: RATE.label, type: 'text'}, {field: 'town', label: 'Town', type: 'text'}], JOB);
  assert.deepEqual([asked.answers.map(each => each.field), asked.rest.map(each => each.field)], [['town'], [RATE.id]], 'the question is open again');
  forms.save('s1', JOB, page([{...RATE, value: ''}, TOWN]));
  assert.ok(!fs.readFileSync(path.join(dir, 's1.json'), 'utf8').includes('❓'));
});

test('a page that holds the mark (an older build typed it) is not kept with it; words that carry a mark are held as before', () => {
  const {dir, forms} = kept();
  forms.save('s1', JOB, page([{...RATE, value: '❓', ours: true}, TOWN]));
  assert.deepEqual(held(forms), {town: 'Lisbon'});
  forms.save('s1', JOB, page([{...RATE, value: '600 GBP', ours: false}, TOWN]), {byPerson: true});
  assert.equal(held(forms)[RATE.id], '600 GBP');
  assert.ok(!fs.readFileSync(path.join(dir, 's1.json'), 'utf8').includes('❓'));
});
