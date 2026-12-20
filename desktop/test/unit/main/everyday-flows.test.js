// Flow health of the application kit, the Gmail check and connecting the Chrome extension: what each ending is told as, and that only a code leaves.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {extensionConnected, extensionPressed, mailEnding, mailFlow, trackKit} from '../../../lib/everyday-flows.js';
import {FLOWS, startFlowHealth} from '../../../lib/flow-health.js';
import {JOB_STOPPED} from '../../../lib/run-failure.js';
import {MAIL_WORDS} from '../../../lib/run-result.js';

const listen = t => {
  const said = [];
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, now: () => 0, setTimer: () => 1, clearTimer() {},
    record: (kind, item) => said.push(item.act === 'start' ? `${item.flow} starts` : [item.flow, item.route, item.outcome, item.step, item.reason || ''].join(' ').trim())});
  t.after(() => startFlowHealth(null));
  return () => said.splice(0).filter(line => !line.endsWith('starts'));
};

test('a kit: drafted, its posting is gone, the app ended it, no internet, a crash; the engine\'s answer is passed on', async t => {
  const ends = listen(t);
  const run = (code, lines = []) => trackKit('you', async said => { said(code, lines); return {code}; });
  assert.deepEqual(await run(0), {code: 0});
  for (const [code, lines] of [[JOB_STOPPED, ['⚠️ Müller']], [null], [1, ['OSError: [Errno 11001] getaddrinfo failed']], [1, ['ValueError: Müller failed']]]) await run(code, lines);
  await assert.rejects(trackKit('batch', async () => { throw new Error('Müller'); }), /Müller/);
  assert.deepEqual(ends(), ['kit you ok draft', 'kit you failed draft no-posting', 'kit you cancelled draft', 'kit you handoff draft offline', 'kit you failed draft failed', 'kit batch failed draft failed']);
});

test('a kit paused by its engine sends a handoff for sign-in or a limit', async t => {
  const ends = listen(t);
  for (const stopped of ['signedOut', 'limit']) {
    await trackKit('you', async said => {
      const result = {ai: {engine: 'antigravity', answered: 0, stopped}};
      said(JOB_STOPPED, [], result);
      return {code: JOB_STOPPED, result};
    });
  }
  assert.deepEqual(ends(), ['kit you handoff draft ai-not-ready', 'kit you handoff draft ai-limit']);
});

test('a Gmail check: every reason the app tells the person is their turn, with a code the tracker knows; a crash is a failure, and so is a Gmail, Google or Notion that did not answer or an AI answer that could not be used', t => {
  const ends = listen(t);
  for (const problem of Object.values(MAIL_WORDS).flatMap(words => Object.values(words))) {
    const {outcome, reason} = mailEnding({ok: false, problem});
    assert.equal(outcome, /did not answer|could not be used/.test(problem) ? 'failed' : 'handoff', problem);
    assert.ok(FLOWS.mail.reasons.includes(reason), problem);
  }
  const check = record => { const flow = mailFlow('schedule'); flow.begin(); flow.end(record); };
  assert.deepEqual(mailEnding({ok: false, problem: MAIL_WORDS.google.unusable}), {outcome: 'failed', reason: 'ai-unusable'});   // APP-6H: Antigravity's answers
  check({ok: true}); check({ok: true, off: true}); check({ok: false, stopped: 'you'}); check({ok: false, problem: 'a new sentence'}); check({ok: false, log: ['ValueError: sam@example.com failed']});
  mailFlow('you').end({ok: true});   // joined a running check: that one tells it
  assert.deepEqual(ends(), ['mail schedule ok read', 'mail schedule handoff read not-connected', 'mail schedule cancelled read', 'mail schedule failed read failed', 'mail schedule failed read failed']);
});

test('the extension: the press ends when the extension reaches the app; pressed twice is one; one already connected starts nothing', t => {
  const ends = listen(t);
  extensionConnected();
  extensionPressed({opened: true, seen: true});
  extensionConnected();
  assert.deepEqual(ends(), []);
  extensionPressed({opened: true, seen: false});
  extensionPressed({opened: true, seen: false});
  extensionConnected();
  extensionConnected();
  extensionPressed({opened: false, seen: false});
  assert.deepEqual(ends(), ['extension store ok connect', 'extension store failed store no-browser']);
});

test('the extension: a press after the limit is a try of its own, and so is the first one after reports were switched on', t => {
  extensionPressed({opened: true, seen: false}, 0);   // no tracker yet: nothing is reported
  const starts = [];
  let hang = null, now = 1000;
  startFlowHealth({storage: {writeText() {}, readText: () => ''}, version: '1.0.0', track() {}, now: () => now, setTimer: fn => { hang = fn; return 1; }, clearTimer() {},
    record: (kind, item) => starts.push(item.act === 'start' ? 'start' : item.outcome)});
  t.after(() => startFlowHealth(null));
  extensionPressed({opened: true, seen: false}, 1000);
  now += FLOWS.extension.limitMs;
  hang();
  extensionPressed({opened: true, seen: false}, 1000 + FLOWS.extension.limitMs);
  extensionConnected();
  assert.deepEqual(starts, ['start', 'abandoned', 'start', 'ok']);
});

test('only an interrupted read during sleep is handed over as slept; an awake outage still fails', t => {
  const ends = listen(t);
  const problem = MAIL_WORDS.claude['silent-gmail'];
  for (const record of [{problem}, {problem, sleptMs: 5_000, awakeAfterSleepMs: 20 * 60_000}, {problem, sleptMs: 5_000, awakeAfterSleepMs: 0},
    {problem, sleptMs: 14_174_000, awakeAfterSleepMs: 36_000},
    {problem: MAIL_WORDS.claude.offline, sleptMs: 14_174_000, awakeAfterSleepMs: 5_000}, {problem, sleptMs: 14_174_000, awakeAfterSleepMs: 5_000, stopped: 'you'},
    {ok: true, sleptMs: 14_174_000}]) {
    const flow = mailFlow('schedule');
    flow.begin();
    flow.end(record);
  }
  assert.deepEqual(ends(), [...Array(3).fill('mail schedule failed read unreachable'), 'mail schedule handoff read slept',
    'mail schedule handoff read slept', 'mail schedule cancelled read', 'mail schedule ok read']);
});
