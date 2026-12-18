// Text replacement selects the deepest focused shadow control without changing its value or selecting an unsafe field.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {selectForReplacement} from '../../../../extension/text-replace.js';

const control = (extra = {}) => ({
  tagName: 'INPUT', type: 'text', id: 'contact-phone', name: 'phone', value: 'existing text', selectionStart: 13, selectionEnd: 13, selected: 0,
  select() { this.selected++; this.selectionStart = 0; this.selectionEnd = this.value.length; }, ...extra,
});
const host = (activeElement, extra = {}) => ({tagName: 'CONTACT-FIELD', shadowRoot: {activeElement}, ...extra});
const pageFor = activeElement => async (fn, args) => vm.runInNewContext(`(${fn.toString()})(...args)`, {document: {activeElement}, args});

test('replacement selects all existing text in an input focused through two shadow roots', async () => {
  const input = control();
  assert.equal(await selectForReplacement(pageFor(host(host(input))), 'contact-phone'), true);
  assert.equal(input.selected, 1);
  assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 13]);
  assert.equal(input.value, 'existing text', 'selection never clears or rewrites the field');
});

test('a shadow textarea can be identified by name and selected without an expected field', async () => {
  const textarea = control({tagName: 'TEXTAREA', id: '', name: 'cover-letter'}), page = pageFor(host(textarea));
  assert.equal(await selectForReplacement(page, 'cover-letter'), true);
  assert.equal(await selectForReplacement(page), true);
  assert.equal(textarea.selected, 2);
});

test('replacement still selects a light-DOM input', async () => {
  const input = control();
  assert.equal(await selectForReplacement(pageFor(input), 'contact-phone'), true);
  assert.equal(input.selected, 1);
});

test('matching the outer host never authorizes selection of a different inner field', async () => {
  const input = control({id: 'other-field', name: 'other'});
  assert.equal(await selectForReplacement(pageFor(host(host(input), {id: 'contact-phone'})), 'contact-phone'), false);
  assert.equal(input.selected, 0);
});

test('disabled, read-only and non-text controls remain refused inside shadow roots', async () => {
  for (const extra of [{disabled: true}, {readOnly: true}, {type: 'password'}, {tagName: 'BUTTON'}]) {
    const input = control(extra);
    assert.equal(await selectForReplacement(pageFor(host(host(input))), 'contact-phone'), false);
    assert.equal(input.selected, 0);
  }
});

test('an absent focus or a shadow host without an accessible focused control is refused', async () => {
  for (const active of [null, {tagName: 'CONTACT-FIELD', shadowRoot: null}, host(null)]) {
    assert.equal(await selectForReplacement(pageFor(active)), false);
  }
});
