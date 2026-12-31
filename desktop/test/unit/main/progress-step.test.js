// The "what it is doing now" words of a running task (Actions banner, Recent activity) come from the engine's output lines. A Python crash prints a traceback and an
// exception line while the run's row is still being closed: those are not a step (2 Oct 2026: "Insight is running · ModuleNotFoundError: No module named 'anthropic'").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isProgressStep} from '../../../lib/pipeline.js';
import {saidLine} from '../../../lib/pipeline-lines.js';

test('an engine progress line is a step', () => {
  for (const line of ['Searching job boards…', 'Checking employer career pages, then reading and scoring new jobs…', 'Scoring 12 jobs', 'Errors found: 0 feeds failed'])
    assert.equal(isProgressStep(line), true, line);
});
test('a traceback line, an exception line, an indented line or a warning is not', () => {
  for (const line of ['Traceback (most recent call last):', "ModuleNotFoundError: No module named 'anthropic'", 'anthropic.AuthenticationError: Error code: 401',
    'KeyError: 3', 'SystemExit: 1', '  File "x.py", line 3, in <module>', 'Warning: Notion was busy', 'Cronjob run logged: https://app.notion.com/p/abc', 'x'.repeat(130),
    'Claude Code haiku: answered in 146 s (model 145 s, Claude Code itself 1 s; turns 2; reported 145 s)'])
    assert.equal(isProgressStep(line), false, line);
});

// Why (#3923, 12 Nov 2026): the bottom bar showed "Run counts: looked=61300 matches=17 scored=5 g…"; the engine's machine lines are the Find card's numbers, never a step.
test('a machine line (Run counts, Stage, Stages) is not a step, so the bar keeps the last readable one', () => {
  for (const line of ['Run counts: looked=1 matches=1 scored=1 good=1', 'Run counts: looked=61300 matches=17 scored=5 good=2', 'Stages: EURES read 200 · kept 40 · ai_no 60', 'Stage: EURES read https://example.com/job/1'])
    assert.equal(isProgressStep(line), false, line);
});

// The log's line behind a plain warning (src/ai/providers/contract.py detail) showed on Jobs as the search's step (31 Dec 2026, AI signed out).
test('the technical line behind a warning is not a step, and not what a run said', () => {
  const line = 'Technical: sources: CliLimitError (Claude Code is not signed in)';
  assert.equal(isProgressStep(line), false);
  assert.equal(saidLine(['Scoring 12 jobs', line]), 'Scoring 12 jobs');
});

// The watchdog says how long a run was silent: minutes for a real run (15 min limit), seconds for the end-to-end journey's shortened limit ("no output for 0 min" said nothing).
import {quietText} from '../../../lib/pipeline.js';
test('the silence is told in seconds when short and in minutes when long', () => {
  assert.equal(quietText(12000), '12 s');
  assert.equal(quietText(89000), '89 s');
  assert.equal(quietText(15 * 60 * 1000 + 4000), '15 min');
  assert.equal(quietText(90 * 1000), '2 min');
});
