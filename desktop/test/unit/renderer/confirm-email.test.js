// "Confirm your e-mail" (renderer/pages/confirm-email.js): opens right after an address is saved, waits on the existing status, closes by itself; a code is entered in it. Stand-in bridge, no app.
// Why (13 Dec 2026, owner): "I've seen many users forget to confirm their email. Let's make sure after they provide us the email we show a popup waiting for them to confirm".
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

const body = install();
const ids = {'confirm-email-dialog': 'dialog', 'confirm-email-text': 'p', 'confirm-email-field': 'div', 'confirm-email-code': 'input', 'confirm-email-wait': 'p', 'confirm-email-later': 'button', 'confirm-email-change': 'button',
  'confirm-email-again': 'button', 'confirm-email-go': 'button', 'confirm-email-title': 'h2', 'confirm-email-others': 'div', 'confirm-email-stop': 'button', 'confirm-email-both': 'button', 'notify-address': 'input'};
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
  notifyJoinAgain: async () => { calls.push('again'); return {ok: true}; }, notifyJoin: async (code, {stop} = {}) => { calls.push(stop ? `join:${code}:${stop.join('+') || 'both'}` : `join:${code}`); return stop ? {ok: true} : joined; }};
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

// Why (13 Dec 2026, owner): "Look, we detected one more profile with this address. Choose: Unsubscribe from the first, use both" · "unsubscribing from the previous email should be secure."
const OTHER = {id: 'aa', profile: 'Alex Example · SRE · Geneva', computer: 'Alex\'s MacBook', lastSeen: '2026-12-11T10:00:00Z'};
async function askedWith(installs, full = false) {
  state = {...NONE, join: 'me@example.com'};
  await openConfirm(state, {counted: false});
  $('confirm-email-code').value = '123456';
  joined = {ok: false, error: '', choose: {full, installs}};
  $('confirm-email-go').click();
  await settle();
  state = {...WAITS, confirmed: true};
}

test('after a right code another profile is named; each choice sends the code again', async () => {
  for (const [button, sentWith] of [['both', 'join:123456:both'], ['stop', 'join:123456:aa']]) {
    await askedWith([OTHER]);
    assert.equal(open, true, 'nothing is decided for the person');
    assert.match($('confirm-email-others').textContent, /Alex Example · SRE · Geneva.*MacBook/);
    assert.deepEqual([$('confirm-email-go').hidden, $('confirm-email-both').hidden, $('confirm-email-stop').hidden, toasts.length], [true, false, false, 0]);
    $(`confirm-email-${button}`).click();
    await settle();
    assert.deepEqual([open, calls.at(-1)], [false, sentWith]);
    toasts = [];
  }
});

test('a full address offers no "use all"; the person ticks which ones stop', async () => {
  await askedWith([OTHER, {...OTHER, id: 'bb'}, {id: 'cc', profile: '', computer: '', lastSeen: ''}], true);
  const boxes = $('confirm-email-others').querySelectorAll('input');
  assert.deepEqual([boxes.length, $('confirm-email-both').hidden, $('confirm-email-stop').disabled], [3, true, true]);
  assert.match($('confirm-email-others').textContent, /Another Jobadabra profile/, 'one that never said its name');
  boxes[1].checked = true; boxes[1].dispatch('change');
  assert.equal($('confirm-email-stop').disabled, false);
  $('confirm-email-stop').click();
  await settle();
  assert.equal(calls.at(-1), 'join:123456:bb');
});

test('a code entered in Settings → Notifications brings the same question here', async () => {
  state = {...NONE, join: 'me@example.com'};
  globalThis.window.dispatchEvent(Object.assign(new Event('confirm-email-choose'), {detail: {code: '654321', choose: {full: false, installs: [OTHER]}}}));
  await settle();
  assert.equal(open, true);
  state = {...WAITS, confirmed: true};
  $('confirm-email-both').click();
  await settle();
  assert.equal(calls.at(-1), 'join:654321:both');
});
