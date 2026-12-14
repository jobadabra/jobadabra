// The one reading of what stopped a run's AI, for every step (Find jobs, scoring, insight, kit, Add a job) and every place that says it: the pop-up, the system notice, the run's card, the lasting line on Jobs and Focus.
// The engine writes {engine, answered, stopped} in its result file (src/ai/outcome.py); a run kept before that, or run on GitHub, is read from the engine's own stop line, which names the engine that answered.
// Why (14 Dec 2026, owner: "why the user doesn't see the clear problem?"): a Gemini key over its quota was headlined as an Anthropic spending limit, and its pop-up said "12 steps did not finish".
// Pure: the main process uses it too. The Built-in AI's own limits are not here (lib/ai-caps.js has its dialog). Guard: test/unit/renderer/ai-stop.test.js.
import {ENGINE, isKeyEngine} from './ai-engines.js';

/** The engine's keys (src/ai/outcome.py REASONS, without builtIn) -> the catalog's key, for an API key and for a plan's program. */
const WORDS = {limit: ['aiStopLimitKey', 'aiStopLimitPlan'], freeLimit: ['aiStopFree'], credits: ['aiStopCredits'], refused: ['aiStopRefused'], signedOut: ['aiStopSignedOut'],
  missing: ['aiStopNoKey', 'aiStopMissing'], silent: ['aiStopSilent'], tooOld: ['aiStopOld'], unusable: ['aiStopUnusable']};
export const STOP_REASONS = Object.keys(WORDS);
const LINE = /^(?:⚠️\s*)?(?:Warning:\s*)?AI (?:stopped|limit reached): (.+)$/i;

// An older run's line: only one that names its engine is read, never a guess.
function fromLines(run) {
  for (const line of [run.problem, ...(run.log || []), ...(run.report || [])].filter(Boolean).map(String)) {
    const said = LINE.exec(line)?.[1], engine = said && /\bengine (\w+)/.exec(said)?.[1];
    if (!said || /\bfree-ai-/.test(said) || !ENGINE[engine]) continue;
    return {engine, reason: /key was refused/i.test(said) ? 'refused' : /not signed in/i.test(said) ? 'signedOut' : /credit balance/i.test(said) ? 'credits' : 'limit'};
  }
  return null;
}
/** What stopped this run's AI -> {engine, reason}, or null when nothing did (or it is the Built-in AI's own limit, or an engine this app does not know). */
export function aiStop(run) {
  if (!run || run.live || run.waiting) return null;
  if (!run.ai) return fromLines(run);
  return WORDS[run.ai.stopped] && ENGINE[run.ai.engine] ? {engine: run.ai.engine, reason: run.ai.stopped} : null;
}
const nameOf = engine => (isKeyEngine(engine) ? {api: 'Claude'}[engine] || ENGINE[engine].provider : ENGINE[engine].program);
/** A stop's words for the catalog (i18n/completion-notices.js stopReason): {key, name: who is meant, "Gemini" or "Antigravity"}. */
export function stopWords({engine, reason}) {
  const keys = WORDS[reason];
  return {key: (!isKeyEngine(engine) && keys[1]) || keys[0], name: nameOf(engine)};
}
