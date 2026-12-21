// Guard: release — a step that fails while its suite armed an AI refusal on purpose is told by its own reason and stays a product failure; without this a real break on main reads "the AI refused (400)" and is
// skipped as the test environment's (triage.mjs), and the alert never says what broke.
// Why (bug D15, owner's Telegram of 21 Dec 2026, 11:01, "main is red on apply"): run 50709809629 said "the AI refused (400) 10 times, first at … (the suite armed the stub no-answer on purpose: …); the step then
// failed: the app refused to start Full automation: No job to apply to yet. Press Find jobs first."
// Job: report health
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {STUBBED} from '../../lib/ai-proxy.mjs';
import {refusalNote} from '../../lib/ai-refused.mjs';
import {failureRecords} from '../../lib/artifacts.mjs';
import {createRunner} from '../../lib/runner.mjs';

const REASON = 'the app refused to start Full automation: No job to apply to yet. Press Find jobs first.';
function profileWithRefusals(t) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-armed-refusal-'));
  t.after(() => fs.rmSync(profile, {recursive: true, force: true}));
  fs.mkdirSync(path.join(profile, 'logs'));
  fs.writeFileSync(path.join(profile, 'logs', 'engine.log'), `2026-12-21T01:49:15.621Z ---- python -m src.ai\n${'anthropic.BadRequestError: Error code: 400\n'.repeat(10)}`);
  return profile;
}

test('a refusal the suite armed on purpose is never the reason: the step says what broke, and it is not the environment', async t => {
  const profile = profileWithRefusals(t), had = [...STUBBED];
  STUBBED.add('no-answer');
  t.after(() => { STUBBED.clear(); had.forEach(mode => STUBBED.add(mode)); });
  const runner = createRunner(() => ({profile, keepLogs: async () => {}, shot: async () => {}}), {keepGoing: true});
  await runner.run('Full automation presses Submit once on its own', async () => { throw new Error(REASON); });
  const [record] = failureRecords('apply', runner.results);
  assert.equal(record.message, REASON);
  assert.equal(record.environment, undefined, 'a real failure is filed, never skipped as the test environment\'s');
});

test('a refusal nobody armed still comes first: there the refusal is the cause', t => {
  assert.match(refusalNote(profileWithRefusals(t), new Set()), /^the AI refused \(400\) 10 times, first at 2026-12-21T01:49:15\.621Z$/);
});
