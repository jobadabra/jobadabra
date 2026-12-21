// The app's start waits for Chromium's network helper before anything can block it (lib/helper-ready.js): the first window stayed empty after an update (21 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keepLegacyIdentity} from '../../../lib/app-identity.js';
import {helperReady} from '../../../lib/helper-ready.js';
import {claimInstance, startWhenReady} from '../../../lib/lifecycle.js';

const settled = () => new Promise(resolve => setImmediate(resolve));
function rig(answer) {
  const calls = [], handlers = {};
  const app = {whenReady: () => Promise.resolve(), isReady: () => true, setName: () => {}, quit: () => {}, requestSingleInstanceLock: () => true, on: (name, fn) => { handlers[name] = fn; }};
  const session = {defaultSession: {clearHostResolverCache: () => { calls.push('contact'); return typeof answer === 'function' ? answer() : answer; }}};
  const safeStorage = {isEncryptionAvailable: () => true, encryptString: () => { calls.push('keychain'); return Buffer.from('x'); }};
  return {calls, handlers, app, session, safeStorage};
}

test('the network helper answers before the Keychain is touched, and the start comes after both', async () => {
  let answer; const r = rig(new Promise(resolve => { answer = resolve; }));
  let storage = null;
  const ready = helperReady({...r, later: () => 0, cancel: () => {}});
  keepLegacyIdentity({...r, ready, userDataOverride: '/tmp/none', platform: 'linux'});
  const firstCopy = claimInstance({app: r.app, started: () => !!storage, getWindow: () => null, createWindow: () => r.calls.push('window')});
  startWhenReady({app: r.app, ready, firstCopy, start: () => { storage = {}; r.calls.push('start'); }, getWindows: () => [], createWindow: () => {}});
  await settled();
  assert.deepEqual(r.calls, ['contact'], 'nothing that can block runs yet');
  r.handlers['second-instance']();
  assert.deepEqual(r.calls, ['contact'], 'a second copy opens no window before the app\'s data is open');
  answer(); await settled();
  assert.deepEqual(r.calls, ['contact', 'keychain', 'start']);
  r.handlers['second-instance']();
  assert.equal(r.calls.at(-1), 'window');
});

test('a helper that never answers, or fails, does not keep the app from starting, and the log says so', async () => {
  for (const [answer, fire, says] of [[new Promise(() => {}), true, /no answer in time/], [() => Promise.reject(new Error('gone')), false, /gone/]]) {
    const r = rig(answer), lines = []; let late;
    const ready = helperReady({...r, log: text => lines.push(text), later: fn => { late = fn; return 1; }, cancel: () => {}}).then(() => r.calls.push('start'));
    await settled();
    if (fire) { assert.deepEqual(r.calls, ['contact']); late(); }
    await ready;
    assert.deepEqual(r.calls, ['contact', 'start']);
    assert.equal(lines.length, 1); assert.match(lines[0], says);
  }
});
