// Settings → Automation → Schedules draws Find jobs' e-mail switch in the "E-mail me" cell (pages/mail-switches.js drawSlots, owner 8 Nov 2026: V1): the column exists only while a mail row is shown, the cell is never hidden (a hidden cell leaves the grid), and a refused save says so under the table.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const make = (tag, props = {}) => Object.assign(globalThis.document.createElement(tag), props);
const panel = make('div', {id: 'setting-schedule'}), head = make('div', {className: 'is-head'}), headCell = make('span', {className: 'mail-cell', textContent: 'E-mail me'});
const cell = make('span', {className: 'mail-cell'});
cell.dataset.mailSlot = 'app-matches';
head.append(headCell); panel.append(head, cell); body.append(panel);

const rows = () => ({ok: true, mode: 'always', from: 'always', where: 'From Always on: on schedule, even with your Mac off.', applyWhere: 'From your Mac', rows: [{id: 'app-matches', name: 'New matches', when: 'a search finds new jobs', on: true, from: 'always', where: 'From Always on: on schedule, even with your Mac off.'}]});
const state = {read: async () => rows(), set: async () => ({ok: true})};
globalThis.window.pilot = {state: async () => ({}), mailChoices: () => state.read(), mailChoiceSet: (...args) => state.set(...args)};
const {bindSettingToast} = await import('../../../renderer/setting-save.js');
const {bindMailSwitches, showMailSwitches} = await import('../../../renderer/pages/mail-switches.js');

test('a mail row draws one plain switch in the cell, the column turns on, and the sentence is its tooltip, not a line', async () => {
  await showMailSwitches();
  assert.equal(panel.classList.contains('has-mail'), true);
  assert.equal(cell.hidden, false, 'a hidden cell would leave the grid and shift Status left');
  const track = cell.children[0];
  assert.equal(track.tagName, 'SPAN', 'a span: the global label margin would push a label-switch off the row centre');
  assert.match(track.title, /When a search finds new jobs\. From Always on/);
  assert.equal(track.children[0].checked, true);
});

test('hidden mail switches take the column away: no has-mail, an empty cell', async () => {
  state.read = async () => ({ok: true, hidden: true, rows: []});
  await showMailSwitches();
  assert.equal(panel.classList.contains('has-mail'), false);
  assert.equal(cell.children.length, 0);
  state.read = async () => rows();
});

// Why (13 Dec 2026, owner): "'Add your e-mail address first.' … must offer the field or a link to it, never a dead end" · "I don't like this in-line messages.. Use toast notifications instead".
test('a refused save puts the switch back and says why in one pop-up, whose click goes to the field the person fills in', async () => {
  const toasts = [], opened = [], field = make('input', {id: 'notify-address'}), code = make('input', {id: 'notify-code'}), join = make('div', {id: 'notify-join', hidden: true});
  let focused = '';
  field.focus = () => { focused = 'address'; }; code.focus = () => { focused = 'code'; };
  body.append(field, join, code);
  globalThis.window.addEventListener ||= () => {};
  globalThis.window.dispatchEvent ||= () => {};
  bindSettingToast(toast => { toasts.push(toast); return {remove() {}}; });
  bindMailSwitches(card => opened.push(card));
  await showMailSwitches();
  const press = async answer => { state.set = async () => answer; cell.children[0].children[0].dispatch('change'); await new Promise(resolve => setTimeout(resolve, 20)); return toasts.at(-1); };
  const noAddress = await press({ok: false, error: 'Add your e-mail address first.', need: 'address'});
  assert.equal(cell.children[0].children[0].checked, true, 'back where it was');
  assert.equal(cell.children.length, 2, 'the cell holds the switch and its label, no words');
  assert.deepEqual([noAddress.title, noAddress.body, noAddress.action.label, noAddress.tone], ['Not saved', 'Add your e-mail address first.', 'Add your address', 'warn']);
  noAddress.action.run();
  assert.deepEqual([opened, focused], [['notify'], 'address']);
  const sent = await press({ok: false, error: 'We sent it a 6-digit code.', join: 'me@example.com'});
  join.hidden = false;
  sent.action.run();
  assert.deepEqual([sent.action.label, focused], ['Enter the code', 'code']);
  assert.equal((await press({ok: false, error: 'Could not save it just now.'})).action, null, 'nothing to fill in: the reason only');
  await press({ok: true});
  assert.equal(toasts.at(-1).title, 'Saved ✓');
});

test('a form kept open on our server: the row says the e-mail comes at once, and asks to confirm the address first, only while it is on', async () => {
  const {switchRow} = await import('../../../renderer/pages/mail-switches.js');
  const row = {id: 'app-needs-you', name: 'An application needs you', when: 'an application waits', on: true, phone: true, confirm: true};
  assert.match(switchRow(row, '').textContent, /kept open on our server, you get an e-mail at once.*first confirm your e-mail with the link we sent you.*Send it again/);
  assert.doesNotMatch(switchRow({...row, confirm: undefined}, '').textContent, /confirm your e-mail|Send it again/);
  for (const other of [{...row, on: false}, {...row, phone: undefined}]) assert.doesNotMatch(switchRow(other, '').textContent, /our server|confirm your e-mail/);
});
