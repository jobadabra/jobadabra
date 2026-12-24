// An answer given in the drawer to a long question is held with its form, whichever side has the question cut (lib/kept-forms.js answerMine; review of #5419, 24 Dec 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {answeredHere} from '../../../lib/placeless-permits.js';
import {keyOf} from '../../../renderer/question-filter.js';

const START = 'Do you have hands-on experience with running and repairing large container platforms in production, day and night, for many ', WHOLE = `${START}teams, and since when?`;
const JOB = 'https://jobs.example.test/1';
function form(...labels) {
  const forms = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-long-')));
  forms.save('s1', JOB, {url: `${JOB}/apply`, snapshot: {fields: labels.map((label, at) => ({id: `q${at}`, label, value: 'x', type: 'text'}))}});
  return forms;
}
const held = forms => forms.keptAnswers('s1').answers.filter(each => each.answer.mine).map(each => [each.field, each.answer.value]);

test('the form holds the cut question and the drawer sends the whole one, or the other way round', () => {
  const cut = WHOLE.slice(0, 120);
  for (const [kept, asked] of [[cut, WHOLE], [WHOLE, cut], [WHOLE, WHOLE], [cut, cut]]) {
    const forms = form(kept);
    assert.equal(forms.answerMine('s1', asked, 'Yes, since 2015'), true);
    assert.deepEqual(held(forms), [['q0', 'Yes, since 2015']]);
  }
  const longer = `${WHOLE} ${'Please name each platform. '.repeat(10)}`.trim();
  assert.equal(form(longer).answerMine('s1', longer, 'Yes'), true, 'the page reads a label up to 300 characters');
});

test('two whole questions that only begin alike are two; a cut one that fits both is held nowhere, never guessed', () => {
  const other = `${START}customers, and with which tools?`, forms = form(WHOLE, other);
  assert.equal(forms.answerMine('s1', other, 'Helm'), true);
  assert.deepEqual(held(forms), [['q1', 'Helm']]);
  assert.equal(form(WHOLE, other).answerMine('s1', WHOLE.slice(0, 120), 'Yes'), false);
});

test('a long permit question answered in the drawer is really kept with its job', () => {
  const permit = 'Are you legally authorized to work, for any employer and without any restriction on hours or on duration, in the location of the role you apply for?', cut = permit.slice(0, 120), forms = form(cut);
  const storage = {settings: () => ({questionVerdicts: {[keyOf(cut)]: {asks: 'work_right', reuse: 'details', from: ''}}})};
  assert.deepEqual(answeredHere(storage, forms, permit, 'Yes', 's1'), {ok: true, kept: true});
});
