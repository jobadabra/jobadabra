// What the app shows or reports as "the error" of an engine run, on the recorded run of 14 Dec 2026 (0.9.55): "Add a job" said "Cronjob run logged: store:cron_runs/…" in red,
// because the AI failed, the crash was on stderr and the run's bookkeeping line was the last one on stdout. The screen shows plain words, the report the exception line; neither shows bookkeeping.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {runFailure, UNSAID_EXIT} from '../../../lib/run-failure.js';
import {saidLine} from '../../../lib/pipeline-lines.js';

const recorded = JSON.parse(fs.readFileSync(new URL('../../fixtures/add-job/ai-failed.json', import.meta.url), 'utf8'));
const {stdout, stderr} = recorded, all = [...stdout, ...stderr];
const CRASH = stderr.at(-1);

test('a run that only left its bookkeeping said nothing to the person', () => {
  assert.equal(saidLine(stdout.join('\n')), '', 'stdout alone, as importJob reads it');
  assert.equal(saidLine(all), '', 'both streams, as the interview commands read them');
  assert.equal(saidLine(['Reading the posting', ...all]), '', 'the step before a crash is not its answer');
});

test('the run\'s own last line is its answer, whatever bookkeeping follows or surrounds it', () => {
  const noise = [...stdout, 'Job logged: {"page_id": "p"}', 'Warning: one feed was slow', 'Run counts: looked=1 matches=1', '{"ok": true}'];
  assert.equal(saidLine(['Added · Example role — Example GmbH · fit 81/100', ...noise]), 'Added · Example role — Example GmbH · fit 81/100');
  assert.equal(saidLine([...noise, '⚠️ This page could not be read: it has no posting text.']), '⚠️ This page could not be read: it has no posting text.');
  assert.equal(saidLine(''), '');
});

test('a failed run is reported by the exception that ended it, not by a line after it or a run link', () => {
  const label = tail => runFailure({code: 1, timedOut: false, tail}).error;
  assert.equal(label(all), CRASH);
  assert.equal(label([...all, 'Warning: 2 uploads failed', 'Cronjob run logged: https://app.notion.com/p/Add-a-job-failed-abc']), CRASH);
  assert.equal(label(['Cronjob run logged: https://app.notion.com/p/Add-a-job-failed-abc']), UNSAID_EXIT, 'a link is not an error line');
});
