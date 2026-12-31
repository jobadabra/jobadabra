// Gives an engine run the AI program the app itself finds, when the saved path to it is gone or was never saved.
// Why (30 Dec 2026, JOBADABRA-APP-7D/7E): the app said "ready" for a Claude Code it found, and the engine, which looks in fewer places (no .exe, npm folder or
// registry PATH on Windows), was handed the old path and said "not installed". One finder: the app's.
import fs from 'node:fs';
import {claudeBinary} from './claude-binary.js';
import {codexBinary} from './codex-cli.js';
import {antigravityBinary} from './antigravity-cli.js';

const PROGRAMS = [
  {variable: 'JOBADABRA_CLAUDE_BIN', engine: 'cli', search: 'claude', find: claudeBinary},
  {variable: 'JOBADABRA_CODEX_BIN', engine: 'codex', search: 'codex', find: codexBinary},
  {variable: 'JOBADABRA_AGY_BIN', engine: 'antigravity', find: antigravityBinary},
];

/** Fills the engine's program variables in `env` (the run's environment) from what the app finds in `parent`; a saved file that exists stays. */
export function useFoundBinaries(env, parent) {
  for (const {variable, engine, search, find} of PROGRAMS) {
    const used = env.JOBADABRA_AI_ENGINE === engine || (search && env.JOBADABRA_PLAN_SEARCH === search);
    if (!used || (env[variable] && fs.existsSync(env[variable]))) continue;
    const found = find(parent);
    if (found) env[variable] = found;
  }
}
