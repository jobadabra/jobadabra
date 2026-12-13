// The Monday report's last block: which feature not tried yet, or which Profile fact, the engine names there (src/ai/try_line.py owns the words).
// Why (owner, 13 Dec 2026): docs/superpowers/plans/2026-12-13-feature-discovery.md; a line in a message the person gets anyway, never a message of its own.
// Invariants: only for the engine run that may make the report (the day's insight, on the engine's Monday); only a fixed name and a count are passed; it counts as shown only once
// the engine says the report was sent with it; a pick that fails or is slow gives no line and never holds the run.
// Guard: test/unit/main/weekly-line.test.js.
const SENT = /^Weekly line sent: [a-z_]+\s*$/m;
const WAIT_MS = 5000;   // Why (13 Dec 2026): the Profile may be read from Notion; a scheduled run never waits longer than this for a line it can do without
const NONE = {env: {}, after: () => {}};
let source = null;
/** lib/discovery-handlers.js: {pick() -> {name, env} or null, sent(name)}; null in the demo and in picture runs. */
export const setWeekly = given => { source = given; };

const makesReport = args => args.includes('--insight') || (args[args.indexOf('--mode') + 1] === 'insight' && args.includes('--if-due'));

/** For an engine run's `args`: {env, after(stdout)}: the variable to pass, and the finished run's output to look at. Nothing on any other day or run.
 * Why not a line handler: Stop knows a task's command by its own handler (lib/pipeline-run.js `owner`), so wrapping it would leave the run without Stop. */
export async function weeklyLine(args, {now = new Date(), waitMs = WAIT_MS} = {}) {
  if (!source || now.getUTCDay() !== 1 || !makesReport(args)) return NONE;
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(resolve, waitMs, null); });
  const asked = source, picked = await Promise.race([Promise.resolve().then(() => asked.pick()).catch(() => null), late]);
  clearTimeout(timer);
  if (!picked) return NONE;
  return {env: {JOBADABRA_TRY: picked.env}, after: stdout => { if (SENT.test(String(stdout || ''))) asked.sent(picked.name); }};
}
