// The judge's answer becomes the mode table's flags; an unknown flag is null, never a guessed false (lib/triage-read.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFromJudge, readFromLook} from '../../../lib/triage-read.js';

test('a robot check in the judge answer is a captcha flag; the rest stays unknown', () => {
  assert.deepEqual(readFromJudge({answer: 'ready', botCheck: true}), {eligible: true, captcha: true, login: null, accountCreation: null, allFactsSaved: null});
  assert.deepEqual(readFromJudge({answer: 'ready', botCheck: false}).captcha, false);
});

test('a failed judge reads nothing: every flag unknown', () => {
  assert.deepEqual(readFromJudge({error: 'no AI'}), {eligible: true, captcha: null, login: null, accountCreation: null, allFactsSaved: null});
  assert.deepEqual(readFromJudge(undefined, {eligible: false}).eligible, false);
});

test('the judge login and account answers become flags; saved facts come from the caller, not the judge', () => {
  const read = readFromJudge({answer: 'ready', botCheck: false, loginWall: true, accountCreation: false}, {allFactsSaved: true});
  assert.deepEqual([read.login, read.accountCreation, read.allFactsSaved], [true, false, true]);
  assert.equal(readFromJudge({answer: 'ready', botCheck: false}).login, null);
  assert.equal(readFromJudge({answer: 'ready', botCheck: false, loginWall: false, accountCreation: false}).allFactsSaved, null, 'no saved-facts answer: unknown');
});

test('the light look names exactly one thing the person must do, or none for a simple form', () => {
  assert.deepEqual(readFromLook({simple: true, why: ''}), {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''});
  const flags = why => { const read = readFromLook({simple: false, why}); return [read.captcha, read.login, read.accountCreation]; };
  assert.deepEqual(flags('captcha'), [true, false, false]);
  assert.deepEqual(flags('login'), [false, true, false]);
  assert.deepEqual(flags('account'), [false, false, true]);
  assert.deepEqual(flags('check'), [true, false, false], 'a frame among the form\'s fields may be a robot check: the person looks');
  assert.deepEqual(flags('no form'), [false, false, false], 'a page with no form is not a captcha, a login or an account');
});

test('a look without a verdict reads nothing: every flag unknown, never a simple form', () => {
  for (const report of [null, {}, {simple: 'yes'}]) assert.deepEqual(readFromLook(report), {eligible: true, captcha: null, login: null, accountCreation: null, allFactsSaved: null});
});

test('a simple look carries its required questions (trimmed, strings only, at most 30); a form that is not simple carries none', () => {
  const many = Array.from({length: 40}, (_, i) => `Question ${i}`);
  assert.deepEqual(readFromLook({simple: true, why: '', questions: ['  Notice period ', '', 7, null, 'Phone']}).questions, ['Notice period', 'Phone']);
  assert.equal(readFromLook({simple: true, why: '', questions: many}).questions.length, 30);
  assert.equal('questions' in readFromLook({simple: true, why: ''}), false, 'an older extension sends none');
  assert.equal('questions' in readFromLook({simple: false, why: 'login', questions: ['Phone']}), false);
  assert.deepEqual(readFromLook({simple: false, why: 'check', questions: ['Phone']}).questions, ['Phone'], 'a form that may need a check keeps its questions for the match (#4325)');
});

test('the questions answered by choosing are kept as places in the list; a form without one has none', () => {
  const read = readFromLook({simple: true, why: '', questions: [' First name ', 'Worked here before?', 'Country'], picks: ['Country', 'Worked here before?', 'Not asked']});
  assert.deepEqual([read.questions, read.picks], [['First name', 'Worked here before?', 'Country'], [1, 2]]);
  assert.equal('picks' in readFromLook({simple: true, why: '', questions: ['First name']}), false);
});

test('a page that refused the label read sends questions null, kept as null (answers not checked), never an empty list', () => {
  assert.equal(readFromLook({simple: true, why: '', questions: null}).questions, null);
});
