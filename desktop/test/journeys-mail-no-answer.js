// A Gmail check whose mail server does not answer, from the engine's read to what the app says and counts (Sentry JOB-PILOTTO-APP-5J, 14 Dec 2026); registered by journeys.test.js.
// The engine's real check (src/ai/mail.py) runs against a server on this computer, in a temporary data folder, with no AI, no Keychain and no real mailbox.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {awakeSinceWake, resetSleepForTests, sleptMs, watchSleep} from '../lib/awake.js';
import {mailEnding} from '../lib/everyday-flows.js';
import {notCheckedNotice} from '../lib/not-checked-notice.js';
import {MAIL_SKIPPED, mailProblem} from '../lib/run-result.js';
import {startSchedule} from '../lib/schedule.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const python = process.env.JOBADABRA_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
// The reader is the real one, with the app's own waits (30 s an ask, 1 s between two); the AI is a stand-in that is never asked, as no email arrives.
// Why (21 Dec 2026, red on Windows since 20 Dec): the test cut the wait to 1 s, so both asks shared 3 real seconds; on a busy runner the first took 4.26 s to time out and the second never went out.
// The check reads the test's clock instead: a silent ask costs exactly the wait the reader gave it, however long the runner took. Only the first `silent` asks really wait, 1 s each.
const CHECK = `
import sys
from unittest import mock
from src.ai import engine, mail
import time, urllib.request
from src.sources import gmail_truto
_open, _silent, _clock, _asks = urllib.request.urlopen, float(sys.argv[2]), [0.0], []
def _pass(seconds):
    _clock[0] += seconds
time.monotonic, time.sleep = lambda: _clock[0], _pass
def _ask(request, timeout):
    start = _clock[0]
    _asks.append(start)
    try:
        return _open(request, timeout=1 if len(_asks) <= _silent else timeout)
    except BaseException as error:
        if isinstance(getattr(error, 'reason', error), TimeoutError):
            _pass(timeout)
        print(f'ask: {start:.0f}s to {_clock[0]:.0f}s of the check, {error!r}', file=sys.stderr)
        raise
urllib.request.urlopen = _ask
reader = gmail_truto.GmailTruto('t' * 43, 'acc-1', site=sys.argv[1])
with mock.patch.object(mail, 'reader', return_value=reader), mock.patch.object(engine, 'client', return_value=object()):
    sys.exit(mail.main(['--no-calendar']))
`;

