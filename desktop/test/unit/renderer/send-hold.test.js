// The notice after a move that nothing is sent automatically (renderer/send-hold.js): shown with its reason, the button only where saying "I checked" ends the wait.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {backgroundStatus} from '../../../renderer/background-status.js';
import {drawSendHold, offerCommands} from '../../../renderer/send-hold.js';
import {sendHolds} from '../../../lib/background-apply-batch.js';

function page() {
  const make = () => ({children: [], listeners: {}, addEventListener(name, run) { this.listeners[name] = run; }});
  const host = {hidden: true, children: [], ownerDocument: {createElement: make}, replaceChildren(...given) { this.children = given; }};
  return {host, find: id => (id === 'send-hold-applying' ? host : null)};
}

test('one notice says each thing open with its own button, and it goes when all are said checked', async () => {
  let reasons = ['presses', 'notion'];
  const {host, find} = page(), pilot = {sendHold: async () => ({reasons}), sendHoldChecked: async what => { reasons = reasons.filter(one => one !== what); }};
  const press = async at => { host.children[at].listeners.click(); await new Promise(done => setImmediate(done)); };
  await drawSendHold(pilot, find);
  assert.deepEqual([host.hidden, host.children.length, host.children[1].textContent, host.children[3].textContent], [false, 4, 'I checked my iPhone', 'I checked Notion']);
  const first = host.children[1];
  await drawSendHold(pilot, find);
  assert.equal(host.children[1], first, 'nothing changed: the same button, so focus stays');
  await press(1);
  assert.deepEqual([host.hidden, reasons, host.children.length], [false, ['notion'], 2]);
  await press(1);
  assert.deepEqual([host.hidden, host.children.length], [true, 0]);
});

test('a held job is not shown as about to be submitted', () => {
  assert.equal(sendHolds({state: 'waiting_to_submit'}, 'notion').sendHold, 'notion');
  assert.deepEqual(sendHolds({state: 'ready_for_review'}, 'notion'), {});
});

test('⌘K offers "I checked …" only for a wait the notice shows', async () => {
  const commands = [];
  offerCommands(command => commands.push(command), () => ({}));
  const offered = () => commands.map(command => command.when());
  const show = async reasons => drawSendHold({sendHold: async () => ({reasons})}, page().find);
  await show([]);
  assert.deepEqual(offered(), [false, false]);
  await show(['moving']);
  assert.deepEqual(offered(), [false, false]);
  await show(['notion_access']);
  assert.deepEqual(offered(), [true, false]);
  await show(['presses', 'notion']);
  assert.deepEqual(offered(), [true, true]);
});

test('a held job is never labelled as about to be submitted', () => {
  const label = background => backgroundStatus({background})[0];
  assert.equal(label({state: 'waiting_to_submit'}), 'Submitting soon');
  assert.equal(label({state: 'waiting_to_submit', sendHold: 'notion'}), 'Not sending yet');
});
