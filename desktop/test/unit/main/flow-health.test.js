// Flow health (lib/flow-health.js): every attempt at a key flow reports one start and how it ended, so a broken or hung flow is seen without the person telling us
// (owner, 12 Dec 2026, after a tester's Connect Gmail "got stuck"). Guard: privacy — only the listed words, durations and a random id leave the computer.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {resetSleepForTests, watchSleep} from '../../../lib/awake.js';
import {afterEach, test} from 'node:test';
import {EVENTS, cleanProps} from '../../../lib/analytics.js';
import {FLOWS, createFlowHealth, startFlowHealth, trackFlow} from '../../../lib/flow-health.js';
import {registerGmailHandlers} from '../../../lib/gmail-imap-handlers.js';
import {receive} from '../../../lib/oauth-handoff.js';
import {event} from '../../../lib/telemetry.js';

// One app: its files, its clock and timers (turned by hand), and what it sent to the site (`reports`) and to PostHog (`events`).
function app({files = {}, version = '0.9.49', on = true} = {}) {
  const sent = {reports: [], events: []}, timers = [];
  let t = 1_000_000;
  const storage = {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  const deps = {storage, version, enabled: () => on, now: () => t, record: (kind, fields) => sent.reports.push(event(kind, fields, {install: 'install-1', version, now: t})),
    track: (name, props) => sent.events.push({name, props}), setTimer: (fn, ms) => { const timer = {fn, at: t + ms}; timers.push(timer); return timer; }, clearTimer: timer => { if (timer) timer.off = true; }};
  const pass = ms => { t += ms; for (const timer of timers) if (!timer.off && timer.at <= t) { timer.off = true; timer.fn(); } };
  return {deps, files, sent, pass, ends: () => sent.reports.filter(item => item.act === 'end')};
}
afterEach(() => startFlowHealth(null));

const TENANT = 't'.repeat(43);
// Settings → Gmail's Connect as the window presses it, with a stand-in website and engine. `consent(state)` is what the person does in the browser.
function gmail({consent = () => {}, site = {ok: true, url: 'https://app.truto.one/c'}, saved = {ok: true, email: 'sam@example.com'}} = {}) {
  const handlers = {};
  let state = '';
  const pipeline = {run: async (_storage, args) => ({code: 0, stdout: JSON.stringify(args[1] === 'tenant' ? {tenant: TENANT} : saved)})};
  registerGmailHandlers({truto: true, DEMO: false, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, pipeline, storage: {}, appLog: () => {},
    post: async (_url, body) => { state = body.state; return site; }, openExternal: async () => { setImmediate(() => consent(state)); }});
  return handlers;
}
const allow = state => receive('gmail-connect', new URLSearchParams({state, integrated_account_id: 'acc-1'}));

test('Connect Gmail that works: one start, one ok with its last step, the same attempt, to the site and PostHog', async () => {
  const one = app();
  startFlowHealth(one.deps);
  assert.equal((await gmail({consent: allow}).gmailConnect()).ok, true);
  const [start, end, ...more] = one.sent.reports;
  assert.equal(more.length, 0);
  assert.deepEqual([start.kind, start.flow, start.act, start.route], ['flow', 'gmail', 'start', 'truto']);
  assert.deepEqual([end.act, end.outcome, end.step, end.seconds, end.reason], ['end', 'ok', 'save', 0, undefined]);
  assert.equal(start.slept_s, undefined);
  assert.equal(end.slept_s, 0);
  assert.match(start.attempt, /^[a-z0-9]{8}$/);
  assert.equal(end.attempt, start.attempt);
  assert.deepEqual(one.sent.events.map(item => item.name), ['flow_start', 'flow_end']);
});

test('the website gives no link, or the engine refuses the account: failed, with the step and the code', async () => {
  for (const [given, step, reason] of [[{site: {ok: false, error: 'no link for sam@example.com'}}, 'link', 'site'], [{consent: allow, saved: {ok: false, code: 'unreachable', said: 'sam@example.com'}}, 'save', 'unreachable']]) {
    const one = app();
    startFlowHealth(one.deps);
    await gmail(given).gmailConnect();
    assert.deepEqual(one.ends().map(item => [item.outcome, item.step, item.reason]), [['failed', step, reason]]);
    assert.ok(!JSON.stringify(one.sent).includes('sam@'), 'what the site or the engine said never leaves');
  }
});

test('Cancel is cancelled, not failed, for the window and for the report', async () => {
  const one = app();
  startFlowHealth(one.deps);
  const handlers = gmail({consent: () => handlers.gmailConnectCancel()});
  assert.deepEqual(await handlers.gmailConnect(), {ok: false, code: 'cancelled'});
  assert.deepEqual(one.ends().map(item => [item.outcome, item.step]), [['cancelled', 'consent']]);
});

test('a connect nobody answers is abandoned after its limit; if it still finishes, that end is sent too', async () => {
  const one = app();
  startFlowHealth(one.deps);
  let state = '';
  const waiting = gmail({consent: given => { state = given; }}).gmailConnect();
  while (!state) await new Promise(setImmediate);
  one.pass(FLOWS.gmail.limitMs - 1);
  assert.equal(one.ends().length, 0);
  one.pass(1);
  assert.deepEqual(one.ends().map(item => [item.outcome, item.step, item.reason]), [['abandoned', 'consent', 'no-answer']]);
  allow(state);
  await waiting;
  assert.deepEqual(one.ends().map(item => item.outcome), ['abandoned', 'ok']);
  assert.equal(new Set(one.sent.reports.map(item => item.attempt)).size, 1);
});

// Gitar on #4619 (12 Dec 2026): a form tab nobody took, closed after its limit, ended as "cancelled", and the last end counts: the hang was hidden.
test('a hang the person then closes stays a hang: a late Cancel sends nothing, a late failure still does', () => {
  for (const [late, want] of [['cancelled', ['abandoned']], ['failed', ['abandoned', 'failed']]]) {
    const one = app(), attempt = createFlowHealth(one.deps).start('apply', 'chrome');
    attempt.step('open');
    one.pass(FLOWS.apply.limitMs);
    attempt.end(late, 'no-form');
    assert.deepEqual(one.ends().map(item => item.outcome), want);
  }
});

test('the app quit in the middle: the next start says so once, under the version that ran it', async () => {
  const one = app();
  createFlowHealth(one.deps).start('gmail', 'truto').step('consent');
  const next = app({files: one.files, version: '0.9.50'});
  createFlowHealth(next.deps);
  assert.deepEqual(next.ends().map(item => [item.outcome, item.step, item.reason, item.version]), [['abandoned', 'consent', 'app-closed', '0.9.49']]);
  assert.equal(next.ends()[0].attempt, one.sent.reports[0].attempt);
  const third = app({files: one.files});
  createFlowHealth(third.deps);
  assert.equal(third.sent.reports.length, 0);
});

// Owner, 15 Dec 2026 ("Yes, as written"): our alert names the person's e-mail address only when the version that ran the attempt said so in its own words (Settings and the first start).
test('a report says the e-mail address was told about, never for an attempt an older version ran, and never to PostHog', () => {
  const one = app();
  createFlowHealth(one.deps).start('gmail', 'truto').step('consent');
  assert.equal(one.sent.reports[0].mailTold, true);
  const next = app({files: one.files, version: '0.9.50'}), flows = createFlowHealth(next.deps);
  assert.equal(next.ends()[0].mailTold, undefined);
  flows.start('gmail', 'truto').end('ok');
  assert.equal(next.ends()[1].mailTold, true);
  for (const {props} of [...one.sent.events, ...next.sent.events]) assert.equal('mailTold' in props, false);
  assert.equal(JSON.stringify(next.sent.reports).includes('@'), false);   // the report itself never holds an address
});

test('a finished or abandoned attempt is not told again at the next start; a broken file is an empty one', () => {
  const one = app(), flows = createFlowHealth(one.deps);
  flows.start('gmail', 'truto').end('ok');
  flows.start('gmail', 'truto');
  one.pass(FLOWS.gmail.limitMs);
  for (const files of [one.files, {'flow-open.json': '{"a":'}, {'flow-open.json': '[null, {"flow": "nonsense"}]'}]) {
    const next = app({files});
    createFlowHealth(next.deps);
    assert.equal(next.sent.reports.length, 0);
  }
});

test('a flow that throws is failed and still throws; a code outside the list is "other"', async () => {
  const one = app();
  startFlowHealth(one.deps);
  await assert.rejects(trackFlow('gmail', 'truto', async () => { throw new Error('token of sam@example.com'); }), /token of/);
  await trackFlow('gmail', 'truto', async () => ({ok: false, code: 'Mail of sam@example.com refused'}));
  assert.deepEqual(one.ends().map(item => item.reason), ['failed', 'other']);
  assert.ok(!JSON.stringify(one.sent).includes('sam@'));
});

test('reports off, or never started (demo, tests, a run from source): the flow runs and nothing is sent or written', async () => {
  const off = app({on: false});
  startFlowHealth(off.deps);
  assert.deepEqual(await trackFlow('gmail', 'truto', async flow => { flow.step('consent'); return {ok: true}; }), {ok: true});
  startFlowHealth(null);
  assert.deepEqual(await trackFlow('gmail', 'truto', async flow => { flow.step('consent'); return {ok: true}; }), {ok: true});
  assert.deepEqual([off.sent.reports, off.sent.events, off.files], [[], [], {}]);
});

test('a failing disk or sender never breaks the flow', async () => {
  const one = app(), broken = () => { throw new Error('disk full'); };
  startFlowHealth({...one.deps, record: broken, track: broken, storage: {readText: broken, writeText: broken}});
  assert.deepEqual(await trackFlow('gmail', 'truto', async () => ({ok: true})), {ok: true});
});

test('PostHog\'s allow-list takes both events with every property', async () => {
  const one = app();
  startFlowHealth(one.deps);
  await gmail({site: {ok: false}}).gmailConnect();
  for (const {name, props} of one.sent.events) {
    assert.ok(EVENTS.includes(name), name);
    assert.deepEqual(cleanProps(props), props, name);
  }
  assert.deepEqual(Object.keys(one.sent.events[1].props).sort(), ['attempt', 'flow', 'flow_version', 'outcome', 'reason', 'route', 'seconds', 'step']);
});

test('a flow timeout consumes only awake time and its end reports the seconds slept', t => {
  const one = app(), power = new EventEmitter();
  watchSleep(power, () => {}, one.deps.now);
  t.after(resetSleepForTests);
  createFlowHealth(one.deps).start('mail', 'schedule').step('read');
  one.pass(20_000);
  power.emit('suspend');
  one.pass(14_174_000);
  power.emit('resume');
  assert.equal(one.ends().length, 0, 'sleep cannot abandon a running check');
  one.pass(FLOWS.mail.limitMs - 20_001);
  assert.equal(one.ends().length, 0);
  one.pass(1);
  assert.deepEqual(one.ends().map(({outcome, reason, slept_s}) => [outcome, reason, slept_s]), [['abandoned', 'no-answer', 14_174]]);
});

// Owner, 21 Dec 2026 ("detect all bugs/failures/problems/errors on every installation"): a bad end says the way there, and leaves at once: the app's tick is 10 minutes and a person may close it before.
test('a failed or abandoned end carries its last ten steps with the seconds between them and is sent at once; a good end carries none', () => {
  const one = app(), flushed = [];
  const flows = createFlowHealth({...one.deps, flush: () => { flushed.push(one.ends().length); }});
  const bad = flows.start('background', 'fill');
  one.pass(2000); bad.step('queue');
  one.pass(5000); bad.step('fill'); bad.step('fill');
  one.pass(1000); bad.step('nonsense');
  assert.deepEqual(flushed, [], 'a start waits for the tick');
  bad.end('failed', 'no-form');
  assert.deepEqual([one.ends()[0].trail, flushed], [[['queue', 2], ['fill', 5]], [1]]);
  const long = flows.start('background', 'fill');
  for (let i = 0; i < 7; i++) { long.step('fill'); long.step('ready'); }
  assert.deepEqual([long.about().flow, long.about().step, long.about().trail.length], ['background', 'ready', 10]);
  long.end('ok');
  assert.deepEqual([one.ends()[1].trail, flushed.length], [undefined, 1]);
  assert.ok(one.sent.events.every(({props}) => !('trail' in props)), 'never to PostHog');
});

test('an attempt cut off by a quit keeps its trail, and only its flow\'s own steps', () => {
  const one = app();
  createFlowHealth(one.deps).start('gmail', 'truto').step('consent');
  const [left] = JSON.parse(one.files['flow-open.json']);
  one.files['flow-open.json'] = JSON.stringify([{...left, trail: [...left.trail, ['https://sam.example', 1], ['save', 'x'], ['save', 3]]}]);
  const next = app({files: one.files});
  createFlowHealth(next.deps);
  assert.deepEqual(next.ends()[0].trail, [['consent', 0], ['save', 3]]);
});
