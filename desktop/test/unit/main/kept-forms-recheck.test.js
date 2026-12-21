// lib/kept-forms.js, a restored form's answers the meaning read never saw (owner, 19 Dec 2026, 0.9.71 retest A06: "Re-check dates/numbers" + "Check once,
// then trust"): they go out marked `recheck` until the answer call's verdict is kept (markChecked); then they are trusted, a blank read of the page keeps it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';

const JOB = 'https://jobs.example.test/role/7';
const PAGE = 'https://jobs.example.test/apply/7#jobpilotto-fill=s1';   // the restored tab's own mark (session-tab.js)
const text = (id, label, value) => ({id, name: id, type: 'text', label, value});
const read = (url, fields) => ({url, snapshot: {fields, files: []}, storage: {cookies: []}});
const fields = [{field: 'notice', label: 'Notice period'}, {field: 'first', label: 'First name'}];

test('a kept answer goes out marked until its verdict is kept; then it is trusted, and a blank read of the page keeps the verdict', () => {
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-recheck-')));
  kept.save('s1', JOB, read(PAGE, [text('notice', 'Notice period', '2027-02-01'), text('first', 'First name', 'Ada')]));
  const before = kept.answersFor(PAGE, fields);
  assert.deepEqual(before.answers.map(a => [a.field, a.value, Boolean(a.recheck)]), [['notice', '2027-02-01', true], ['first', 'Ada', true]]);
  const key = before.answers[0].recheck;
  assert.equal(kept.markChecked(PAGE, [{field: 'notice', label: 'Notice period (changed wording)', key, answer: {field: 'notice', value: '', use: 'kind', category: 'unanswered'}}]), 1, 'the verdict finds its answer by key, whatever the label says now');
  const after = kept.answersFor(PAGE, fields);
  const notice = after.answers.find(a => a.field === 'notice');
  assert.equal(notice.value, '');
  assert.equal(notice.recheck, undefined, 'checked once: trusted');
  assert.ok(after.answers.find(a => a.field === 'first').recheck, 'an answer not checked stays marked');
  kept.save('s1', JOB, read(PAGE, [text('notice', 'Notice period', ''), text('first', 'First name', 'Ada')]));
  assert.equal(kept.answersFor(PAGE, fields).answers.find(a => a.field === 'notice')?.recheck, undefined, 'the blank on the page keeps the verdict: no second check');
  kept.save('s1', JOB, read(PAGE, [text('notice', 'Notice period', '3 months'), text('first', 'First name', 'Ada')]));
  assert.ok(kept.answersFor(PAGE, fields).answers.find(a => a.field === 'notice').recheck, 'a new value typed by the person is read anew');
});

test('a checked answer read again with the same value keeps its verdict: no second check (Codex review on #4933)', () => {
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-recheck-')));
  kept.save('s1', JOB, read(PAGE, [text('years', 'Years of Python', '6')]));
  const asked = [{field: 'years', label: 'Years of Python'}];
  const key = kept.answersFor(PAGE, asked).answers[0].recheck;
  kept.markChecked(PAGE, [{key, answer: {field: 'years', value: '6', use: 'fill'}}]);
  kept.save('s1', JOB, read(PAGE, [text('years', 'Years of Python', '6')]));
  assert.equal(kept.answersFor(PAGE, asked).answers[0].recheck, undefined);
});

// Why (A86, 21 Dec 2026, met live on 0.9.82): "Do you have work authorization to work in that country?" stood at "No" in Berlin, read twice by a build that never asked where the saved line holds. Kept as
// 'settled', it was typed again at every reopen and never read again.
const PLACE = 'Do you have work authorization to work in that country?', RIGHT = 'Do you have the right to work in France?';
const radio = (name, label, shown, over) => ({name, type: 'radio', label, value: true, shown, declares: 'settled', ...over});
const permits = () => createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'kept-permit-')), {permit: label => label === PLACE});

