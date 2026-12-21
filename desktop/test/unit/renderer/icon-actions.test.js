// The drawer's icon row offers nothing twice (owner, 21 Dec 2026: the icons as pictured, "I approve all three": no View job, no icon that repeats a main button).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async () => (name === 'state' ? {settings: {}, secrets: {}} : null)});
const {notShown} = await import('../../../renderer/pages/icon-actions.js');
const entry = label => ({label});
const said = (entries, shown) => notShown(entries, shown).map(one => one.label || one);

test('what the drawer already offers is left out, and no line is left at an end or beside another', () => {
  const all = [entry('View job'), '-', entry('I submitted it'), '-', entry('Cancel application'), entry('Dismiss job')];
  assert.deepEqual(said(all, ['View job']), ['I submitted it', '-', 'Cancel application', 'Dismiss job']);
  assert.deepEqual(said(all, ['View job', 'I submitted it']), ['Cancel application', 'Dismiss job']);
  assert.deepEqual(said([entry('Check match'), '-', entry('I submitted it'), '-', entry('Dismiss job')], ['I submitted it']), ['Check match', '-', 'Dismiss job']);
  assert.deepEqual(said([entry('View job'), '-', entry('I submitted it')], ['View job', 'I submitted it']), []);
});
