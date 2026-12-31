// What a search cut off by a stopped AI is owed (lib/ai-owed.js): the scores are made once the AI is back, after a quit too, and never in a loop.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_TRIES, owedNow, settleOwed, watchOwed} from '../../../lib/ai-owed.js';
import {PAUSE_HOLD_MS} from '../../../lib/ai-paused.js';

const store = (settings = {}) => ({settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }});
const cut = {ok: true, ai: {engine: 'cli', answered: 0, stopped: 'signedOut'}}, finished = {ok: true, ai: {engine: 'cli', answered: 4, stopped: ''}};
const paused = at => ({engine: 'cli', reason: 'limit', at: new Date(at).toISOString()});

test('a run the AI cut off is owed its scores; a finished one and one the person stopped owe nothing', () => {
  const storage = store();
  settleOwed(storage, cut, {max: 57, send: true});
  assert.deepEqual(storage.settings().aiOwed, {max: 57, send: true, tries: 0, expired: false});
  settleOwed(storage, {ok: false}, {max: 40});
  assert.ok(storage.settings().aiOwed, 'a run a quit killed leaves what is owed');
  settleOwed(storage, finished, {max: 40});
  assert.equal(storage.settings().aiOwed, null);
  settleOwed(storage, {...cut, stopped: true}, {max: 57});
  assert.equal(storage.settings().aiOwed, null);
});

test('a new search cut off has its own tries; a scoring run cut off goes on with the kept ones', () => {
  const storage = store({aiOwed: {max: 5, send: false, tries: MAX_TRIES, expired: true}});
  settleOwed(storage, cut, {max: 3});
  assert.equal(storage.settings().aiOwed.tries, MAX_TRIES);
  settleOwed(storage, cut, {max: 57, search: true});
  assert.deepEqual(storage.settings().aiOwed, {max: 57, send: false, tries: 0, expired: false});
});

test('nothing starts while the AI is paused; it starts once the mark is gone, with the limits the run had', () => {
  const now = Date.now(), owed = {max: 57, send: false, tries: 0, expired: false};
  assert.equal(owedNow({aiOwed: owed, aiPaused: paused(now)}, {now}), null);
  assert.deepEqual(owedNow({aiOwed: owed, aiPaused: null}, {now}), {...owed, tries: 1});
  assert.equal(owedNow({aiOwed: owed}, {now, ready: false}), null, 'no AI set up, or Always on runs the searches');
  assert.equal(owedNow({aiOwed: owed}, {now, busy: true}), null, 'a search is running: it scores them itself');
});

test('a mark older than its hold gets one try, and no AI is tried without end', () => {
  const now = Date.now(), old = paused(now - PAUSE_HOLD_MS - 1000);
  const first = owedNow({aiOwed: {max: 5, tries: 0}, aiPaused: old}, {now});
  assert.equal(first.expired, true);
  assert.equal(owedNow({aiOwed: first, aiPaused: old}, {now}), null);
  assert.equal(owedNow({aiOwed: {max: 5, tries: MAX_TRIES}}, {now}), null);
});

test('a quit in the middle keeps what is owed; the next start makes it, once', async t => {
  t.mock.timers.enable({apis: ['setInterval']});
  const settings = {aiOwed: {max: 9, send: false, tries: 0, expired: false}}, storage = store(settings), started = [];
  let end;
  const stop = watchOwed(() => storage, {every: 10, ready: () => true, busy: () => false, start: (_, owed) => { started.push(owed.max); return new Promise(resolve => { end = resolve; }); }});
  t.mock.timers.tick(10);
  t.mock.timers.tick(10);
  assert.deepEqual(started, [9], 'not started twice while it runs');
  assert.equal(settings.aiOwed.tries, 1, 'still owed, on disk, until the run ends');
  stop();   // the quit
  t.after(watchOwed(() => storage, {every: 10, ready: () => true, busy: () => false, start: () => { started.push('again'); settleOwed(storage, finished, {max: 9}); }}));
  t.mock.timers.tick(10);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(10);
  assert.deepEqual(started, [9, 'again']);
  assert.equal(settings.aiOwed, null);
  end?.();
});
