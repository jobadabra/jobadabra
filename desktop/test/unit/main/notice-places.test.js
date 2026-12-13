// One notice, one place (lib/app-notify.js notify; owner, 13 Dec 2026): a toast with the app in front, a system notification behind another app, never both; what needs the person stays, or is a pop-up with the action.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAppNotify} from '../../../lib/app-notify.js';
import {linkedinTell} from '../../../lib/linkedin-notice.js';

function world(focused) {
  const native = [], sent = [], popups = [], clicks = [];
  class Notification {
    static isSupported() { return true; }
    constructor(options) { this.options = options; native.push(this); this.on = (name, fn) => { if (name === 'show') fn(); if (name === 'click') clicks.push(fn); }; }
    show() {}
  }
  const showPopup = options => { const one = {options, closed: false}; one.answer = new Promise(resolve => { one.press = resolve; }); one.close = () => { one.closed = true; }; popups.push(one); return one; };
  const app = createAppNotify({DEMO: false, Notification, app: {}, targets: {clean: x => x}, getStorage: () => null, toWindow: (...args) => sent.push(args), showPopup,
    getWindow: () => ({isFocused: () => focused, show() {}, focus() {}})});
  return {...app, native, sent, popups, clicks};
}

test('the app in front: a toast and no system notification; behind another app: the notification and no toast', () => {
  const front = world(true), behind = world(false);
  for (const w of [front, behind]) w.notify('CV ready', 'Cedar Labs', {view: 'jobs', job: 'a'}, 'good');
  assert.deepEqual([front.native.length, front.sent.map(([name, toast]) => [name, toast.title, toast.notice, toast.stay])], [0, [['toast', 'CV ready', true, false]]]);
  assert.deepEqual([behind.native.map(one => one.options.title), behind.sent], [['CV ready'], []]);
});

test('what failed or needs the person stays; good news goes by itself, unless it is asked to stay', () => {
  const w = world(true);
  for (const tone of ['good', 'info', 'warn', 'bad']) w.notify('x', 'y', {view: 'jobs'}, tone);
  w.notify('Ready to send', 'y', {view: 'actions'}, 'good', {stay: true});
  assert.deepEqual(w.sent.map(([, toast]) => toast.stay), [false, false, true, true, true]);
});

test('an interview reminder is a system notification in front too', () => {
  const w = world(true);
  w.notify('Interview in 10 minutes', 'Cedar Labs', () => {}, 'info', {system: true});
  assert.deepEqual([w.native.length, w.sent.length], [1, 0]);
});

test('a pop-up: alone in front; behind another app with the notification, waiting in the window; its button runs the action once', async () => {
  let ran = 0;
  const popup = {yes: 'Show me', no: 'Later', run: () => { ran++; }, atOnce: true};
  const front = world(true);
  front.notify('Waiting', 'Press Allow', null, 'warn', {popup});
  assert.deepEqual([front.native.length, front.sent.length, front.popups[0].options.buttons], [0, 0, ['Show me', 'Later']]);
  front.popups[0].press(0); await front.popups[0].answer; assert.equal(ran, 1);
  const behind = world(false);
  const notice = behind.notify('Waiting', 'Press Allow', null, 'warn', {popup});
  assert.deepEqual([behind.native.length, behind.sent.length, behind.popups.length], [1, 0, 1]);
  behind.clicks[0](); assert.deepEqual([ran, behind.popups[0].closed], [2, true], 'the notification\'s click is the same yes');
  notice.close();
  const later = world(true); later.notify('Waiting', '', null, 'warn', {popup}); later.popups[0].press(1); await later.popups[0].answer; assert.equal(ran, 2, 'Later does nothing');
});

test('a lost LinkedIn sign-in is a pop-up that opens the sign-in; a LinkedIn check keeps its own words', () => {
  for (const [why, text] of [['signed-out', /paused until you sign in/], ['check', /check/]]) {
    const given = [], mine = {linkedinJobs: {on: true}};
    linkedinTell({storage: {settings: () => mine, saveSettings: patch => Object.assign(mine, patch), secret: () => ''}, notify: (...args) => given.push(args), now: () => Date.UTC(2026, 11, 13)})({event: 'needs-you', why});
    assert.equal(given.length, 1, why);
    assert.equal(given[0][4].popup.then, 'linkedin-renew');
    assert.match(given[0][4].popup.text, text);
  }
});