/** One whole check against a mail server that stays silent for its first `silent` requests -> {code, said, asked}. */
async function check(t, silent) {
  let asked = 0;
  // Why (14 Dec 2026, red main on 31931d38, Windows only): it answered and closed before the request's body had arrived; a body sent to a closed connection resets it, and the check
  // ended on that reset, not on a slow answer. The whole request is read first, as a real server does.
  const server = http.createServer((request, response) => {
    const silentNow = ++asked <= silent;
    request.resume().on('end', () => { if (!silentNow) response.setHeader('content-type', 'application/json').end(JSON.stringify({result: []})); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-mail-silent-'));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(home, {recursive: true, force: true}); });
  const env = {...process.env, JOBADABRA_DATA_DIR: home, CONFIG_DIR: home, JOBADABRA_STORE: 'sqlite', NOTION_TOKEN: '', PYTHONUTF8: '1'};
  // Why (31 Dec 2026): on a Mac whose python3 is the system's 3.9 these two failed on an assertion about the mail server, not about the Python.
  const [major, minor] = execFileSync(python, ['-c', 'import sys; print(*sys.version_info[:2])']).toString().trim().split(' ').map(Number);
  assert.ok(major === 3 && minor >= 10, `this scenario runs the engine, which needs Python 3.10 or newer; "${python}" is ${major}.${minor}. Put the repository's .venv/bin first on PATH, or set JOBADABRA_CHECK_PYTHON.`);
  const child = spawn(python, ['-c', CHECK, `http://127.0.0.1:${server.address().port}`, String(silent)], {cwd: root, env});
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { said += data; });
  const code = await new Promise(resolve => child.on('close', resolve));
  return {code, said, asked};
}

test('scenario: the mail server never answers: the check asks twice, ends normally and says Gmail did not answer; Flow health counts it', async t => {
  const {code, said, asked} = await check(t, Infinity);
  assert.equal(code, 0, said);
  assert.equal(asked, 2, `asked exactly twice: once more after the first silence, never a third time\n${said}`);
  assert.doesNotMatch(said, /Traceback/);
  const problem = mailProblem(said);
  assert.equal(problem, 'not checked: Gmail did not answer; it runs again later');
  assert.deepEqual(mailEnding({ok: false, problem}), {outcome: 'failed', reason: 'unreachable'}, 'a silent relay may be ours, so it is counted, not called the person\'s turn');
  const {title, body} = notCheckedNotice({id: 1, kind: 'mail', ok: false, problem}, 'en');
  assert.deepEqual([title, body], ['Gmail did not answer', 'It tries again at the next check.'], 'and the person is told who, and that nothing is asked of them');
});

test('scenario: the mail server is slow once: the check goes on as if nothing happened', async t => {
  const {code, said, asked} = await check(t, 1);
  assert.equal(code, 0, said);
  assert.ok(asked >= 2, `asked again after the silence\n${said}`);
  assert.equal(mailProblem(said), null);
  assert.match(said, /^Mail: 0 new email/m);
});

test('scenario: a scheduled Gmail check interrupted by sleep retries once after a steady wake and a connection', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  let now = new Date(2026, 11, 20, 12, 1).getTime(), online = true, mailBusy = false;
  t.mock.method(Date, 'now', () => now);
  const power = new EventEmitter();
  watchSleep(power, () => {}, () => now);
  t.after(resetSleepForTests);
  const sleep = ms => { power.emit('suspend'); now += ms; power.emit('resume'); };
  const advance = async ms => {
    now += ms;
    t.mock.timers.tick(ms);
    await new Promise(setImmediate);
  };
  const settings = {setupDone: true, schedule: {insights: 'off'}};
  let runs = 0;
  const schedule = startSchedule({settings: () => settings}, {search: async () => {}, mail: async () => {
    runs++;
    const sleepAtStart = sleptMs(now);
    sleep(4 * 3600_000);
    settings.lastMailAt = new Date(now).toISOString();
    return {run: {trigger: 'schedule', problem: mailProblem(runs === 1 ? 'Mail check skipped: Gmail did not answer' : 'Mail check skipped: no connection'),
      sleptMs: sleptMs(now) - sleepAtStart, awakeAfterSleepMs: awakeSinceWake(now)}};
  }}, power, {firstCheck: 0, clock: () => now, online: async () => online, mailBusy: () => mailBusy});
  t.after(() => schedule.stop());

  await advance(0);
  assert.equal(runs, 1);
  await advance(5000);
  sleep(3600_000);
  await advance(55_000);
  assert.equal(runs, 1, 'brief wake before sleeping again');
  online = false;
  await advance(60_000);
  assert.equal(runs, 1, 'awake but offline');
  online = true;
  mailBusy = true;
  await advance(60_000);
  assert.equal(runs, 1, 'a second caller is already checking Gmail');
  mailBusy = false;
  await advance(60_000);
  assert.equal(runs, 2, 'awake and online');
  await advance(60_000);
  assert.equal(runs, 2, 'the retry also slept but cannot schedule another retry');
});

test('scenario: a scheduled Gmail check that the person stopped gets no wake-up retry', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  let now = new Date(2026, 11, 20, 12, 1).getTime();
  const settings = {setupDone: true, schedule: {insights: 'off'}};
  let runs = 0;
  t.mock.method(Date, 'now', () => now);
  const schedule = startSchedule({settings: () => settings}, {search: async () => {}, mail: async () => {
    runs++;
    settings.lastMailAt = new Date(now).toISOString();
    return {run: {trigger: 'schedule', problem: MAIL_SKIPPED.offline, sleptMs: 3600_000, awakeAfterSleepMs: 0, stopped: 'you'}};
  }}, null, {firstCheck: 0});
  t.after(() => schedule.stop());
  t.mock.timers.tick(0);
  await new Promise(setImmediate);
  assert.equal(runs, 1);
  now += 20 * 60_000;
  t.mock.timers.tick(20 * 60_000);
  await new Promise(setImmediate);
  assert.equal(runs, 1);
});
