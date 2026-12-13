// The facts every screen and handler needs about each AI engine, in one table: its family, its key's name or its plan's program, and where its words are.
// Why (14 Dec 2026, owner: "add also Google (Gemini / Antigravity) ... and OpenRouter"): the same lists (which engines have a key, which run on a plan) were
// written by hand in a dozen files, and a new engine missing from one of them read as "Claude API key". The adapters are lib/ai/index.js ENGINES; a test keeps the two equal.
// Pure, no words of its own: the main process imports it too. Guarded by test/unit/renderer/ai-engines-choice.test.js.
export const ENGINE = {
  api: {family: 'claude', key: 'ANTHROPIC_API_KEY', name: 'aiSwitch.claudeKey', provider: 'Anthropic', check: 'checkAnthropic'},
  cli: {family: 'claude', program: 'Claude Code', notice: 'claudeCodeNotice', record: 'claudeCode'},
  openai: {family: 'openai', key: 'OPENAI_API_KEY', name: 'aiSwitch.openaiKey', provider: 'OpenAI', check: 'checkOpenAI'},
  codex: {family: 'openai', program: 'Codex', notice: 'codexNotice', record: 'codex'},
  gemini: {family: 'google', key: 'GEMINI_API_KEY', name: 'aiEngines.geminiKey', provider: 'Gemini', check: 'checkGemini'},
  antigravity: {family: 'google', program: 'Antigravity', notice: 'antigravityNotice', record: 'antigravity'},
  openrouter: {family: 'openrouter', key: 'OPENROUTER_API_KEY', name: 'aiEngines.openrouterKey', provider: 'OpenRouter', check: 'checkOpenRouter'},
};
export const ENGINE_IDS = Object.keys(ENGINE);
const ids = test => ENGINE_IDS.filter(id => test(ENGINE[id]));
export const KEY_ENGINES = ids(one => one.key);
export const PLAN_ENGINES = ids(one => one.program);
/** Does this engine run on a key the person pastes (pay per use)? */
export const isKeyEngine = id => !!ENGINE[id]?.key;
/** Does this engine run through a program on this computer, on the person's own plan? */
export const isPlanEngine = id => !!ENGINE[id]?.program;
/** The families in the order the cards show them. */
export const FAMILIES = ['claude', 'openai', 'google', 'openrouter'];
// {family: engine id}: the family's API key engine, and its plan's (OpenRouter has no plan).
export const API_OF = Object.fromEntries(KEY_ENGINES.map(id => [ENGINE[id].family, id]));
export const CLI_OF = Object.fromEntries(PLAN_ENGINES.map(id => [ENGINE[id].family, id]));
/** The engine whose key has this name ('GEMINI_API_KEY' -> 'gemini'); '' for another secret. */
export const engineOfKey = secret => KEY_ENGINES.find(id => ENGINE[id].key === secret) || '';
