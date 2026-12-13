// ⌘K for the notification offer (every new action is in the palette; spec docs/superpowers/specs/2026-11-02-notify-moments-design.md): the commands exist only while the card would be drawn.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {addNotifyCommands, setNotifyActions, setNotifyState} from '../../../renderer/pages/notify-commands.js';

const base = {reached: true, by: ['app'], telegram: false, email: '', confirmed: false, serviceOff: false, unconfirmedStopped: false, sending: true};
const labelsFor = state => { setNotifyState(state); const labels = []; addNotifyCommands((group, label) => labels.push(label)); return labels; };

test('no channel: one command to set it up; an address waiting for its link: also Resend; a working channel or an unread state: none', () => {
  assert.deepEqual(labelsFor(base), ['Get a message when something needs you']);
  assert.deepEqual(labelsFor({...base, by: ['email', 'app'], email: 'me@example.com'}), ['Confirm your e-mail', 'Get a message when something needs you', 'Resend the confirmation e-mail']);
  assert.deepEqual(labelsFor({...base, by: ['email', 'app'], email: 'me@example.com', confirmed: true}), []);
  assert.deepEqual(labelsFor(null), []);
  assert.deepEqual(labelsFor({...base, reached: false}), []);
});

test('an address waiting for its e-mailed code: Send a new code runs the code\'s own action; gone when none is awaited', () => {
  const ran = [], rows = [];
  setNotifyActions({open: () => ran.push('open'), resend: () => ran.push('resend'), code: () => ran.push('code')});
  setNotifyState({...base, join: 'me@example.com'});
  addNotifyCommands((group, label, hint, words, run) => rows.push({label, hint, run}));
  const row = rows.find(entry => entry.label === 'Send a new code');
  assert.match(row.hint, /me@example\.com/);
  row.run();
  assert.deepEqual(ran, ['code']);
  assert.ok(!labelsFor({...base, join: ''}).includes('Send a new code'));
});
