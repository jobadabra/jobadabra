// Prints the before/after pair's AI chain: the subscription with more of its week free goes first, the other backs it up (JOBADABRA_CHECK_CHAIN).
// Why (owner, 2 Dec 2026, asked via AskUserQuestion: "It should use whatever has more free/available credits. Or Whatever is not used at all. But if both
// codex and claude have credits, it should work the same with any of them"): #4453's pair asked Codex first while Claude's week was 2% used.
// Each engine's room is measured against its own line in the AI broker (Codex to 100% of its week, Claude to 90%: the broker's /health `lines`).
import {pathToFileURL} from 'node:url';
import {BROKER_URL} from '../../desktop/e2e/lib/broker-client.mjs';

export const DEFAULT_CHAIN = 'codex,claude';   // the pair's chain before this choice, kept when the broker's health cannot be read

/** Claude's week used, in percent, read as tools/persona-search/recording_room.py claude_week reads it: the broker's lines.claudeWeek first, else the
 * CLI's sevenDay window while it has not reset; unknown or reset = 0 (Claude may start, as the broker reads it); NaN when the broker says nothing of Claude. */
export function claudeUsed(health, now = Date.now()) {
  const lines = health?.lines || {};
  if (lines.claudeWeek) return Number.isFinite(lines.claudeWeek.usedPercent) ? lines.claudeWeek.usedPercent : 0;
  const claude = (health?.chain || []).find(engine => engine?.name === 'claude');
  if (!claude?.configured || !claude.limits) return NaN;
  const {utilization, resetsAt} = claude.limits.sevenDay || {};
  return Number.isFinite(utilization) && utilization >= 0 && utilization <= 1 && Number.isFinite(resetsAt) && resetsAt * 1000 > now ? 100 * utilization : 0;
}

/** Room left in each subscription's week, in percent points of its line, from the broker's GET /health body; null when the body does not say. */
export function room(health, now = Date.now()) {
  const codexUsed = Number(health?.limits?.usedPercent);
  const codexLine = Number(health?.lines?.week?.pr ?? 100);
  const claudeNow = claudeUsed(health, now);
  const claudeLine = Number(health?.lines?.claude ?? 90);
  if (![codexUsed, codexLine, claudeNow, claudeLine].every(Number.isFinite)) return null;
  return {codex: codexLine - codexUsed, claude: claudeLine - claudeNow};
}

/** The chain whose first engine has more room; Codex first on a tie (the broker's own order) or when the room is unknown. */
export function chainFor(health, now = Date.now()) {
  const left = room(health, now);
  return left && left.claude > left.codex ? 'claude,codex' : DEFAULT_CHAIN;
}

async function main() {
  try {
    const response = await fetch(`${BROKER_URL(process.env)}/health`, {signal: AbortSignal.timeout(15000)});
    const health = response.ok ? await response.json() : null;
    const left = room(health);
    console.error(`free-chain: room codex ${left ? left.codex.toFixed(1) : '?'} · claude ${left ? left.claude.toFixed(1) : '?'} (percent points of each line)`);
    console.log(chainFor(health));
  } catch (error) {
    console.error(`free-chain: health not read (${String(error?.message || error).slice(0, 120)}); ${DEFAULT_CHAIN}`);
    console.log(DEFAULT_CHAIN);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
