// The pure parts of the daily AI user agent workflow: how big tonight's session is (from the broker's state), which commits changed since the last one, and the files its memory commit holds.
// Job: report health
// Why (3 Nov 2026, AI user agents 7/12; mac-07: "main's Search check runs since ~2 Nov show 'AI: claude / claude-haiku-5-5 (codex ran-out)' … if Codex ran out, run a smaller session (or skip and say so) rather than queue behind other CI AI"):
// the night asks the broker once, in one tiny call, who answers; Codex answering = the full session, Claude answering because Codex ran out = half of it, a broker that refuses = no session and the reason in the summary.
import fs from 'node:fs';
import path from 'node:path';
import {STEP_TOKENS} from './agent-steps.mjs';

export const FULL = {minutes: 20, calls: 120, steps: 100};
const HALF_FLOOR = {minutes: 5, calls: 30, steps: 30};
const MAX_MINUTES = 35;   // Why (3 Nov 2026, Gitar on 7/12): the session step has timeout-minutes 45 and the suite stops itself at its minute cap plus 5, so a repository variable above 40 would let Actions kill a working night before it writes anything.
const whole = value => (Number(value) > 0 ? Math.floor(Number(value)) : 0);

/**
 * Who answered the broker's ping: 'refused' (no answer), 'codex', 'codex-out' (explicit `ran-out` quota), 'codex-failed' (`failed` or `cut`), 'codex-busy' (only `overloaded`), 'codex-unavailable' (another Codex fallback), or 'other' (nothing said about Codex).
 * Why (5 Nov 2026, a8's broker change via mac-32): a capacity blip at the first call must not give a half session labelled "Codex ran out".
 */
export function engineState(answer) {
  if (!answer || answer.ok === false) return 'refused';
  if (answer.engine === 'codex') return 'codex';
  const codex = (answer.fellBack || []).filter(item => item.engine === 'codex');
  if (!codex.length) return 'other';
  // Why (8 Dec 2026, owner, ny): failed Codex calls halved the night as "ran out"; only the broker's explicit quota reason warrants that cut.
  if (codex.some(item => item.why === 'ran-out')) return 'codex-out';
  if (codex.some(item => ['failed', 'cut'].includes(item.why))) return 'codex-failed';
  return codex.every(item => item.why === 'overloaded') ? 'codex-busy' : 'codex-unavailable';
}

/**
 * Tonight's session size. `vars` are the repository variables (minutes, calls, steps; empty = FULL). -> {skip, reason, minutes, calls, steps, note}.
 * Codex out: half of each, never below the floor; a refusing broker: skip with the reason. The note is one line for the job summary.
 */
export function capsFor(state, vars = {}, detail = '') {
  const base = {minutes: Math.min(MAX_MINUTES, whole(vars.minutes) || FULL.minutes), calls: whole(vars.calls) || FULL.calls, steps: whole(vars.steps) || FULL.steps};
  if (state === 'refused') return {skip: true, reason: detail || 'the AI broker did not answer', ...base, note: `No session tonight: ${detail || 'the AI broker did not answer'}.`};
  // Why (7 Nov 2026, #3378): the steps a night may plan depend on what a step costs on the engine that answered (1k resumed on Codex, 9k on Claude), so the session gets that number and sizes its goals from it (lib/agent-steps.mjs).
  const step_tokens = state === 'codex' ? STEP_TOKENS.resumed : STEP_TOKENS.stateless;
  if (state !== 'codex-out') return {skip: false, reason: '', ...base, step_tokens, note: {codex: 'Codex answers: the full session.', 'codex-busy': 'Codex was at capacity at the first call: the full session (each call tries Codex first).', 'codex-failed': 'Codex failed at the first call: the full session (each call tries Codex first).', 'codex-unavailable': 'Codex was unavailable at the first call: the full session (each call tries Codex first).'}[state] || 'Another engine answers: the full session.'};
  const half = key => Math.max(HALF_FLOOR[key], Math.floor(base[key] / 2));
  return {skip: false, reason: '', minutes: half('minutes'), calls: half('calls'), steps: half('steps'), step_tokens, note: 'Codex ran out of quota: a half session on the engine that answers.'};
}

/** The git arguments listing the commits since the last session (`last` = its commit from the memory branch; none = the last 30), in the shape lib/agent-knowledge.mjs changedSince reads. */
export const changedLogArgs = last => ['log', '--format=@@%H%x09%s', '--name-only', last ? `${last}..HEAD` : '-30'];

/** The commit of the last session recorded on the memory branch (last.json), or '' on a first night or an unreadable file. */
export function lastSessionCommit(dir) {
  try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'last.json'), 'utf8')).sha || ''); } catch { return ''; }   // Why (3 Nov 2026): a first night has no file; a damaged one only widens the changed-since list to the last 30 commits.
}

/** The files of tonight's memory commit. Partial runs keep notes/pending work but omit last.json, preserving the completed-night checkpoint already on the branch. */
export function memoryCommitFiles(out, {sha, today, complete = true}) {
  const files = {};
  const walk = (folder, prefix) => {
    for (const entry of fs.readdirSync(folder, {withFileTypes: true})) {
      if (entry.isDirectory()) walk(path.join(folder, entry.name), `${prefix}${entry.name}/`);
      else files[`${prefix}${entry.name}`] = fs.readFileSync(path.join(folder, entry.name), 'utf8');
    }
  };
  if (fs.existsSync(out)) walk(out, '');
  if (complete) files['last.json'] = `${JSON.stringify({sha, at: today}, null, 1)}\n`;
  return files;
}

/** Whether every planned goal returned a final verdict, allowing the completed-night checkpoint to advance. Legacy unfunded lists override the old misleading goals label. */
// Why (7 Nov 2026, run 42327808352): budget sizing stopped before four goals without refusing a call; its old `goals` label advanced the checkpoint anyway. Only a plan with final verdicts may advance it.
export const nightWorked = session => Boolean(session) && ['goals', 'done'].includes(session.stopped) && !session.unfunded?.length && !(session.goals || []).some(goal => goal.verdict === 'not-started');
