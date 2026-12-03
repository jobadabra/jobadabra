// Focus → Suggestions asks for an address in a popup, never in the row (owner, 3 Dec 2026: "It's too scattered. The input should be in a popup."):
// the row's button opens renderer/suggestion-ask.js's dialog, and nothing is sent until the person presses the dialog's own button.
/* global document */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

function mountDialog() {
  const body = install();
  const dialog = document.createElement('dialog');
  dialog.id = 'suggestion-ask-dialog';
  dialog.open = false;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  for (const [tag, id] of [['h2', 'suggestion-ask-title'], ['p', 'suggestion-ask-text'], ['div', 'suggestion-ask-body'], ['button', 'suggestion-ask-later'], ['button', 'suggestion-ask-go']]) {
    const node = document.createElement(tag); node.id = id; dialog.append(node);
  }
  body.append(dialog);
  return dialog;
}

test('the row button opens the popup with the question, the field and its note; sending waits for the popup\'s own button', async () => {
  const dialog = mountDialog();
  const {openAsk} = await import('../../../renderer/suggestion-ask.js');
  const {emailField} = await import('../../../renderer/hosted-step-parts.js');
  const calls = [], done = [];
  openAsk({title: 'Get a message when something needs you', text: 'One line', go: 'Send me the link', draft: {},
    field: () => emailField('ask-test-email', 'Where should we tell you?', 'We e-mail you a link to confirm it.'),
    turnOn: async given => { calls.push(given); return {ok: true}; }, onSuccess: sentTo => done.push(sentTo)});
  assert.equal(dialog.open, true);
  assert.equal(document.getElementById('suggestion-ask-title').textContent, 'Get a message when something needs you');
  const go = document.getElementById('suggestion-ask-go'), input = dialog.querySelector('input');
  assert.equal(go.textContent, 'Send me the link');
  assert.match(document.getElementById('suggestion-ask-body').textContent, /Where should we tell you\?.*confirm it/);
  assert.equal(go.disabled, true, 'no valid address yet');
  assert.equal(calls.length, 0, 'opening the popup sends nothing');
  input.value = 'alex@example.com'; input.dispatch('input');
  assert.equal(go.disabled, false);
  await go.onclick();
  assert.deepEqual(calls, [{email: 'alex@example.com'}]);
  assert.deepEqual(done, ['alex@example.com']);
  assert.equal(dialog.open, false, 'a success closes the popup');
});

test('a refusal stays in the popup for a retry; Cancel closes it without sending', async () => {
  const dialog = mountDialog();
  const {openAsk} = await import('../../../renderer/suggestion-ask.js');
  const {emailField} = await import('../../../renderer/hosted-step-parts.js');
  const calls = [];
  openAsk({title: 'T', text: '', go: 'Turn on Always on', draft: {}, field: () => emailField('ask-test-2'),
    turnOn: async given => { calls.push(given); return {ok: false, error: 'Always on is not available just now.'}; }, onSuccess: () => assert.fail('refused')});
  const input = dialog.querySelector('input');
  input.value = 'alex@example.com'; input.dispatch('input');
  await document.getElementById('suggestion-ask-go').onclick();
  assert.equal(dialog.open, true);
  assert.match(dialog.textContent, /not available just now/);
  document.getElementById('suggestion-ask-later').onclick();
  assert.equal(dialog.open, false);
  assert.equal(calls.length, 1);
});

test('the Suggestions row draws no input field: the e-mail asks live only in the popup', async () => {
  const {readFile} = await import('node:fs/promises');
  const source = await readFile(new URL('../../../renderer/pages/focus-suggestions.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /emailField\('focus-(notify|hosted)-email'/, 'the row builds no e-mail field of its own');
  assert.match(source, /openAsk\(/);
});

test('a reopened popup keeps the typed address but not the last refusal; Cancel and Escape wait while a send is in flight', async () => {
  const dialog = mountDialog();
  const {openAsk} = await import('../../../renderer/suggestion-ask.js');
  const {emailField} = await import('../../../renderer/hosted-step-parts.js');
  const draft = {};
  let reply = {ok: false, error: 'Always on is not available just now.'}, release;
  const open = () => openAsk({title: 'T', go: 'Go', draft, field: () => emailField('ask-test-3'), turnOn: () => reply, onSuccess: () => {}});
  open();
  let input = dialog.querySelector('input');
  input.value = 'alex@example.com'; input.dispatch('input');
  await document.getElementById('suggestion-ask-go').onclick();
  document.getElementById('suggestion-ask-later').onclick();
  open();
  assert.equal(dialog.querySelector('input').value, 'alex@example.com');
  assert.doesNotMatch(dialog.textContent, /not available/, 'the old refusal is not shown again');
  reply = new Promise(resolve => { release = resolve; });
  const sending = document.getElementById('suggestion-ask-go').onclick();
  document.getElementById('suggestion-ask-later').onclick();
  assert.equal(dialog.open, true, 'Cancel waits for the answer');
  let prevented = false;
  dialog.oncancel({preventDefault: () => { prevented = true; }});
  assert.equal(prevented, true, 'Escape waits too');
  release({ok: true});
  await sending;
  assert.equal(dialog.open, false);
});
