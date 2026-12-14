// Owns: the version number of the AI tool a person runs on this computer (Antigravity, Claude Code, Codex), for the search report (lib/search-report.js ai_version).
// Why (15 Dec 2026, owner: "Yes, add both"): Antigravity before 1.2.1 cannot be used, and nothing told us which one a person whose searches scored nothing had.
// Invariant: only digits leave (x.y.z), never the tool's other words; it asks `--version` only, so it signs in nowhere and spends nothing. Guard: test/unit/renderer/search-report.test.js.
import {execFile} from 'node:child_process';
import {claudeBinary} from '../apply.js';
import {antigravityBinary} from './antigravity-cli.js';
import {codexBinary} from './codex-cli.js';
import {withoutAiKeys} from './keys.js';

const BINARIES = {antigravity: antigravityBinary, cli: claudeBinary, codex: codexBinary};

/** The version of the tool behind `engine` ('antigravity', 'cli' or 'codex') as 'x.y.z'; '' for an engine that is no tool here, one not found, or one that does not say. Never throws. */
export async function toolVersion(engine, {binaries = BINARIES, run = execFile} = {}) {
  try {
    const file = await binaries[engine]?.();
    if (!file) return '';
    const said = await new Promise(resolve => run(file, ['--version'], {timeout: 15000, windowsHide: true, env: withoutAiKeys()}, (error, stdout) => resolve(error ? '' : String(stdout || ''))));
    return /\d{1,4}\.\d{1,4}\.\d{1,4}/.exec(said)?.[0] || '';
  } catch { return ''; }
}
