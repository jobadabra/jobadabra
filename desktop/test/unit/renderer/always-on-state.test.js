// Settings → Automation, one Always on state (pages/always-on-state.js; 13 Dec 2026, seen in the staging app): every change is read again, and the parts draw on one event. Run mode's rule.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {window} = globalThis, bus = new EventTarget();   // tiny-dom's window has no events of its own
for (const name of ['addEventListener', 'dispatchEvent']) window[name] = bus[name].bind(bus);
let hosted, arrived;
const pilot = {hostedState: async () => ({...hosted}), notifyState: async () => ({confirmed: true}), onHostedArrived: hear => { arrived = hear; }};
window.pilot = new Proxy(pilot, {get: (known, name) => known[name] || (async () => ({}))});
const {shared} = await import('../../../renderer/pages/shared.js');
const {READ, followAlwaysOn, readAlwaysOn} = await import('../../../renderer/pages/always-on-state.js');
const {runModePress, runningNow} = await import('../../../renderer/always-on-choice-words.js');
const told = () => new Promise(resolve => window.addEventListener(READ, resolve, {once: true}));
followAlwaysOn();

beforeEach(() => { hosted = {on: false, shared: ''}; shared.hosted = null; });

test('the address saved in Notifications, a turn on from any pop-up and main\'s own word each read the state again', async () => {
  for (const [what, change] of [['notify-changed'], ['hosted-changed'], ['always-on-turned-on'], ['main', () => arrived({added: 0})]].map(([name, go]) => [name, go || (() => window.dispatchEvent(new Event(name)))])) {
    hosted = {on: false, shared: `${what}@example.com`};
    const heard = told();
    change();
    await heard;
    assert.equal(shared.hosted.shared, `${what}@example.com`, what);
  }
  assert.deepEqual(shared.hostedMail, {confirmed: true});
});

test('an older answer that lands late never replaces a newer one, and its caller waits for the newer', async () => {
  let land;
  pilot.hostedState = () => new Promise(resolve => { land = resolve; });
  const first = readAlwaysOn();
  pilot.hostedState = async () => ({...hosted});
  hosted = {on: true};
  await readAlwaysOn();
  land({on: false});
  await first;
  assert.equal(shared.hosted.on, true);
});

test('Run mode follows our servers and GitHub alike; a press opens our servers\' card, and only GitHub is turned off by it', () => {
  const now = (on, repo = '') => runningNow({hosted: {on}, state: {settings: {cloud: {repo}}}});
  assert.deepEqual([now(false), now(true), now(false, 'me/jobs'), now(true, 'me/jobs'), runningNow()], [null, 'ours', 'own', 'both', null]);
  assert.equal(runModePress('cloud', null), 'ours');
  for (const way of ['ours', 'own', 'both']) assert.equal(runModePress('cloud', way), '', 'already on');
  assert.equal(runModePress('local', null), '', 'already off');
  assert.equal(runModePress('local', 'own'), 'off');
  assert.equal(runModePress('local', 'ours'), 'ours', 'turning our servers off deletes what they hold: the card\'s own button');
  assert.equal(runModePress('local', 'both'), 'ours');
});
