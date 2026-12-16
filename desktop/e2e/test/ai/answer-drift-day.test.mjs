// Guard: money — a second drift run on a measured UTC day must not ask the broker, and a lane cap spent elsewhere must not turn the night red.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {main} from '../../answer-drift.mjs';

const env = {CI: 'true', GITHUB_ACTIONS: 'true', ACTIONS_ID_TOKEN_REQUEST_URL: 'http://oidc.invalid', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't', GITHUB_RUN_ID: '2'};
const now = () => new Date('2026-12-16T15:36:00Z');

function folder(history) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drift-day-'));
  const file = path.join(dir, 'history.json');
  fs.writeFileSync(file, JSON.stringify(history));
  return {file, out: path.join(dir, 'out')};
}

test('a day already measured is skipped with no broker call', async () => {
  const {file, out} = folder([{runId: '1', day: '2026-12-16', complete: true, observations: [], fingerprints: {}}]);
  let calls = 0;
  const report = await main(['--live', '--history', file, '--out', out], {env, now, ask: async () => { calls++; return {ok: false, status: 'capped'}; }});
  assert.equal(calls, 0);
  assert.equal(report.verdict.state, 'skipped');
  assert.match(fs.readFileSync(path.join(out, 'ai-answer-drift.md'), 'utf8'), /already measured by run 1/);
});

test('the lane cap spent by another run is skipped when yesterday was measured, red when not', async () => {
  const capped = async () => ({ok: false, status: 'capped', detail: 'broker: budget:daily 24 of 24 calls (drift)'});
  const recent = folder([{runId: '1', day: '2026-12-15', complete: true, observations: [], fingerprints: {}}]);
  const skipped = await main(['--live', '--history', recent.file, '--out', recent.out], {env, now, ask: capped});
  assert.equal(skipped.verdict.state, 'skipped');
  assert.match(skipped.notice, /skipped: budget/);
  const old = folder([{runId: '1', day: '2026-12-12', complete: true, observations: [], fingerprints: {}}]);
  const red = await main(['--live', '--history', old.file, '--out', old.out], {env, now, ask: capped});
  assert.equal(red.verdict.state, 'incomplete');
});
