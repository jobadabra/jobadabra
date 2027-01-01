// What a search cut off by a stopped AI is owed (lib/ai-owed.js): the scores are made once the AI is back, after a quit too, and never in a loop.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_TRIES, owedNow, settleOwed, SIGN_GAP_MS, TIMED_WAITS, watchOwed} from '../../../lib/ai-owed.js';
import {listedOf} from '../../../lib/pipeline-tasks.js';

const store = (settings = {}) => ({settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }});
const cut = {ok: true, ai: {engine: 'cli', answered: 0, stopped: 'signedOut'}}, finished = {ok: true, ai: {engine: 'cli', answered: 4, stopped: ''}};
const paused = at => ({engine: 'cli', reason: 'limit', at: new Date(at).toISOString()});

const owedOf = over => ({max: 57, send: false, timed: 0, signs: 0, at: 0, signAt: 0, ...over});
const quiet = {ok: true, ai: null};   // a round with one or two failed calls and none answered: the engine reports no AI

test('a run the AI cut off is owed its scores; one whose AI answered and one the person stopped owe nothing', () => {
  const storage = store();
  settleOwed(storage, cut, {max: 57, send: true, now: 5});
  assert.deepEqual(storage.settings().aiOwed, owedOf({send: true, at: 5}));
  settleOwed(storage, {ok: false}, {max: 40});
  assert.ok(storage.settings().aiOwed, 'a run a quit killed leaves what is owed');
  settleOwed(storage, finished, {max: 40});
  assert.equal(storage.settings().aiOwed, null);
  settleOwed(storage, cut, {max: 57});
  settleOwed(storage, {...cut, stopped: true}, {max: 57});
  assert.equal(storage.settings().aiOwed, null);
});

test('a run that asked and heard nothing keeps the debt, unless there was nothing left to score', () => {
  const storage = store({aiOwed: owedOf({max: 2})});
  settleOwed(storage, quiet, {max: 2});
  assert.ok(storage.settings().aiOwed);
  settleOwed(storage, quiet, {max: 2, nothingLeft: true});
  assert.equal(storage.settings().aiOwed, null);
  assert.equal(listedOf('Score queue: {"queue": [], "left": 0}'), 0);
  assert.equal(listedOf('Score queue: {"queue": ["a1"], "left": 3}'), 4);
  assert.equal(listedOf('Score queue: done'), null);
});

test('a new search cut off has its own tries; a scoring run cut off goes on with the kept ones', () => {
  const storage = store({aiOwed: owedOf({timed: 3, signs: 2, signAt: 7})});
  settleOwed(storage, cut, {max: 3, now: 9});
  assert.deepEqual(storage.settings().aiOwed, owedOf({max: 3, timed: 3, signs: 2, at: 9, signAt: 7}));
  settleOwed(storage, cut, {max: 57, search: true, now: 11});
  assert.deepEqual(storage.settings().aiOwed, owedOf({at: 11}));
});

test('nothing starts while the AI is paused; it starts once the mark is gone, with the limits the run had', () => {
  const now = 1e9, owed = owedOf({at: now});
  assert.equal(owedNow({aiOwed: owed, aiPaused: paused(now)}, {now}), null);
  assert.deepEqual(owedNow({aiOwed: owed, aiPaused: null}, {now}), {...owed, signs: 1, signAt: now});
  assert.equal(owedNow({aiOwed: owed}, {now, ready: false}), null, 'no AI set up, or Always on runs the searches');
  assert.equal(owedNow({aiOwed: owed}, {now, busy: true}), null, 'a search is running: it scores them itself');
});

test('the timed tries wait longer each time and end; a sign that the AI is back still gets its try', () => {
  let now = 1e9, owed = owedOf({at: now});
  const settings = () => ({aiOwed: owed, aiPaused: paused(now)});
  for (const wait of TIMED_WAITS) {
    assert.equal(owedNow(settings(), {now: now + wait - 1}), null);
    now += wait;
    owed = owedNow(settings(), {now});
    assert.ok(owed, `the try after ${wait / 3600000} h`);
  }
  assert.equal(TIMED_WAITS.length, MAX_TRIES);
  assert.equal(owedNow(settings(), {now: now + 1e9}), null);
  assert.equal(owedNow({aiOwed: owed}, {now: now + 1}).signs, 1, 'signed in, a new key, Try again');
});

test('looking back and stopping again within seconds waits, and ends', () => {
  let now = 1e9, owed = owedOf();
  for (let i = 0; i < MAX_TRIES; i++) {
    owed = owedNow({aiOwed: owed}, {now});
    assert.ok(owed);
    assert.equal(owedNow({aiOwed: owed}, {now: now + 15000}), null);
    now += SIGN_GAP_MS;
  }
  assert.equal(owedNow({aiOwed: owed}, {now: now + 1e9}), null);
});

test('a quit in the middle keeps what is owed; the next start makes it, once', async t => {
  t.mock.timers.enable({apis: ['setInterval', 'Date'], now: 1e9});
  const settings = {aiOwed: {max: 9, send: false, timed: 0, signs: 0, at: 0, signAt: 0}}, storage = store(settings), started = [];
  let end;
  const stop = watchOwed(() => storage, {every: 10, ready: () => true, busy: () => false, start: (_, owed) => { started.push(owed.max); return new Promise(resolve => { end = resolve; }); }});
  t.mock.timers.tick(10);
  t.mock.timers.tick(10);
  assert.deepEqual(started, [9], 'not started twice while it runs');
  assert.equal(settings.aiOwed.signs, 1, 'still owed, on disk, until the run ends');
  stop();   // the quit
  t.mock.timers.setTime(1e9 + SIGN_GAP_MS);
  t.after(watchOwed(() => storage, {every: 10, ready: () => true, busy: () => false, start: () => { started.push('again'); settleOwed(storage, finished, {max: 9}); }}));
  t.mock.timers.tick(10);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(10);
  assert.deepEqual(started, [9, 'again']);
  assert.equal(settings.aiOwed, null);
  end?.();
});