test('a permit answer that names no place, settled by an older build, is asked once more, then trusted; one that names a country is not', () => {
  const kept = permits(), asked = [{field: 'p', label: PLACE}, {field: 'f', label: RIGHT}];
  kept.save('s1', JOB, read(PAGE, [radio('p', PLACE, 'No'), radio('f', RIGHT, 'Yes')]));
  kept.noteAsked(PAGE, {asked: asked.map(each => ({...each, answer: {field: each.field, value: each.field === 'p' ? 'No' : 'Yes', use: 'fill'}})), facts: []}, JOB);
  const [permit, named] = kept.answersFor(PAGE, asked, JOB).answers;
  assert.deepEqual([permit.declares, Boolean(permit.recheck), named.declares], ['none', true, 'settled'], 'what was said of it before does not count as its check');
  assert.equal(kept.theirsFor(JOB).values.find(each => each.field === 'p').once, true, 'a kit answer that is only offered is not covered by it');
  kept.markChecked(PAGE, [{key: permit.recheck, answer: {field: 'p', value: 'No', use: 'fill', declares: 'settled', computed: 'work_table'}}], JOB);
  assert.deepEqual([kept.answersFor(PAGE, asked, JOB).answers[0].declares, kept.answersFor(PAGE, asked, JOB).answers[0].recheck], ['settled', undefined], 'once');
});

test('the person\'s own answer to such a question is never asked again', () => {
  const kept = permits();
  kept.save('s1', JOB, read(PAGE, [radio('p', PLACE, 'No', {ours: false})]), {byPerson: true});
  assert.equal(kept.answersFor(PAGE, [{field: 'p', label: PLACE}], JOB).answers[0].mine, true);
});

test('an answer given in the app for a closed form is kept in that form alone, as the person\'s', () => {
  const kept = permits();
  kept.save('s1', JOB, read(PAGE, [text('first', 'First name', 'Ada')]));
  kept.noteAsked(PAGE, {asked: [{field: 'p', label: PLACE, answer: null}], facts: []}, JOB);
  assert.equal(kept.answerMine('s1', 'A question this form does not have', 'No'), false);
  assert.equal(kept.answerMine('s1', PLACE, 'No'), true);
  assert.deepEqual(kept.theirsFor(JOB).values.find(each => each.field === 'p'), {field: 'p', label: PLACE, value: 'No', mine: true});
  assert.equal(kept.notTheirs('s1'), 'unproven', 'nothing is sent before the page is read holding it');
});

// 22 Dec 2026, met live: a permit answer read while the question was left for the person was given back as it was, and the table was never asked.
test('a permit answer kept as left for the person is put to the table again; until then the page still holds the field', () => {
  const kept = permits(), asked = [{field: 'p', label: PLACE}];
  kept.save('s1', JOB, read(PAGE, [radio('p', PLACE, 'Yes', {declares: 'held'})]));
  assert.deepEqual(kept.theirsFor(JOB).values, [{field: 'p', label: PLACE, cleared: true, held: true}]);
  const [permit] = kept.answersFor(PAGE, asked, JOB).answers;
  assert.deepEqual([permit.declares, permit.use, Boolean(permit.recheck)], ['none', 'propose', true]);
});

test('a check that could not answer is asked again next time, and never replaces the person\'s own answer', () => {
  const kept = permits(), asked = [{field: 'p', label: PLACE}];
  kept.save('s1', JOB, read(PAGE, [radio('p', PLACE, 'Yes', {declares: 'held'})]));
  const [permit] = kept.answersFor(PAGE, asked, JOB).answers;
  kept.markChecked(PAGE, [{key: permit.recheck, answer: {field: 'p', value: '', use: 'propose', declares: 'held'}}], JOB);
  assert.equal(Boolean(kept.answersFor(PAGE, asked, JOB).answers[0].recheck), true);
  kept.answerMine('s1', PLACE, 'No');
  assert.equal(kept.markChecked(PAGE, [{key: permit.recheck, answer: {field: 'p', value: 'Yes', use: 'fill', declares: 'settled'}}], JOB), 0);
  assert.equal(kept.answersFor(PAGE, asked, JOB).answers[0].value, 'No');
});
