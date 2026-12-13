// "Confirm your e-mail" (renderer/pages/confirm-email.js): opens right after an address is saved, waits on the existing status, closes by itself; a code is entered in it. Stand-in bridge, no app.
// Why (13 Dec 2026, owner): "I've seen many users forget to confirm their email. Let's make sure after they provide us the email we show a popup waiting for them to confirm".
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const ids = {'confirm-email-dialog': 'dialog', 'confirm-email-text': 'p', 'confirm-email-field': 'div', 'confirm-email-code': 'input', 'confirm-email-wait': 'p', 'confirm-email-later': 'button', 'confirm-email-change': 'button',
  'confirm-email-again': 'button', 'confirm-email-go': 'button', 'notify-address': 'input'};
for (const [id, tag] of Object.entries(ids)) body.append(Object.assign(globalThis.document.createElement(tag), {id}));
const $ = id => globalThis.document.getElementById(id), dialog = $('confirm-email-dialog');
let open = false;
Object.defineProperty(dialog, 'open', {get: () => open});
dialog.showModal = () => { open = true; };
dialog.close = () => { open = false; dialog.dispatch('close'); };
const query = globalThis.document.querySelector.bind(globalThis.document);
let otherDialog = null;
globalThis.document.querySelector = selector => (selector === 'dialog[open]' ? otherDialog || (open ? dialog : null) : query(selector));
const ears = {};
globalThis.window.addEventListener = (name, run) => { (ears[name] ||= []).push(run); };
const sent = [];
globalThis.window.dispatchEvent = event => { sent.push(event.type); (ears[event.type] || []).forEach(run => run(event)); };
globalThis.Event ||= class { constructor(type) { this.type = type; } };
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

const NONE = {reached: true, by: ['app'], email: '', emailAt: '', confirmed: false, sending: true};
const WAITS = {...NONE, by: ['email', 'app'], email: 'me@example.com', emailAt: '2026-12-13T10:00:00Z'};
let state = NONE, calls = [], toasts = [], joined = {ok: true}, opened = 0;
globalThis.window.pilot = {state: async () => ({settings: {setupDone: true}}), notifyState: async () => state, notifyMomentShown: async moment => { calls.push(`shown:${moment}`); }, notifyResend: async () => { calls.push('resend'); return {ok: true}; },
  notifyJoinAgain: async () => { calls.push('again'); return {ok: true}; }, notifyJoin: async code => { calls.push(`join:${code}`); return joined; }};
const {shared} = await import('../../../renderer/pages/shared.js');
assert.equal(shared.state.settings.setupDone, true);
const {bindSettingToast} = await import('../../../renderer/setting-save.js');
const {setNotifyActions} = await import('../../../renderer/pages/notify-commands.js');
const {init, openConfirm} = await import('../../../renderer/pages/confirm-email.js');
bindSettingToast(toast => { toasts.push(toast); return {remove() {}}; });
setNotifyActions({open: async () => { opened++; }});
await init();
beforeEach(() => { calls = []; toasts = []; sent.length = 0; joined = {ok: true}; if (open) dialog.close(); });

test('an address saved on any screen opens it with the address; the link pressed closes it with the good news', async () => {
  state = WAITS;
  globalThis.window.dispatchEvent(new Event('notify-changed'));
  await settle();
  assert.equal(open, true);
  assert.match($('confirm-email-text').textContent, /me@example\.com/);
  assert.deepEqual([$('confirm-email-field').hidden, $('confirm-email-wait').hidden, calls], [true, false, ['shown:confirm']]);
  globalThis.window.dispatchEvent(new Event('focus'));
  await settle();
  assert.equal(open, true, 'not confirmed yet: it keeps waiting');
  state = {...WAITS, confirmed: true};
  globalThis.window.dispatchEvent(new Event('focus'));
  await settle();
  assert.equal(open, false);
  assert.match(toasts.at(-1).title, /confirmed/i);
  assert.ok(sent.includes('notify-changed') && sent.includes('notify-refresh'), 'the pending row and the Notifications card read it again');
});

test('another switch saved with the same address does not open it again; a new address does', async () => {
  state = {...WAITS, emailAt: '2026-12-13T11:00:00Z', email: 'two@example.com'};
  globalThis.window.dispatchEvent(new Event('notify-changed'));
  await settle();
  assert.equal(open, true, 'positive control: a new address');
  $('confirm-email-later').click();
  assert.equal(open, false);
  globalThis.window.dispatchEvent(new Event('notify-changed'));
  await settle();
  assert.equal(open, false);
});

test('send again says so in a pop-up; Change address leads to the field', async () => {
  state = WAITS;
  assert.equal(await openConfirm(WAITS), true);
  $('confirm-email-again').click();
  await settle();
  assert.ok(calls.includes('resend'));
  assert.equal(toasts.at(-1).tone, 'good');
  $('confirm-email-change').click();
  await settle();
  assert.deepEqual([open, opened], [false, 1]);
});

test('an address another install uses: the code is entered here; a wrong one says why and the pop-up stays', async () => {
  const code = {...NONE, join: 'me@example.com'};
  await openConfirm(code, {counted: false});
  assert.deepEqual([$('confirm-email-field').hidden, $('confirm-email-wait').hidden, calls], [false, true, []], 'the person opened it: not one of the reminders');
  $('confirm-email-code').value = '123456';
  joined = {ok: false, error: 'That code is not right.'};
  $('confirm-email-go').click();
  await settle();
  assert.deepEqual([open, toasts.at(-1).body], [true, 'That code is not right.']);
  joined = {ok: true};
  state = {...WAITS, confirmed: true};   // the code proved the inbox
  $('confirm-email-go').click();
  await settle();
  assert.deepEqual([open, calls.at(-1)], [false, 'join:123456']);
});

test('never over another dialog; nothing to confirm (confirmed, unsubscribed, offline) opens nothing', async () => {
  otherDialog = {};
  assert.equal(await openConfirm(WAITS), false, 'it tries again later');
  otherDialog = null;
  for (const quiet of [{...WAITS, confirmed: true}, {...WAITS, serviceOff: true}, {...WAITS, reached: false}, NONE]) assert.deepEqual([await openConfirm(quiet), open], [true, false]);
});
