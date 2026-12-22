// Guard: money — one Gmail check per group of sent applications (A182): each check is paid Truto calls, and an extra one must never start.
import assert from 'node:assert/strict';
import test from 'node:test';
import {applicationSent, startMailAfterSend} from '../../../lib/mail-after-send.js';

const MIN = 60000, NOON = new Date(2026, 11, 22, 12, 30).getTime();   // local: the default checks are at 8:00 and 18:00

function rig({settings = {}, busy = false, connected = true, result = {ok: true, run: {summary: 'Mail: 2 new email(s) classified', updates: ['📬 Application received · Acme — SRE']}}} = {}) {
  const kept = {setupDone: true, lastMailAt: new Date(NOON - 60 * MIN).toISOString(), lastMailOkAt: new Date(NOON - 60 * MIN).toISOString(), ...settings};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const state = {now: NOON, due: null, checks: 0, busy, lines: []};
  const deps = {
    check: async () => { state.checks++; state.during?.(); return result; }, busy: () => state.busy, connected: () => connected, clock: () => state.now,
    log: (_, message, extra) => state.lines.push([message, extra]),
    timers: {set: (fn, ms) => { state.due = {fn, at: state.now + ms}; return state.due; }, clear: id => { if (state.due === id) state.due = null; }},
  };
  const start = () => startMailAfterSend(storage, deps);
  const until = async time => { while (state.due && state.due.at <= time) { const {fn, at} = state.due; state.due = null; state.now = Math.max(state.now, at); await fn(); } state.now = time; };
  return {kept, state, start, until};
}

test('one check, 3 minutes after the send, and never a second one when it finds nothing', async t => {
  const {state, start, until, kept} = rig({result: {ok: true, run: {summary: 'Mail: 0 new email(s) classified', updates: []}}});
  const running = start(); t.after(running.stop);
  applicationSent();
  await until(NOON + 3 * MIN - 1);
  assert.equal(state.checks, 0);
  await until(NOON + 90 * MIN);
  assert.equal(state.checks, 1);
  assert.equal(kept.mailAfterSend, null);
  assert.deepEqual(state.lines, [['checked after applications were sent', {minutes: 3, ok: true, mails: 0, confirmation: false}]]);
});

test('sends close together share one check: 3 minutes after the last, never more than 10 after the first', async t => {
  const close = rig(), first = close.start(); t.after(first.stop);
  applicationSent(); await close.until(NOON + 2 * MIN); applicationSent();
  await close.until(NOON + 5 * MIN - 1); assert.equal(close.state.checks, 0);
  await close.until(NOON + 5 * MIN); assert.equal(close.state.checks, 1);
  assert.equal(close.state.lines.at(-1)[1].confirmation, true);
  first.stop();
  const many = rig(), second = many.start(); t.after(second.stop);
  for (let minute = 0; minute <= 8; minute += 2) { await many.until(NOON + minute * MIN); applicationSent(); }
  await many.until(NOON + 10 * MIN); assert.equal(many.state.checks, 1);
  await many.until(NOON + 40 * MIN); assert.equal(many.state.checks, 1);
});

test('it waits for a running search or check, then skips when a check already read the mail since', async t => {
  const {state, start, until, kept} = rig({busy: true});
  t.after(start().stop);
  applicationSent();
  await until(NOON + 8 * MIN);
  assert.equal(state.checks, 0);
  assert.ok(kept.mailAfterSend, 'not dropped');
  state.busy = false; kept.lastMailOkAt = new Date(NOON + 4 * MIN).toISOString();
  await until(NOON + 9 * MIN);
  assert.equal(state.checks, 0);
  assert.equal(kept.mailAfterSend, null);
  assert.match(state.lines.at(-1)[0], /already read/);
});

test('no check when Gmail is off or not connected, or a scheduled one is due within 10 minutes', async () => {
  const soon = new Date(2026, 11, 22, 17, 52).getTime();
  for (const [name, options, now] of [['off', {settings: {schedule: {mail: 0}}}], ['cloud', {settings: {cloud: {repo: 'x/y'}}}], ['not connected', {connected: false}], ['scheduled soon', {settings: {lastMailAt: new Date(2026, 11, 22, 8, 1).toISOString()}}, soon]]) {
    const {state, start, until, kept} = rig(options);
    state.now = now || NOON;
    const running = start();
    applicationSent();
    await until(state.now + 30 * MIN);
    assert.equal(state.checks, 0, name);
    assert.equal(kept.mailAfterSend, null, name);
    running.stop();
  }
});

test('a restart inside those minutes keeps the check; a send during a check gets its own', async t => {
  const {state, start, until, kept} = rig();
  start(); applicationSent(); applicationSent();
  state.due = null;   // the app quits
  await until(NOON + 2 * MIN);
  t.after(start().stop);
  await until(NOON + 3 * MIN); assert.equal(state.checks, 1);
  state.during = () => { state.during = null; applicationSent(); };
  applicationSent();
  await until(NOON + 6 * MIN); assert.equal(state.checks, 2);
  assert.ok(kept.mailAfterSend, 'the send made while checking waits for its own');
});

test('that check asks only for mail since the last one that read it; a check you press is as before', async () => {
  const {mailArgs} = await import('../../../lib/pipeline-args.js');
  const last = new Date(NOON - 60 * MIN);
  const storage = {settings: () => ({lastMailOkAt: last.toISOString()}), secret: () => ''};
  const after = mailArgs(storage, NOON, {sinceLast: true});
  assert.equal(after[after.indexOf('--after') + 1], String(Math.floor(last.getTime() / 1000)));
  assert.ok(!mailArgs(storage, NOON).includes('--after'));
  assert.ok(!mailArgs({settings: () => ({}), secret: () => ''}, NOON, {sinceLast: true}).includes('--after'), 'never checked: the usual look-back');
});

test('a job the app marks Applied starts the clock; one it could not save does not', async t => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const {localEnv} = await import('../../../lib/server-env.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-after-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const {state, start, kept} = rig();
  t.after(start().stop);
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: () => '', setSecret: () => {}, userData: dir, dataDir: dir, readText: () => '', writeText: () => {}};
  const env = saved => localEnv(storage, () => {}, {find: async url => ({url, title: 'SRE', company: 'Acme', status: 'unreviewed'}), setStatus: async () => saved, runs: null, wait: async () => {}});
  await env({ok: false, error: 'no'}).markApplied('https://jobs.example.test/1');
  assert.equal(kept.mailAfterSend, undefined);
  await env({ok: true}).markApplied('https://jobs.example.test/1');
  assert.deepEqual(kept.mailAfterSend, {first: NOON, last: NOON});
  assert.ok(state.due);
});
