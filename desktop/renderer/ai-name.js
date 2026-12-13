// The name of the AI the user chose, for every text the window shows: "Claude" (Anthropic API key, Claude Code), "OpenAI" (OpenAI API key)
// or "Codex", and its model per tier ("Claude Opus" / "GPT-6.1 Sol"). Texts write {AI} and {AI:big|main|small} and pass through ai();
// a text about a Claude-only feature (Apply with Claude, Claude Code, the Claude plan) keeps its name. The same names as lib/ai/names.js
// (the main process); test/unit/renderer/ai-name.test.js keeps them equal and fails on a new hard-coded "Claude" in a generic text.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';

// Built-in AI is a description, not a brand: it reads in the app's language (owner, 2 Dec 2026: people who don't know English would not know what "built-in" means).
const builtIn = () => t('helperMore.builtInAi');
export const NAMES = {api: 'Claude', cli: 'Claude', openai: 'OpenAI', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', openrouter: 'OpenRouter', get free() { return builtIn(); }};
export const MODELS = {
  claude: {small: 'Claude Haiku', main: 'Claude Sonnet', big: 'Claude Opus'},
  openai: {small: 'GPT-6 Luna', main: 'GPT-6.1 Sol', big: 'GPT-6.1 Sol'},
  google: {small: 'Gemini 3.5 Flash-Lite', main: 'Gemini 4 Hydrogen', big: 'Gemini 4 Carbon'},
  antigravity: {small: 'Gemini 4 Hydrogen', main: 'Gemini 4 Hydrogen', big: 'Gemini 4 Carbon'},   // its own list has no Flash-Lite
  openrouter: {small: 'OpenRouter', main: 'OpenRouter', big: 'OpenRouter'},   // the person may have picked any model
  free: {get small() { return builtIn(); }, get main() { return builtIn(); }, get big() { return builtIn(); }},   // one open model behind every tier
  none: {small: 'AI', main: 'AI', big: 'AI'},   // nothing chosen yet: generic, never "Claude"
};
// Each engine's family (lib/ai/index.js ENGINES). 'free' is the Claude family's API engine; nothing chosen reads as Claude, as before.
const FAMILY = {api: 'claude', cli: 'claude', openai: 'openai', codex: 'openai', gemini: 'google', antigravity: 'google', openrouter: 'openrouter'};
export const familyOf = engine => FAMILY[engine] || 'claude';   // 'free' is the Claude family's API engine: Claude-only features stay as they were
const modelsOf = engine => (['free', 'none', 'antigravity'].includes(engine) ? engine : familyOf(engine));
// Free AI is the Anthropic API engine pointed at our relay (settings.aiFree, or the older aiTrial flag): it is named Built-in AI in the app's language (helperMore.builtInAi), never "Claude".
// Nothing chosen and no Anthropic key: 'none', named "AI".
export const engineNamed = (engine, settings, hasKey = true) => {
  const free = !!(settings?.aiFree || settings?.aiTrial);
  if (!engine) return free ? 'free' : hasKey ? 'api' : 'none';
  return engine === 'api' && free ? 'free' : engine;
};

// The chosen engine, read from the window's state through a source pages/shared.js registers (this file stays free of the window, so
// tests import it). Nothing chosen: Claude, the default an install had before the choice existed.
let source = () => null;
export const setEngineSource = read => { source = read; };
const engineNow = () => source() || 'api';

// {AI} → the engine's name; {AI:big|main|small} → its model for that tier.
export function ai(text, engine = engineNow()) {
  const family = modelsOf(engine);
  return String(text).replace(/\{AI(?::(small|main|big))?\}/g, (_, tier) => (tier ? MODELS[family][tier] : NAMES[engine] || 'AI'));
}
export const aiName = (engine = engineNow()) => NAMES[engine] || 'AI';
export const aiFamily = (engine = engineNow()) => familyOf(engine);
// Claude-only features (Apply with Claude, Read with Claude: Claude Code driving Chrome) are offered only for the Claude family.
export const claudeFeatures = (engine = engineNow()) => familyOf(engine) === 'claude';

// The window's static texts: <span data-ai>Claude</span> shows the engine's name, <span data-ai="big|main|small"> its model. Run at start-up and
// whenever the engine changes (pages/ai-engine.js), so index.html follows the choice like every text built in code.
export function applyAiNames(root = globalThis.document) {
  for (const span of root?.querySelectorAll?.('[data-ai]') || []) span.textContent = span.dataset.ai ? ai(`{AI:${span.dataset.ai}}`) : aiName();
}
