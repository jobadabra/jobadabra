// Which AI engine a person's settings mean, without loading any engine's adapter (lib/ai/index.js holds the adapters and re-exports this).
// Why (30 Dec 2026, server prepares): the engine's name is needed by the CV and letter code our servers run too; guard test/guards/rules/document-code-stands-alone.test.js.

/** The engines' names, in the order of lib/ai/index.js ENGINES (the guard holds the two equal). */
export const NAMES = ['api', 'cli', 'openai', 'codex', 'gemini', 'antigravity', 'openrouter'];

// The engine for this user: what they chose; an install that had an Anthropic key before the choice existed keeps 'api' (nothing is
// migrated); nothing chosen and no key: null (the wizard asks). keys: {ANTHROPIC_API_KEY, …} (keysOf) presence or values.
export function chosen(settings = {}, keys = {}) {
  if (NAMES.includes(settings.aiEngine)) return settings.aiEngine;
  return keys.ANTHROPIC_API_KEY ? 'api' : null;
}
