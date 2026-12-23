// Guard: safety — a plain quit lets unfinished applications continue at the next start; "Stop all and quit" is the person's Stop: nothing of it comes back, is filled or is sent (owner, 19 Dec 2026: "Yes, ship it (Recommended)").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {installQuitHandling} from '../../../lib/lifecycle.js';
import {stopBeforeQuit} from '../../../lib/stop-before-quit.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {tellContinuing} from '../../../lib/background-continue-notice.js';

const url = 'https://jobs.example.test/role', config = {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'k1', auto: {waitMin: 0}};
const final = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};

/** A Full automation form being filled, and the app's quit answered with `answer` in the pop-up or `native` in the system box. `write`: whether the Stop reaches the store before the app is gone. */
async function quitWith({answer = null, native = null, write = true}) {
  const app = {id: 'a1', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], order = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events;
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    return null;
  };
  const make = () => createBackgroundApplyStore({}, {call, uuid: () => 'attempt'});
  const store = make();
  await store.queue(url, 's1', 'auto', config); await store.claim(url, 's1', 'old');
  const item = {id: 's1', kind: 'form', url, company: 'Acme', background: {mode: 'auto', state: 'filling'}};
  const list = {list: () => [item], noteStopped: (_id, source) => { if (item.stuck === 'stopped') return false; Object.assign(item, {stuck: 'stopped', stopSource: source}); return true; }};
  const background = () => ({stopMany: ids => (write ? Promise.all(ids.map(id => store.handoff(url, id, 'old', 'stopped', undefined, item.stopSource))) : new Promise(() => {}))});
  let onAnswer, asked = 0;
  const done = new Promise(resolve => {
    const before = installQuitHandling({app: {on() {}, quit: () => { order.push('quit'); resolve(); }}, platform: 'darwin', state: () => ({storage: {settings: () => ({}), saveSettings() {}}, window: {show() {}, isDestroyed: () => false}}),
      pipeline: {running: () => null, queued: () => [], taskName: kind => kind, freezeQueue() {}, stopRunning: async () => {}, hasChildren: () => false}, terminals: {running: () => [], list: () => [item], label: () => 'Acme', shutdown() {}},
      shouldAskOnQuit: () => false, showDialog: () => native, icon: () => ({}), getWindows: () => [{}], toWindow() {}, notify() {}, cloudQuit: {goingOn: () => [], serversTake: async () => false},
      popup: {open: () => false, ask: (_rows, fn) => { if (!answer) return false; onAnswer = fn; return true; }},
      stopApplications: storage => stopBeforeQuit(storage, {list, ask: () => { asked++; }, background, ms: 20}).then(() => order.push('stopped'))});
    before({preventDefault() {}});
    onAnswer?.(answer);
  });
  await done;
  const next = make(), state = await next.interrupted(url, 's1', {quit: true, ...(item.stuck === 'stopped' ? {wasStopped: true} : {})});
  return {item, order, asked, next, state: state || await next.read(url)};
}

test('Quit anyway: the application continues at the next start in its own mode', async () => {
  const {item, order, state, next} = await quitWith({answer: 'quit'});
  assert.deepEqual([order, item.stuck, state.state, state.mode, state.autoConfirmedAt], [['quit'], undefined, 'queued', 'auto', 'k1']);
  assert.equal((await next.claim(url, 's1', 'new')).ok, true);
});

test('Stop all and quit, and the system box\'s Stop and quit: never reopened, never sent, also when the store had no time to write it', async t => {
  for (const [name, given] of [['the pop-up', {answer: 'stop'}], ['the system box', {native: 1}], ['the app gone before the store wrote', {answer: 'stop', write: false}]]) await t.test(name, async () => {
    const {item, order, asked, state, next} = await quitWith(given);
    assert.deepEqual([order, asked], [['stopped', 'quit'], 1], 'recorded before the app closes, and every browser is asked');
    assert.deepEqual([item.stuck, item.stopSource], ['stopped', 'user']);
    assert.deepEqual([state.state, state.reason], ['needs_user_handoff', 'stopped']);
    assert.equal((await next.claim(url, 's1', 'new')).ok, false);
    await next.ready(url, 's1', 'new', final);
    assert.equal((await next.reserve(url, 's1', 'new', final, config)).submit, false);
    assert.equal((await next.interrupted(url, 's1', {quit: true}))?.state, undefined, 'nor at any later start');
  });
});

test('the next start says how many continue, with the app\'s Stop on it, and nothing when none does', () => {
  const sent = [];
  assert.equal(tellContinuing(0, (...args) => sent.push(args)), false);
  assert.equal(tellContinuing(4, (...args) => sent.push(args)), true);
  assert.deepEqual([sent.length, sent[0][0], sent[0][1].title, sent[0][1].stopAll], [1, 'toast', 'Continuing 4 applications', true]);
});
