// A231 follow-up (owner, 23 Dec 2026: "very texty/longy... breaks the UI look and feel"): a Needs you row never holds a question's whole text, however long; it is in the tooltip, with no More button.
// Why-changed: the question stood on the row, cut to one line — owner, 23 Dec 2026, on the picture of the new rows, this change named: "yes": the row says how many, the tooltip names the first.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {tipOf} from '../../../renderer/tooltip.js';

install();
globalThis.window.pilot = {};
const {rowOf} = await import('../../../renderer/pages/needs-list.js');
const question = `${'I certify that the facts given here are true and complete. '.repeat(10)}False statements are grounds for rejection.`;
const row = (asked, count = 0) => rowOf({key: 'a', step: ['AnswerNamed', {question: asked, count}], title: 'Analyst', company: 'Fabrikam', press: async () => {}}, () => {});

test('a row says how many questions, and its tooltip, also by keyboard, says the first one whole', () => {
  for (const [asked, count, says] of [[question, 0, '1 question'], ['Which time zone works for you?', 2, '3 questions']]) {
    const li = row(asked, count), mark = li.querySelector('.step-mark');
    assert.equal(mark.querySelector('.chip-value').textContent, says);
    assert.equal(mark.tabIndex, 0, 'reachable by keyboard');
    assert.ok(tipOf(mark).includes(asked), 'the whole text');
    assert.equal(mark.title || '', '', 'no native title beside our tooltip');
    assert.deepEqual([...li.querySelectorAll('button')].map(button => button.textContent).filter(text => /more|less/i.test(text)), []);
  }
});
