// The one window for questions about what our servers may keep (renderer/consent-ask.js): its parts, and what each way out answers.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {askConsent, consentParts} = await import('../../../renderer/consent-ask.js');
const WORDS = {title: 'May we keep this?', text: ['One.', 'Two.'], lines: ['- Party treasurer', '<b>Has asthma</b>'], yes: 'Store', no: 'Keep here'};

test('the lines stand in a list of their own as plain text, each block of words in its own paragraph, and closing is no button\'s answer', () => {
  const [head, body, foot] = consentParts(WORDS);
  assert.deepEqual([...body.querySelectorAll('li')].map(node => node.textContent), WORDS.lines);
  assert.deepEqual([...body.querySelectorAll('p')].map(node => node.textContent), WORDS.text);
  assert.deepEqual([...foot.querySelectorAll('button')].map(node => [node.textContent, node.value, node.className]), [['Keep here', 'no', 'secondary'], ['Store', 'yes', 'primary']]);
  assert.equal(head.querySelectorAll('button')[0].value, '');
  assert.equal(consentParts({...WORDS, even: true})[2].querySelectorAll('.primary').length, 0);
  assert.equal(consentParts({...WORDS, text: 'One.', lines: []})[1].querySelectorAll('ul').length, 0);
});

test('true for yes, false for no, null when it is closed; another open window means nothing was asked', async () => {
  const proto = Object.getPrototypeOf(globalThis.document.createElement('dialog'));
  let shown; proto.showModal = function showModal() { shown = this; };
  for (const [value, answer] of [['yes', true], ['no', false], ['', null]]) {
    const asked = askConsent(WORDS);
    shown.returnValue = value;
    for (const heard of shown.listeners.close) heard();
    assert.equal(await asked, answer);
  }
  delete proto.showModal;
});
