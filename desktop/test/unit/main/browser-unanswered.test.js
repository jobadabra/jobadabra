// Guard: data — a hidden browser that is alive but never answers (the owner's app, 17 Dec 2026: 4 Full-automation jobs sat in preflight/queued for 10+ min, app.log "the hidden browser
// could not be woken {error: Owned browser did not answer.}" 4 times). Without this nothing restarts that browser and the jobs say "Filling in the background" for good.
// The real shape: wake() rejects with the CDP timeout's own words while kill() finds the process still there. Made-up jobs, no browser, no site.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBrowserHealth, createHeldWatch, HELD_MS} from '../../../lib/browser-unanswered.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';

const HUNG = () => Promise.reject(new Error('Owned browser did not answer.'));

test('two wakes in a row that time out stop the browser and start a verified one; an answer resets the count', async () => {
  const calls = [];
  let answers = false;
  const health = createBrowserHealth({wake: () => (answers ? Promise.resolve(true) : HUNG()), restart: async () => { calls.push('restart'); answers = true; return true; }, log: () => {}});
  assert.equal(await health.check(), 'missed');
  assert.deepEqual(calls, [], 'one slow answer is not yet a hung browser');
  assert.equal(await health.check(), 'restarted');
  assert.deepEqual(calls, ['restart']);
  assert.equal(await health.check(), 'ok');
  answers = false;
  assert.equal(await health.check(), 'missed', 'the count started again after the answer');
});

test('a browser that cannot be restarted (not ours, or it will not start) is down', async () => {
  const health = createBrowserHealth({wake: HUNG, restart: async () => false, log: () => {}});
  await health.check();
  assert.equal(await health.check(), 'down');
  const throws = createBrowserHealth({wake: HUNG, restart: async () => { throw new Error('did not start'); }, log: () => {}});
  await throws.check();
  assert.equal(await throws.check(), 'down');
});

test('the wakes that ask for work count too: the second unanswered one restarts', async () => {
  const calls = [];
  const health = createBrowserHealth({wake: HUNG, restart: async () => { calls.push('restart'); return true; }, log: () => {}});
  await health.wake('queued jobs');
  await health.wake('queued jobs');
  assert.deepEqual(calls, ['restart']);
});

function watch({check}) {
  let at = 0;
  const handed = [], jobs = [{id: 'grafana', background: {state: 'queued'}}, {id: 'openai', background: {state: 'preflight'}}, {id: 'done', background: {state: 'filling'}}];
  const held = createHeldWatch({now: () => at, terminals: {list: () => jobs}, check, handOver: async id => { handed.push(id); return true; }});
  return {held, handed, later: ms => { at += ms; }};
}

test('a job held past the clock on an unanswering browser is retried once on a fresh browser, then handed back', async () => {
  const results = ['missed', 'restarted'];
  const w = watch({check: async () => results.shift() || 'ok'});
  assert.deepEqual(await w.held.sweep(), [], 'first look starts the clock');
  w.later(HELD_MS);
  assert.deepEqual(await w.held.sweep(), [], 'one miss: asked again on the next look');
  w.later(30000);
  assert.deepEqual(await w.held.sweep(), [], 'restarted: each held job gets its own retry');
  w.later(HELD_MS - 1000);
  assert.deepEqual(await w.held.sweep(), [], 'the retry has its full time');
  w.later(1000);
  assert.deepEqual(await w.held.sweep(), ['grafana', 'openai'], 'still held after the retry: back to the person, never "Filling" for good');
});

test('a browser that is down hands the held jobs back at once; one that answers leaves a queued job to wait its turn', async () => {
  const down = watch({check: async () => 'down'});
  await down.held.sweep();
  down.later(HELD_MS);
  assert.deepEqual(await down.held.sweep(), ['grafana', 'openai']);
  const fine = watch({check: async () => 'ok'});
  await fine.held.sweep();
  fine.later(HELD_MS * 3);
  assert.deepEqual(await fine.held.sweep(), [], 'an answering browser works through its queue; the ten-minute rule covers a fill that stands still');
});

test('the controller restarts a hung browser from its own wakes and hands held jobs back with a reason the card can say', async () => {
  let at = Date.parse('2026-12-17T07:10:00Z'), hung = true;
  const calls = [], records = new Map([['g1', {id: 'g1', url: 'https://jobs.example.test/g', background: {state: 'queued', mode: 'auto'}, outcome: ''}]]);
  let state = {session: 'g1', mode: 'auto', chosenAt: 'c1', state: 'queued', owner: 'o1', manualOverride: false};
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => state, handoff: async (_url, _session, _owner, reason) => { calls.push(`handed ${reason}`); return (state = {...state, state: 'needs_user_handoff', reason, manualOverride: true}); }},
    browser: {start: async () => { calls.push('start'); return {owner: 'o1'}; }, wake: () => (hung ? HUNG() : Promise.resolve(true)), kill: async () => { calls.push('kill'); return true; }},
    terminals: {list: () => [...records.values()], record: id => records.get(id) || null, report: () => {}},
    config: () => ({mode: 'auto', chosenAt: 'c1', auto: {waitMin: 1}}), now: () => at, token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  await controller.sweepStalled();
  at += HELD_MS;
  await controller.sweepStalled();
  at += 30000;
  await controller.sweepStalled();
  assert.deepEqual(calls.filter(call => call === 'kill' || call === 'start'), ['kill', 'start'], 'the hung browser is stopped and a verified one started');
  at += HELD_MS;
  await controller.sweepStalled();
  assert.ok(calls.includes('handed browser_session_unavailable'), 'still held on the fresh browser: handed back');
});

test('a dead browser (killed, none running, not this app\'s own child) is started again by the same sweep, with nothing new queued', async () => {
  let at = Date.parse('2026-12-17T07:16:00Z'), alive = false;
  const calls = [], records = new Map([['p1', {id: 'p1', url: 'https://jobs.example.test/p', background: {state: 'preflight', mode: 'auto'}, outcome: ''}]]);
  const controller = createBackgroundApplyController({}, {
    store: {read: async () => ({session: 'p1', mode: 'auto', chosenAt: 'c1', state: 'preflight', owner: 'o1', manualOverride: false}), handoff: async () => ({ok: true})},
    browser: {start: async () => { calls.push('start'); alive = true; return {owner: 'o1'}; }, wake: () => (alive ? Promise.resolve(true) : Promise.reject(Object.assign(new Error('fetch failed'), {code: 'ECONNREFUSED'}))),
      kill: async () => false, running: async () => alive},
    terminals: {list: () => [...records.values()], record: id => records.get(id) || null, report: () => {}},
    config: () => ({mode: 'auto', chosenAt: 'c1', auto: {waitMin: 1}}), now: () => at, token: () => 't', notify: () => {}, stop: () => false, log: () => {}});
  await controller.sweepStalled();
  at += HELD_MS;
  await controller.sweepStalled();
  at += 30000;
  await controller.sweepStalled();
  assert.deepEqual(calls, ['start'], 'no kill needed: a fresh browser is started');
});
