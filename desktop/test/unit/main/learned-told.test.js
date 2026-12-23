// "Learned 3 new things": one message when a batch or an application ends or pauses (owner's picture, 23 Dec 2026, "Yes, build it"), never per answer, never for nothing.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLearnedTold} from '../../../lib/learned-told.js';
import {setLocale, SUPPORTED_LOCALES} from '../../../i18n/index.js';

function rig() {
  const said = [], waits = [], state = {busy: false};
  const told = createLearnedTold({tell: (...args) => said.push(args), busy: () => state.busy, set: fn => { waits.push(fn); }});
  return {said, state, told, pass: () => waits.splice(0).forEach(fn => fn())};
}

test('three things learned in a batch are told once, only when nothing is at work any more', () => {
  setLocale('en');
  const {said, state, told, pass} = rig();
  state.busy = true;
  told.add(1); told.add(2);
  pass(); pass();
  assert.equal(said.length, 0, 'the batch still fills');
  state.busy = false;
  pass();
  assert.deepEqual(said.map(([title, , step]) => [title, step]), [['Learned 3 new things', 'See']]);
  pass();
  assert.equal(said.length, 1, 'told once');
});

test('something learned meanwhile starts the quiet time again; nothing learned says nothing', () => {
  const {said, told, pass} = rig();
  told.add(0); told.add(undefined);
  pass();
  assert.equal(said.length, 0);
  told.add(1); pass();
  told.add(1); pass();
  assert.equal(said.length, 2, 'two applications, two messages');
});

test('every language says the number', () => {
  for (const locale of SUPPORTED_LOCALES) for (const count of [1, 2, 5, 20]) {
    setLocale(locale);
    const {said, told, pass} = rig();
    told.add(count); pass();
    assert.ok(said[0][0].includes(String(count)), locale);
    assert.ok(said[0][1] && said[0][2], locale);
  }
  setLocale('en');
});
