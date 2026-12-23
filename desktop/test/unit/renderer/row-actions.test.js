// A row's buttons (renderer/row-actions.js): one keeps its words in orange, the others become icons that still say their words.
// Why (owner, 23 Dec 2026): "when we have more than 2+ buttons, let's use icons. Only one button can have text, which is the most important/used/standard one".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {oneWorded, withGlyph} = await import('../../../renderer/row-actions.js');
const {el} = await import('../../../renderer/components.js');
const row = (...buttons) => { const box = el('div'); box.append(...buttons); return box; };
const button = (words, glyph) => { const node = el('button', 'secondary', words); return glyph ? withGlyph(node, glyph) : node; };
const drawn = box => box.querySelectorAll('button').map(node => [node.textContent, node.getAttribute('aria-label') || '', node.classList.contains('is-signal')]);

test('the first action keeps its words, in orange; the others are icons with a tooltip and a name', () => {
  const box = row(button('Fill it in'), button('Change…', 'edit'), button('Review in form'));
  oneWorded(box);
  assert.deepEqual(drawn(box), [['Fill it in', '', true], ['', 'Change…', false], ['', 'Review in form', false]]);
  assert.deepEqual(box.querySelectorAll('button').slice(1).map(node => node.title), ['Change…', 'Review in form']);
});

test('a marked main action comes first; one button alone keeps its words', () => {
  const main = button('Prepare'); main.dataset.main = '1';
  const box = row(button('Open email'), main);
  oneWorded(box);
  assert.deepEqual(drawn(box).map(([words, name]) => words || name), ['Prepare', 'Open email']);
  const alone = row(button('Review'));
  oneWorded(alone);
  assert.deepEqual(drawn(alone), [['Review', '', true]]);
});

test('two equal answers to one question keep their words, neither in orange', () => {
  const box = row(button('Yes'), button('No'));
  oneWorded(box, {equal: true});
  assert.deepEqual(drawn(box), [['Yes', '', false], ['No', '', false]]);
});
