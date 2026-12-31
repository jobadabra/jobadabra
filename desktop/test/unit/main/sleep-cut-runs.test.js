// Guard: data — a run the computer's sleep cut off is made again and never told as a broken flow, while the same failure awake still is; one import of server results at a time; one kit per job.
// Why (A289, 24 Dec 2026, the owner's Mac on battery: about 5 minutes asleep, 8 s awake, for hours): "src hosted: the engine exited with status 1 before reporting a reason" (Sentry APP-74), "Application kit is
// broken" and "Run history update skipped: TimeoutError" (APP-75) reached the owner; three imports ran at once on one file, and one job's kit was drafted twice.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {networkAgain} from '../../../lib/network-up.js';
import {createReadiness} from '../../../lib/apply-readiness.js';
import {awakeAgain, resetSleepForTests, watchSleep, WAKE_SETTLE_MS} from '../../../lib/awake.js';
import {trackKit} from '../../../lib/everyday-flows.js';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {pullInbox} from '../../../lib/hosted-search.js';
import {namelessError, notForSentry} from '../../../lib/nameless.js';
import {errorLineOf, runFailure, sleepBreaks} from '../../../lib/run-failure.js';

// The last lines of run 9e8f820a46b9: the traceback's first line had scrolled out of the 30 kept.
const CLOSED = ['    raise RemoteDisconnected("Remote end closed connection without"', 'http.client.RemoteDisconnected: Remote end closed connection without response'];
const KIT = ['anthropic.APIConnectionError: Connection error.', 'Warning: the exit handlers did not end within 5 s: leaving without them (the one still running and those after it did not finish)'];

test('a connection the server closed is named by its error: quiet across a sleep, an error with its real name while awake', () => {
  assert.equal(errorLineOf(CLOSED), CLOSED[1]);
  assert.equal(notForSentry('run_failed', runFailure({code: 1, tail: CLOSED, slept: true})), true);
  const awake = runFailure({code: 1, tail: CLOSED});
  assert.equal(notForSentry('run_failed', awake), false);
  assert.equal(namelessError(awake.error), CLOSED[1], 'the report carries the cause');
  assert.equal(errorLineOf(['Senior Engineer: Acme', 'Enriched 100 of 100 job(s); 0 failed']), '', 'an ordinary line is still no error');
});

test('a warning a sleep makes is quiet; one more warning that is ours is not', () => {
  assert.equal(sleepBreaks(['Run history update skipped: TimeoutError']), true);
  assert.equal(sleepBreaks(['Run history update skipped: TimeoutError', 'Run history update skipped: KeyError']), false);
  assert.equal(sleepBreaks([]), false);
});

test('a kit draft: cut off by a sleep is "slept", the same error awake and our own crash across a sleep are failures', async t => {
  const said = [];
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, setTimer: () => 1, clearTimer() {}, record: (_, item) => { if (item.act === 'end') said.push(`${item.outcome} ${item.reason}`); }});
  t.after(() => startFlowHealth(null));
  for (const [lines, slept] of [[KIT, true], [KIT, false], [['KeyError: \'score\''], true]]) await trackKit('batch', async tell => { tell(1, lines, null, slept); });
  assert.deepEqual(said, ['handoff slept', 'failed failed', 'failed failed']);
});

test('a kit whose AI could not reach its server is the person\'s network, not a broken kit; any other crash of the program awake still is', async t => {
  const said = [];
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, setTimer: () => 1, clearTimer() {}, record: (_, item) => { if (item.act === 'end') said.push(`${item.outcome} ${item.reason}`); }});
  t.after(() => startFlowHealth(null));
  const cli = what => [`src.ai.providers.cli_base.CliError: Claude Code failed: ${what}`];
  for (const lines of [cli("API Error: Can't reach the API server \u2014 check your internet or DNS (ENOTFOUND)"), cli("API Error: Can't reach the API server (EAI_AGAIN)"), cli('API Error: 500 Internal server error'), cli('the answer named ENOTFOUND')]) {
    await trackKit('batch', async tell => { tell(1, lines, null, false); });
  }
  assert.deepEqual(said, ['handoff offline', 'handoff offline', 'failed failed', 'failed failed']);
});

