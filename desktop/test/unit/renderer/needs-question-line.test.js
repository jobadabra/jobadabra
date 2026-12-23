// A231 follow-up (owner, 23 Dec 2026: "very texty/longy... breaks the UI look and feel"): a Needs you question is one line, its whole text in the tooltip, with no More button.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {tipOf} from '../../../renderer/tooltip.js';

install();
globalThis.window.pilot = {};
const {rowOf} = await import('../../../renderer/pages/needs-list.js');
const question = `${'I certify that the facts given here are true and complete. '.repeat(10)}False statements are grounds for rejection.`;
const row = () => rowOf({key: 'a', step: ['AnswerNamed', {question, count: 0}], title: 'Analyst', company: 'Fabrikam', press: async () => {}}, () => {}, true);

test('A231: the row’s question is one line with no More button, and holds the whole text for its tooltip and the keyboard', () => {
  const li = row(), line = li.querySelector('.ss-row-next');
  assert.ok(line.classList.contains('ss-question-line'));
  assert.equal(line.tabIndex, 0, 'reachable by keyboard');
  assert.ok(line.dataset.tipWhole.includes(question), 'the whole text');
  assert.equal(line.title || '', '', 'no native title beside our tooltip');
  assert.deepEqual([...li.querySelectorAll('button')].map(button => button.textContent).filter(text => /more|less/i.test(text)), []);
  const css = fs.readFileSync(new URL('../../../renderer/applying-page.css', import.meta.url), 'utf8');
  assert.match(css, /\.ss-question-line \{[^}]*-webkit-line-clamp: 1;/);
});

test('A231: the tooltip says the whole text of a line that holds it', () => {
  const line = {dataset: {tipWhole: question}, textContent: question, matches: () => false, getAttribute: () => null};
  assert.equal(tipOf(line), question);
});

test('A231: a short question stands directly in the row', () => {
  const li = rowOf({key: 'b', step: ['AnswerNamed', {question: 'Which time zone works for you?', count: 0}], title: 'Analyst', company: 'Fabrikam', press: async () => {}}, () => {}, true);
  assert.match(li.querySelector('.ss-row-next').textContent, /Which time zone works for you\?/);
  assert.equal(li.querySelector('button[aria-expanded]'), null);
});
