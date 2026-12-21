// Checks that a synthetic question can be read in the Needs you row before answering.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {paintNeeds} = await import('../../../renderer/pages/needs-list.js');
const {jobStep} = await import('../../../renderer/next-step.js');

const longQuestion = 'Describe a system you maintained and how you identified a good reliability target. '
  + 'Explain the trade-offs and end with what you would do differently next time.';

function draw(question, actions, box = globalThis.document.createElement('div')) {
  const step = jobStep({simple: true, questions: [question], match: {missing: [{kind: 'answer', label: question}]}});
  paintNeeds(box, [{
    key: 'synthetic', title: 'Systems Engineer', company: 'Example Studio', step,
    open: () => actions.push('open'), press: () => actions.push('answer'),
  }]);
  return box;
}

test('a long named question expands and collapses without opening the row or answering', () => {
  const actions = [];
  const box = draw(longQuestion, actions);
  const toggle = box.querySelector('button[aria-expanded="false"]');
  assert.ok(toggle);
  const click = () => {
    let bubbled = true;
    const event = {stopPropagation: () => { bubbled = false; }};
    toggle.dispatch('click', event);
    if (bubbled) toggle.parentNode.dispatch('click', event);
    if (bubbled) box.querySelector('.ss-row').click();
  };
  click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(box.querySelector('.ss-row-next').textContent, `1 question: “${longQuestion}”`);
  click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(actions, []);
  box.querySelector('.ss-row-do').click();
  assert.deepEqual(actions, ['answer']);
});

test('a redraw keeps the same question open and folds a replacement', () => {
  const box = draw(longQuestion, []);
  box.querySelector('button[aria-expanded="false"]').click();
  draw(longQuestion, [], box);
  assert.ok(box.querySelector('button[aria-expanded="true"]'));
  draw(`${longQuestion} Include an example.`, [], box);
  assert.ok(box.querySelector('button[aria-expanded="false"]'));
});

test('a short question appears directly in the row', () => {
  const box = draw('Which time zone works for you?', []);
  assert.match(box.querySelector('.ss-row-next').textContent, /Which time zone works for you\?/);
  assert.equal(box.querySelector('button[aria-expanded]'), null);
});
