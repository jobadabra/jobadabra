// The AI keys the app may hold, by name, and the environment without them: what each command-line engine (Claude Code, Codex, Antigravity) is started with, so it runs on
// the person's own sign-in and no key of theirs reaches another company's program. A new engine's key is added here. Mirror: src/ai/providers/cli_base.py AI_KEYS.
// Guarded by test/unit/main/ai-engines-more.test.js (every key of ENGINES is dropped).
export const AI_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'OPENROUTER_API_KEY'];
const ALSO = ['ANTHROPIC_BASE_URL', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'GOOGLE_API_KEY'];

/** A copy of env without any AI key or AI address the app sets. */
export function withoutAiKeys(env = process.env) {
  const out = {...env};
  for (const name of [...AI_KEYS, ...ALSO]) delete out[name];
  return out;
}
