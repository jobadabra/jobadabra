// Flow health of Apply (lib/apply-flow-watch.js), driven through the app's real session list and the real tracker (lib/flow-health.js): the one start and end each application reports.
// Guard: privacy — no address, job title, company or page text leaves the computer, only a step and a code.
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {createApplyFlowWatch} from '../../../lib/apply-flow-watch.js';
import {startFlowHealth} from '../../../lib/flow-health.js';
import * as terminals from '../../../lib/terminals.js';

let sent, timers, watch;
beforeEach(() => {
  sent = []; timers = [];
  const setTimer = (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer = timer => { if (timer) timer.on = false; };
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.60', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer, clearTimer});
  watch = createApplyFlowWatch({setTimer, clearTimer});
  terminals.onChange(watch.session);
});
afterEach(() => { startFlowHealth(null); terminals.onChange(() => {}); terminals._reset(); });

const settled = () => new Promise(resolve => setImmediate(resolve));
const pass = ms => { for (const timer of timers.filter(item => item.on && item.ms <= ms)) { timer.on = false; timer.fn(); } };
const open = async (id = 'a1') => { terminals.startForm({id, url: `https://sam.example/${id}`, title: 'Nurse', company: 'Sam Clinic'}); await settled(); };
const told = () => sent.map(item => [item.flow, item.route, item.act, ...(item.act === 'end' ? [item.outcome, item.step, item.reason || ''] : [])]);
const ended = () => told().filter(row => row[2] === 'end').map(row => row.slice(3));
// The background runner's own two calls: the session joins the list, then its state is written on it and the list is told (lib/background-apply-controller.js cache).
const state = (id, value, reason = '', mode = 'fill') => { terminals.record(id).background = {mode, state: value, reason}; terminals.report(id, {event: 'note', message: 'step'}); };
const queued = async (id, mode) => { terminals.startForm({id, url: `https://sam.example/${id}`}); state(id, 'queued', '', mode); await settled(); };

test('Chrome: the tab is taken, the form is reached and something is filled: worked, once', async () => {
  await open();
  watch.form({id: 'a1', total: 0, left: 0});
  watch.form({id: 'a1', total: 9, left: 9});
  assert.deepEqual(ended(), [], 'reached, nothing filled yet');
  watch.form({id: 'a1', total: 9, left: 3});
  watch.form({id: 'a1', total: 9, left: 0});
  terminals.setOutcome('a1', 'submitted'); terminals.remove('a1');
  assert.deepEqual(told(), [['apply', 'chrome', 'start'], ['apply', 'chrome', 'end', 'ok', 'fill', '']]);
  assert.ok(!/sam|nurse/i.test(JSON.stringify(sent)));
});

test('Chrome: a tab the extension never took is abandoned at "open"', async () => {
  await open();
  pass(10 * 60_000);
  assert.deepEqual(ended(), [['abandoned', 'open', 'no-answer']]);
});

test('Chrome: no form to reach counts only when nothing better comes; a posting that then opens its form worked', async () => {
  await open('a1'); await open('b2');
  for (const id of ['a1', 'b2']) { watch.form({id, total: 0, left: 0}); terminals.noteStuck(id, 'no-form', 'sam.example'); }
  assert.deepEqual(ended(), []);
  terminals.clearStuck('b2'); watch.form({id: 'b2', total: 4, left: 1});
  pass(3 * 60_000);
  assert.deepEqual(ended(), [['ok', 'fill', ''], ['failed', 'take', 'no-form']]);
});

test('Chrome: an account page is the person\'s turn, their Stop is cancelled, Chrome stopping the extension is a failure', async () => {
  await open('a1'); await open('b2'); await open('c3'); await open('d4');
  watch.form({id: 'a1', total: 2, left: 0, account: true});
  terminals.noteStuck('a1', 'account', 'sam.example', 'the code');
  terminals.noteStopped('b2', 'user'); terminals.noteStopped('c3', 'browser'); terminals.remove('d4');
  assert.deepEqual(ended(), [['handoff', 'take', 'account'], ['cancelled', 'open', ''], ['failed', 'open', 'extension-stopped'], ['cancelled', 'open', '']]);
});

test('Chrome: no browser on this computer (the session leaves as it came) is a failure', async () => {
  terminals.startForm({id: 'a1', url: 'https://sam.example/a1'}); terminals.remove('a1'); await settled();
  assert.deepEqual(told(), [['apply', 'chrome', 'start'], ['apply', 'chrome', 'end', 'failed', 'open', 'no-browser']]);
});

test('Background: starts when the browser takes the job; ready for review worked, and it is never counted as Chrome', async () => {
  await queued('a1');
  assert.deepEqual(sent, [], 'waiting its turn is no attempt');
  state('a1', 'preflight'); watch.form({id: 'a1', total: 5, left: 5}); state('a1', 'ready_for_review');
  assert.deepEqual(told(), [['background', 'fill', 'start'], ['background', 'fill', 'end', 'ok', 'ready', '']]);
});

test('Full automation: worked only with the site\'s receipt; no confirmation after the press is a failure at "send"', async () => {
  for (const [id, last, reason] of [['a1', 'receipt_confirmed', ''], ['b2', 'needs_user_handoff', 'submission_outcome_unknown']]) {
    await queued(id, 'auto');
    for (const step of ['preflight', 'waiting_to_submit', 'submitting']) state(id, step, '', 'auto');
    state(id, last, reason, 'auto');
  }
  assert.deepEqual(ended(), [['ok', 'send', ''], ['failed', 'send', 'submission-outcome-unknown']]);
});

test('Background: a bot check is the person\'s turn, Stop is cancelled, no form is a failure, a job cancelled in the queue is no attempt, an unlisted code is "other"', async () => {
  const cases = [['a1', 'manual_submit_required', 'captcha_preflight'], ['b2', 'needs_user_handoff', 'stopped'], ['c3', 'needs_user_handoff', 'no_form'], ['d4', 'needs_user_handoff', 'sam_secret']];
  for (const [id, last, reason] of cases) { await queued(id); state(id, 'preflight'); state(id, last, reason); }
  await queued('e5'); state('e5', 'needs_user_handoff', 'cancelled');
  assert.deepEqual(ended(), [['handoff', 'queue', 'captcha-preflight'], ['cancelled', 'queue', ''], ['failed', 'queue', 'no-form'], ['handoff', 'queue', 'other']]);
});

test('a session that came back from an earlier run is no attempt of this one; a broken view never reaches the caller', async () => {
  const at = '2026-12-12T12:00:00Z', own = createApplyFlowWatch({now: () => Date.parse(at)});
  const old = {id: 'z9', kind: 'form', startedAt: '2026-12-01T10:00:00Z'};
  own.session('update', old); own.session('update', null); own.form(null); own.session('update', {id: 'y8', kind: 'form', startedAt: at, background: 7});
  await settled();
  own.form({id: 'z9', total: 3, left: 0});
  assert.deepEqual(sent.filter(item => item.flow === 'apply'), []);
});

// Why (12 Dec 2026, red on Windows only): on the real clock two events of a fast computer shared one millisecond, so this test's own clock moves only when it says so.
test('Background: a job no browser takes for 10 minutes failed at "queue"; while other jobs are taken it only waits', async () => {
  let clock = Date.now();   // clock: relative, the sessions carry the real start time
  const wait = () => { clock += 10 * 60_000; pass(10 * 60_000); };
  const own = createApplyFlowWatch({now: () => clock, setTimer: (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer: () => {}});
  terminals.onChange(own.session);
  await queued('a1'); await queued('b2');
  clock += 1000;
  state('b2', 'preflight');
  wait();
  assert.deepEqual(ended(), [], 'b2 was taken meanwhile: a1 is waiting its turn');
  wait();
  assert.deepEqual(ended(), [['failed', 'queue', 'never-started']], 'a1: no job was taken in these 10 minutes');
  clock = Date.now() + 2000;   // clock: relative, the next sessions start now, after b2 was taken
  await queued('c3', 'auto'); await queued('d4'); terminals.remove('d4');
  wait();
  assert.deepEqual(told().slice(-2), [['background', 'auto', 'start'], ['background', 'auto', 'end', 'failed', 'queue', 'never-started']]);
  assert.equal(ended().length, 2, 'd4 left the queue before: it says nothing');
});

// Why (16 Dec 2026, an install on 0.9.62, Flow health "Apply in the background is broken": "fill: other ×3"): its AI never answered, the fill stood still for 10 minutes and was handed
// over as no_progress (lib/background-apply-controller.js sweepStalled), a code missing from the flow's list, so the alert could only say "other".
test('Background: a fill that stood still is a failure at "fill" named no-progress, not "other"', async () => {
  await queued('a1'); state('a1', 'filling');
  watch.form({id: 'a1', total: 4, left: 4});
  state('a1', 'needs_user_handoff', 'no_progress');
  assert.deepEqual(ended(), [['failed', 'fill', 'no-progress']]);
});

test('every ending the background run can have is named in Flow health: never "other"', async () => {
  const fs = await import('node:fs'), {FLOWS} = await import('../../../lib/flow-health.js');
  const source = file => fs.readFileSync(new URL(`../../../lib/${file}`, import.meta.url), 'utf8');
  const ids = (file, name) => [...source(file).match(new RegExp(`${name} = new Set\\(\\[([^\\]]+)\\]`))[1].matchAll(/'([a-z_]+)'/g)].map(([, id]) => id);
  const byPerson = new Set(ids('apply-flow-watch.js', 'ENDED_BY_PERSON')), named = new Set([...FLOWS.background.reasons, 'app-closed']);   // app-closed: the flow's own common reason
  const unnamed = [...ids('background-apply-store.js', 'FINISHED_REASONS'), ...ids('apply-flow-watch.js', 'FAILED')].filter(id => !byPerson.has(id) && !named.has(id.replace(/_/g, '-')));
  assert.deepEqual(unnamed, []);
});

// Why (18 Dec 2026, Flow health "Apply in the background is broken in 0.9.63", one Windows install, "fill: incomplete-or-uncertain ×2"): both forms were filled and handed back with
// fields only the person could answer (a yes/no question with no answer in the profile, a date the field did not keep), the same hand-off the owner's Mac shows; and the form report
// ("5/12 left") came 4 s after the hand-off. A filled form with fields left is the person's turn; one where nothing was filled is still a failure (#4619: "a fill that puts nothing in").
test('Background: a form handed back with fields left is the person\'s turn; nothing filled after a minute is a failure', async () => {
  await queued('a1'); state('a1', 'filling');
  watch.form({id: 'a1', total: 12, left: 5});
  state('a1', 'needs_user_handoff', 'incomplete_or_uncertain');
  await queued('b2'); state('b2', 'filling');
  state('b2', 'needs_user_handoff', 'incomplete_or_uncertain');
  watch.form({id: 'b2', total: 12, left: 5});   // the form report after the hand-off, as on the owner's Mac
  await queued('c3'); state('c3', 'filling');
  watch.form({id: 'c3', total: 6, left: 6});
  state('c3', 'needs_user_handoff', 'incomplete_or_uncertain');
  assert.deepEqual(ended(), [['handoff', 'fill', 'incomplete-or-uncertain'], ['handoff', 'fill', 'incomplete-or-uncertain']], 'c3 waits for a report that shows something filled');
  pass(60_000);
  assert.deepEqual(ended().at(-1), ['failed', 'fill', 'incomplete-or-uncertain'], 'nothing was filled in c3');
  assert.equal(ended().length, 3);
});

// Why (21 Dec 2026, the owner's Telegram 10:50: "Apply in the background is broken in 0.9.74 · queue: never-started ×1 · 1 person tried"): the Mac was asleep with dark wakes (Power Nap), the app's store
// call hung through it, and the job's 10-minute queue wait ended as a failure. A wait that the computer slept through proves nothing about the browser: it waits again.
test('Background: a queue wait the computer slept through waits again; one fully awake still fails', async () => {
  let asleep = 0;
  const own = createApplyFlowWatch({setTimer: (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer: () => {}, slept: () => asleep});
  terminals.onChange(own.session);
  await queued('s1');
  asleep += 14 * 60_000;   // the store call and the browser waited out a sleep
  pass(10 * 60_000);
  assert.deepEqual(ended(), [], 'slept through: no failure, the wait starts again');
  pass(10 * 60_000);
  assert.deepEqual(ended(), [['failed', 'queue', 'never-started']], 'awake for the whole wait and still not taken: Jobadabra\'s browser took nothing');
});

// A queue held on purpose (full slots, or the AI signed out, lib/ai-hold.js) says nothing about the browser: no "never started".
test('Background: a job held back on purpose is not counted as never started', async () => {
  const own = createApplyFlowWatch({setTimer: (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer: () => {}});
  terminals.onChange(own.session);
  await queued('h1');
  terminals.record('h1').background.waitsForSlot = true;
  terminals.report('h1', {event: 'note', message: 'held'});
  pass(10 * 60_000);
  assert.deepEqual(ended(), []);
});