test('after a sleep the draft waits for the network too, for at most half an hour, and Stop ends the wait', async () => {
  let now = 0, looks = 0;
  const wait = async ms => { now += ms; }, clock = () => now;
  await networkAgain(() => false, {up: async () => (looks += 1) === 4, wait, clock});
  assert.equal(looks, 4);
  now = 0;
  await networkAgain(() => false, {up: async () => false, wait, clock});
  assert.equal(now, 30 * 60_000);
  looks = 0;
  await networkAgain(() => looks > 1, {up: async () => { looks += 1; return false; }, wait, clock});
  assert.equal(looks, 2);
});

const JOB = {url: 'https://jobs.example.test/a', code: 'ab12', title: 'SRE', kit: false, posted_at: '2026-12-01'};
function step({answers = [{ok: true}], record = null, settled = async () => {}} = {}) {
  const asked = [];
  const readiness = createReadiness({storage: {settings: () => ({}), saveSettings() {}}, settled, readForm: async () => ({unreadable: true, why: 'timeout'}), match: async () => ({}), compare: async () => ({}),
    prepareKit: async (_code, _name, options) => { asked.push(options.again); return answers.shift(); }, call: async () => record});
  return {readiness, asked};
}

test('a kit cut off by a sleep is drafted once more after waking; a failure while awake is not; Stop during the wait drafts nothing', async () => {
  const cut = {ok: false, slept: true, error: 'cut'}, order = [];
  const again = step({answers: [cut, {ok: true}], settled: async () => { order.push('awake'); }});
  assert.equal((await again.readiness.applyReadiness(JOB)).kit.ok, true);
  assert.deepEqual([again.asked, order], [[true, false], ['awake']], 'the last try says its own failure');
  const awake = step({answers: [{ok: false, error: 'no posting'}]});
  assert.equal((await awake.readiness.applyReadiness(JOB)).kit.error, 'no posting');
  assert.equal(awake.asked.length, 1);
  const stopped = step({answers: [cut], settled: async () => { stopped.readiness.cancel(); }});
  assert.equal((await stopped.readiness.applyReadiness(JOB)).cancelled, true);
  assert.equal(stopped.asked.length, 1);
});

test('a schedule with an old list does not draft a kit the job got meanwhile; a person who asks for a new one gets it', async () => {
  for (const record of [{id: 'r1', stage: 'Kit ready'}, {id: 'r1', stage: 'Saved', next_step: '📝 Kit ready: review it, then Apply'}]) {
    const {readiness, asked} = step({record});
    assert.equal((await readiness.checkOne(JOB, {schedule: true})).kit.ok, true);
    assert.equal(asked.length, 0);
    await readiness.applyReadiness(JOB);
    assert.equal(asked.length, 1);
  }
  const none = step({record: {id: 'r1', stage: 'Saved'}});
  await none.readiness.checkOne(JOB, {schedule: true});
  assert.equal(none.asked.length, 1, 'a job without one still gets its kit');
});

test('waiting for the computer: through a dark wake and until the wake has settled', async t => {
  t.after(resetSleepForTests);
  resetSleepForTests();
  await awakeAgain(undefined, async () => assert.fail('no sleep was seen: no wait'));
  const power = new EventEmitter();
  watchSleep(power);
  t.mock.timers.enable({apis: ['Date'], now: 1e12});
  power.emit('suspend');
  let waits = 0;
  await awakeAgain(undefined, async () => { waits += 1; t.mock.timers.tick(5000); if (waits === 60) power.emit('resume'); });
  assert.equal(waits, 60 + WAKE_SETTLE_MS / 5000);
});

test('results from our servers are added by one run at a time, and its file stays until it ends', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-inbox-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  let settings = {hostedSearch: {on: true, email: 'a@example.com', after: 4}}, runs = 0;
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : ''), path: (...parts) => path.join(dir, ...parts)};
  const body = {ok: true, matches: [{id: 5, job: 'j', title: 'T', url: 'https://jobs.example.test/1'}]};
  const fetcher = async () => Response.json(body);
  const gate = Promise.withResolvers(), begun = Promise.withResolvers();
  const engine = async args => { runs += 1; begun.resolve(); await gate.promise; return {code: fs.existsSync(args[3]) ? 0 : 1, stdout: 'hosted merge: 1 new matches added'}; };
  const first = pullInbox(storage, engine, {fetcher});
  await begun.promise;
  assert.deepEqual(await pullInbox(storage, engine, {fetcher}), {ok: true, added: 0});
  gate.resolve();
  assert.equal((await first).added, 1);
  assert.equal(runs, 1);
  await pullInbox(storage, engine, {fetcher});
  assert.equal(runs, 2, 'the next look works again');
});
