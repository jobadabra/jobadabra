// The engine's runs must get the CLI the app itself finds. A saved path goes stale (a Claude Code reinstalled with another installer), the app's own screen
// still finds the new one and says ready, and the engine, which looks in fewer places (no .exe, no npm folder, no registry PATH on Windows), said "not installed"
// (Sentry JOBADABRA-APP-7D/7E, a Windows tester, 0.9.119).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import * as pipeline from '../../../lib/pipeline.js';

const storage = settings => ({settings: () => settings, saveSettings() {}, secret: () => '', path: name => path.join(os.tmpdir(), name)});
const exe = name => (process.platform === 'win32' ? `${name}.exe` : name);
/** A computer of its own: one folder on PATH holding the named programs. -> {env, at(name)} */
function computer(t, ...names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-binaries-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const name of names) fs.writeFileSync(path.join(dir, exe(name)), Buffer.from('4d5a', 'hex'));   // starts as a program does: Antigravity's finder passes over a script of another's
  return {env: {PATH: dir, HOME: dir, USERPROFILE: dir}, at: name => path.join(dir, exe(name))};
}
const gone = path.join(os.tmpdir(), 'engine-binaries-gone', 'claude');
const CASES = [
  ['Claude Code', 'claude', 'JOBADABRA_CLAUDE_BIN', 'cli', 'claudeCode'],
  ['Codex', 'codex', 'JOBADABRA_CODEX_BIN', 'codex', 'codex'],
  ['Antigravity', 'agy', 'JOBADABRA_AGY_BIN', 'antigravity', 'antigravity'],
];

for (const [name, file, variable, engine, record] of CASES) {
  test(`${name}: a saved path that is gone, or none, is replaced by the file the app finds now`, t => {
    const pc = computer(t, file);
    for (const saved of [{path: gone}, {}]) {
      assert.equal(pipeline.pipelineEnv(storage({aiEngine: engine, [record]: saved}), pc.env)[variable], pc.at(file));
    }
  });
  test(`${name}: a saved path that still exists is kept`, t => {
    const pc = computer(t, file), kept = computer(t, file);
    assert.equal(pipeline.pipelineEnv(storage({aiEngine: engine, [record]: {path: kept.at(file)}}), pc.env)[variable], kept.at(file));
  });
}

test('the web search on the person\'s own plan gets the file the app finds now, too', t => {
  const pc = computer(t, 'claude');
  const env = pipeline.pipelineEnv(storage({aiEngine: 'api', claudeCode: {path: gone, authenticated: true}}), pc.env);
  assert.deepEqual([env.JOBADABRA_PLAN_SEARCH, env.JOBADABRA_CLAUDE_BIN], ['claude', pc.at('claude')]);
});

test('an engine that runs on a key gets no CLI path', t => {
  const env = pipeline.pipelineEnv(storage({aiEngine: 'api'}), computer(t, 'claude', 'codex', 'agy').env);
  assert.deepEqual([env.JOBADABRA_CLAUDE_BIN, env.JOBADABRA_CODEX_BIN, env.JOBADABRA_AGY_BIN], [undefined, undefined, undefined]);
});
