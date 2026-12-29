// Connect Google (lib/google-connect-handlers.js) as the window presses it, with a stand-in engine: what the window gets, and the one start and end each attempt reports (lib/flow-health.js).
// Guard: privacy — the engine's sentences and Google's answer never leave the computer, only a code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {afterEach, test} from 'node:test';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {ENDINGS, registerGoogleConnect} from '../../../lib/google-connect-handlers.js';

const OPENING = 'Opening Google sign-in. If no browser opens, visit:', STORED = "Stored in this computer's secret store: jobadabra.google";
// `play(say, cancel)` is the engine and the person: it says lines, may press Cancel, and gives the exit code.
function world(play, {gate = () => null} = {}) {
  const handlers = {}, sent = [], heard = [], args = [];
  startFlowHealth({storage: {readText: () => '', writeText: () => {}}, version: '0.9.51', record: (_kind, fields) => sent.push(fields), track: () => {}, setTimer: () => null, clearTimer: () => {}});
  registerGoogleConnect({ipcMain: {handle: (name, fn) => { handlers[name] = fn; }}, gate, dark: () => true, done: facts => heard.push(facts.code), kill: child => child.end(1),
    run: (given, line, {onChild}) => new Promise(resolve => {
      args.push(given);
      onChild({end: code => resolve({code})});
      Promise.resolve(play(line, () => handlers.googleConnectCancel())).then(code => { if (code !== undefined) resolve({code}); });
    })});
  return {connect: (options) => handlers.googleConnect({}, options), sent, heard, args, ends: () => sent.filter(item => item.act === 'end').map(item => [item.outcome, item.step, item.reason || ''])};
}
afterEach(() => startFlowHealth(null));

test('a sign-in that works: one start and one ok at its last step; the window gets what it got before', async () => {
  const w = world(say => { say(OPENING); say('https://accounts.google.com/x'); say(STORED); return 0; });
  assert.deepEqual(await w.connect(), {ok: true});
  assert.deepEqual(w.sent.map(item => [item.flow, item.route, item.act]), [['google', 'connect', 'start'], ['google', 'connect', 'end']]);
  assert.deepEqual(w.ends(), [['ok', 'save', '']]); assert.deepEqual(w.heard, [0]);
  assert.deepEqual(w.args, [['src.sources.google', 'auth', '--theme', 'dark']]);
});

test('each way it fails: the step and a code, the engine\'s sentence only in the window', async () => {
  // The person's name has an underscore: the reports' random ids are letters and digits (lib/flow-health.js newId), so one can never spell it by chance.
  const cases = [
    [[`google: no shared Google app at C:\\Users\\sam_x`, 'This copy came without its Google sign-in.'], 'browser', 'no-app'],
    [[OPENING, 'Sign-in did not complete: no answer within 5 minutes'], 'consent', 'timeout'],
    [[OPENING, 'Sign-in did not complete: Google did not answer (TimeoutError)'], 'consent', 'unreachable'],
    [[OPENING, 'Sign-in did not complete: admin_policy_enforced sam_x@example.com'], 'consent', 'refused'],
    [[OPENING, 'Nothing was allowed in the Google sign-in. Connect again and tick both boxes.'], 'consent', 'missing'],
    [[OPENING, 'Google returned no refresh token; remove Jobadabra and retry.'], 'consent', 'token'],
    [[OPENING, STORED, 'urllib.error.URLError: sam_x'], 'save', 'check'],
    [['Traceback sam_x@example.com'], 'browser', 'failed'],
  ];
  for (const [lines, step, reason] of cases) {
    const w = world(say => { lines.forEach(line => say(line)); return 1; });
    const answer = await w.connect();
    assert.deepEqual([answer.ok, answer.error], [false, lines.at(-1)]);
    assert.deepEqual(w.ends(), [['failed', step, reason]], reason);
    assert.ok(!JSON.stringify(w.sent).includes('sam_x'), 'no line leaves');
  }
});

test('Cancel in the window, and Cancel on Google\'s page, are cancelled and not failures; the next Connect works', async () => {
  let first = true;
  const w = world((say, cancel) => { say(OPENING); if (!first) return 0; first = false; cancel(); });
  assert.deepEqual(await w.connect(), {ok: false, cancelled: true, code: 'cancelled', error: 'Sign-in cancelled.'});
  assert.deepEqual(w.heard, [], 'a cancel is not a finished sign-in');
  assert.deepEqual(await w.connect({only: 'calendar'}), {ok: true});
  assert.deepEqual(w.ends().map(([outcome]) => outcome), ['cancelled', 'ok']); assert.equal(w.sent.at(-1).route, 'reconnect');
  const there = world(say => { say(OPENING); say('Sign-in did not complete: access_denied'); return 1; });
  assert.equal((await there.connect()).error, 'Sign-in did not complete: access_denied');
  assert.deepEqual(there.ends(), [['cancelled', 'consent', '']]);
});

test('refused before it began, or pressed twice: no attempt is reported for it', async () => {
  const gated = world(() => 0, {gate: () => ({ok: false, needsNotion: true})});
  assert.deepEqual(await gated.connect(), {ok: false, needsNotion: true}); assert.deepEqual(gated.sent, []);
  let finish;
  const w = world(() => new Promise(resolve => { finish = resolve; })), one = w.connect();
  assert.equal((await w.connect()).error, 'A Google sign-in is already waiting.');
  finish(0); await one;
  assert.equal(w.sent.length, 2);
});

test('the engine still says the words the codes are read from', () => {
  const engine = ['google.py', 'google_auth.py', 'google_scopes.py'].map(name => fs.readFileSync(new URL(`../../../../src/sources/${name}`, import.meta.url), 'utf8')).join('\n').replaceAll("\\'", "'");
  for (const words of [...ENDINGS.map(([said]) => said.replace('Sign-in did not complete: ', '')).filter(said => said && said !== 'access_denied'), 'Sign-in did not complete: ', OPENING.slice(0, 22), "Stored in this computer's secret store"]) assert.ok(engine.includes(words), words);
});
