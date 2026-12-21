// Guard: safety — a question only the application's own form can take has no Answer button and is not in Fix all; no press starts a fill, a tab or a saved answer.
// Why (21 Dec 2026, owner audit): after #5068 such a question ended in a toast with no next step; it is asked when the application runs (held-question drawer), not before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {fixAllOf, readinessOf, askedHere} from '../../../renderer/apply-readiness-view.js';

const consent = {kind: 'answer', label: 'Data policy', asked: 'Do you accept the data policy?', formOnly: true};
const local = {kind: 'answer', label: 'Describe a project you led', asked: 'Describe a project you led'};
const read = missing => ({eligible: true, captcha: false, login: false, accountCreation: false, match: {missing}});

test('Fix all counts and opens only the local questions; a job with only form-only questions has no Fix all', () => {
  const mixed = fixAllOf(readinessOf(read([consent, local])).todo);
  assert.equal(mixed.count, 1);
  assert.deepEqual(mixed.first.asked, [local.asked]);
  assert.equal(fixAllOf(readinessOf(read([consent])).todo), null);
  assert.equal(askedHere(read([consent])), null);
});

test('the drawer row of a form-only question has no button; a local question keeps its Answer button', () => {
  const body = fs.readFileSync(new URL('../../../renderer/job-drawer/application-readiness.js', import.meta.url), 'utf8').replace(/^import .*;.*$|^export \{.*$/gm, '').replace(/export /g, '');
  const opened = [], external = [];
  const row = () => ({classList: {add() {}}, buttons: [], append(node) { this.buttons.push(node); }});
  const todoRow = Function('drawerActions', 't', 'iconRow', 'button', 'window', `${body}\nreturn todoRow;`)(
    {openQueue: (...args) => opened.push(args)}, key => key, row, (label, press) => ({label, press}), {pilot: {openExternal: url => external.push(url)}});
  const todo = readinessOf(read([consent, local])).todo;
  const [formRow, localRow] = todo.map(item => todoRow({job: {url: 'https://jobs.example.test/1'}}, item));
  assert.deepEqual(formRow.buttons, []);
  assert.equal(localRow.buttons.length, 1);
  localRow.buttons[0].press();
  assert.equal(opened.length, 1);
  assert.deepEqual(external, []);
});
