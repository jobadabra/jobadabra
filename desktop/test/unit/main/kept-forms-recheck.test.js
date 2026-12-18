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
