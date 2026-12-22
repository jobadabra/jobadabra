// Owner, 0.9.93 live, via coordinator 27: no toast for the application whose drawer is open; and how to allow notifications is said once, not in every toast.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {seenInDrawer} from '../../../renderer/toast-seen.js';
import {createAppNotify} from '../../../lib/app-notify.js';
import * as targets from '../../../renderer/targets.js';

test('the open drawer\'s own application gets no toast; another one, or a closed drawer, does', () => {
  const place = {view: 'sessions', session: 'a1'};
  assert.equal(seenInDrawer(place, {open: 'a1', shown: true}), true);
  assert.equal(seenInDrawer(place, {open: 'b2', shown: true}), false);
  assert.equal(seenInDrawer(place, {open: 'a1', shown: false}), false);
  assert.equal(seenInDrawer({view: 'jobs'}, {open: 'a1', shown: true}), false);
  assert.equal(seenInDrawer(null, {open: null, shown: true}), false);
});

test('how to allow notifications is said once ever: not in the next notice, nor after a restart', () => {
  let kept = {};
  const storage = {settings: () => kept, saveSettings: patch => { kept = {...kept, ...patch}; }, secret: () => '', path: () => '/nonexistent'};
  class Refused {
    static isSupported() { return true; }
    constructor() { this.heard = {}; }
    on(event, fn) { this.heard[event] = fn; }
    show() { this.heard.failed('refused'); }
  }
  const sent = [];
  const start = () => createAppNotify({DEMO: true, Notification: Refused, app: {isPackaged: true}, getStorage: () => storage, targets, toWindow: (channel, value) => { if (channel === 'toast') sent.push(value); }, showPopup: null, getWindow: () => null});
  start().notify('Harbor Labs: ready to send', '', null, 'warn', {step: 'Review'});
  start().notify('Northwind: 2 questions left', '');   // the app started again
  assert.deepEqual(sent.map(toast => toast.hint), [true, false]);
  assert.deepEqual(sent[0].action, {label: 'Review'});
});
