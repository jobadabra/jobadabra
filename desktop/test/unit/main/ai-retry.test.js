// A busy AI on the day's insight is asked again by itself, later each time and at most 3 times a day; our own daily limit never is (owner, 14 Dec 2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {nextTry, retryDue, taken} from '../../../lib/ai-retry.js';
import * as pipeline from '../../../lib/pipeline.js';
import {insightEnded} from '../../../lib/pipeline-tasks.js';
import {insightDue} from '../../../lib/schedule.js';
import {notice} from '../../../lib/run-history.js';
import {aiLimitHead, runPill} from '../../../renderer/run-status.js';
import {runTone} from '../../../renderer/toast-tone.js';

const now = Date.UTC(2026, 11, 14, 5, 7), busy = ['anthropic.RateLimitError: Error code: 429 - busy'];
const capped = ['AI limit reached: Anthropic API cannot go on (HTTP 429 free-ai-day, model claude-haiku-5-5, engine api, said "You reached today\'s Free AI use.")'];

test('15, 30, 60 minutes, then no more that day; the next day starts again', () => {
  let kept = null, at = now;
  for (const minutes of [15, 30, 60]) {
    kept = nextTry({ok: false}, busy, kept, at);
    assert.equal(Date.parse(kept.at) - at, minutes * 60000);
    assert.equal(retryDue(kept, Date.parse(kept.at) - 1), false);
    at = Date.parse(kept.at);
    assert.equal(retryDue(kept, at), true);
  }
  assert.equal(nextTry({ok: false}, busy, kept, at), null);
  assert.equal(nextTry({ok: false}, busy, kept, at + 86400000).tries, 1);
});

test('only a busy AI: not our daily limit, not a stop, not a success, not another error', () => {
  for (const [run, log] of [[{ok: false}, capped], [{ok: false}, [...busy, ...capped]], [{ok: false, stopped: 'you'}, busy], [{ok: true}, busy], [{ok: false}, ['KeyError: x']]]) assert.equal(nextTry(run, log, null, now), null);
});

test('a kept try makes the insight due again the same day', () => {
  const settings = {setupDone: true, lastInsightAt: new Date(now).toISOString(), insightRetry: nextTry({ok: false}, busy, null, now)};
  assert.equal(insightDue(settings, now + 14 * 60000), false);
  assert.equal(insightDue(settings, now + 15 * 60000), true);
});

test('the notice and the card say when, as news and not as a failure', () => {
  const run = {id: 1, kind: 'insight', ok: false, log: busy, retryAt: new Date(now).toISOString()};
  assert.equal(notice(run).title, 'Insight is waiting for the AI');
  assert.match(notice(run).body, /tries again by itself at \d/);
  assert.match(aiLimitHead(run, 'Insight').hint, /Next automatic try/);
  assert.equal(runTone(run), 'info');
  assert.equal(runPill(run)[0], 'Tries again');
});

test('our Built-in AI daily limit says its own words and the way on, never "wait a few minutes"', () => {
  for (const ok of [true, false]) {
    const head = aiLimitHead({kind: 'insight', ok, log: capped}, 'Insight');
    assert.match(`${head.summary} ${head.hint}`, /today's Built-in AI.*resets tomorrow/);
    assert.deepEqual([head.fix.view, head.fix.url], ['settings', undefined]);
  }
  assert.equal(aiLimitHead({kind: 'search', ok: true, log: capped}), null, 'a search that still found jobs is not "could not finish"');
  assert.match(notice({id: 1, kind: 'insight', ok: true, warned: true, result: 'Insight paused', log: capped}).body, /Built-in AI limit/);
});

// Why (14 Dec 2026, Claude review of #4713): the decision read ok and stopped from the record before the queue had set them, so a run that worked after one busy answer, or one the person stopped, was started again. The clock is pinned to midday: from 23:45 to 00:00 UTC the next try is on the next day and rightly not made, which failed this test (22 Dec 2026, #5250).
test('the real queue hands over the outcome: a failed busy insight is asked again, one that worked or was stopped is not', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-22T12:00:00Z'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-retry-')), files = {};
  let settings = {};
  const storage = {files, settings: () => settings, secret: () => '', saveSettings: patch => { settings = {...settings, ...patch}; }, path: (...parts) => path.join(dir, ...parts),
    readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }};
  const ask = (code, onLine = () => {}) => { settings = {}; return pipeline.task(storage, 'insight', ['timeit', '-n', '1', '-r', '1', code], onLine, 'schedule', {ended: insightEnded(storage)}); };
  const says = "print('anthropic.RateLimitError: Error code: 429 - busy', flush=True)";

  const failed = await ask(`${says}; raise SystemExit(1)`);
  assert.equal(failed.ok, false);
  assert.equal(failed.run.retryAt, settings.insightRetry.at);

  const worked = await ask(says);
  assert.equal(worked.ok, true);
  assert.deepEqual([worked.run.retryAt, settings.insightRetry], [undefined, null]);

  const stopped = await ask(`${says}; import time; time.sleep(30)`, line => { if (line.includes('429')) setImmediate(() => pipeline.stopTask()); });
  assert.equal(stopped.run.stopped, 'you');
  assert.deepEqual([stopped.run.retryAt, settings.insightRetry], [undefined, null]);
});

test('the try a run makes is no longer due while that run is going, and the day\'s count stays', () => {
  const kept = nextTry({ok: false}, busy, null, now), at = Date.parse(kept.at);
  assert.equal(retryDue(kept, at), true);
  assert.equal(retryDue(taken(kept), at), false);
  assert.equal(nextTry({ok: false}, busy, taken(kept), at).tries, 2);
  assert.equal(taken(null), null);
});
