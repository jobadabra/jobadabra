// The name of the AI the user chose, for the texts the main process sends to the window, toasts and dialogs: "Claude" (Anthropic API
// key, Claude Code), "OpenAI" or "Codex", and its model per tier. Texts write {AI} and {AI:big|main|small} and pass through aiText(storage,
// text). The window's twin is renderer/ai-name.js (test/unit/renderer/ai-name.test.js keeps the two equal).
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {chosen} from './chosen.js';
import {isOn, isFreeKey} from './free-key.js';

// Built-in AI is a description, not a brand: it reads in the app's language (owner, 2 Dec 2026: people who don't know English would not know what "built-in" means).
const builtIn = () => t('helperMore.builtInAi');
export const NAMES = {api: 'Claude', cli: 'Claude', openai: 'OpenAI', codex: 'Codex', gemini: 'Gemini', antigravity: 'Antigravity', openrouter: 'OpenRouter', get free() { return builtIn(); }};
export const MODELS = {
  claude: {small: 'Claude Haiku', main: 'Claude Sonnet', big: 'Claude Opus'},
  openai: {small: 'GPT-6 Luna', main: 'GPT-6.1 Sol', big: 'GPT-6.1 Sol'},
  google: {small: 'Gemini 3.5 Flash-Lite', main: 'Gemini 4 Hydrogen', big: 'Gemini 4 Carbon'},
  antigravity: {small: 'Gemini 4 Hydrogen', main: 'Gemini 4 Hydrogen', big: 'Gemini 4 Carbon'},   // its own list has no Flash-Lite
  openrouter: {small: 'OpenRouter', main: 'OpenRouter', big: 'OpenRouter'},   // the person may have picked any model
  free: {get small() { return builtIn(); }, get main() { return builtIn(); }, get big() { return builtIn(); }},
  none: {small: 'AI', main: 'AI', big: 'AI'},
};
// Each engine's family (lib/ai/index.js ENGINES). 'free' is the Claude family's API engine; nothing chosen reads as Claude, as before.
const FAMILY = {api: 'claude', cli: 'claude', openai: 'openai', codex: 'openai', gemini: 'google', antigravity: 'google', openrouter: 'openrouter'};
const familyOf = engine => FAMILY[engine] || 'claude';
const modelsOf = engine => (['free', 'none', 'antigravity'].includes(engine) ? engine : familyOf(engine));

export const engineOf = storage => chosen(storage?.settings?.() || {}, {ANTHROPIC_API_KEY: storage?.secret?.('ANTHROPIC_API_KEY')}) || 'api';
// The name's key: Free AI is the 'api' engine pointed at our relay (settings.aiFree / aiTrial): named 'free', never 'Claude'.
const nameKey = storage => {
  const settings = storage?.settings?.() || {};
  const engine = chosen(settings, {ANTHROPIC_API_KEY: storage?.secret?.('ANTHROPIC_API_KEY')});
  if (!engine) return isOn(settings) ? 'free' : 'none';   // nothing chosen, no key: "AI"
  return engine === 'api' && isOn(settings) ? 'free' : engine;
};
// May this user see an AI cost? Nobody today (owner, 25 Oct 2026); if it returns, only on their own API key. The window's twin is renderer/ai-cost.js costVisible.
export const COSTS_SHOWN = false;
/** True when this storage's user may see an AI cost: costs are shown at all (shown) and the engine is paid with their own API key. */
export const costVisible = (storage, shown = COSTS_SHOWN) => shown && ['api', 'openai', 'gemini', 'openrouter'].includes(nameKey(storage));
// The engine as the daily health report names it: our relay (the in-house API) is 'inhouse_trial' on the trial and 'inhouse_pro' once the Pro plan is bought (the value names the AI that runs, not the plan), never 'api'; nothing chosen is 'none'.
export const reportedEngine = (storage, plan = 'free') => { const key = nameKey(storage); return key === 'free' ? (plan === 'pro' ? 'inhouse_pro' : 'inhouse_trial') : key; };
export function aiText(storage, text) {
  const engine = nameKey(storage), family = modelsOf(engine);
  return String(text).replace(/\{AI(?::(small|main|big))?\}/g, (_, tier) => (tier ? MODELS[family][tier] : NAMES[engine] || 'AI'));
}
export const aiNameOf = storage => NAMES[nameKey(storage)] || 'AI';
// The name of the engine that answered (an adapter's .engine; a client on Free AI's own key answers as Free AI; the raw Anthropic SDK has none: Claude).
export const nameOfClient = client => NAMES[client?.engine === 'api' && isFreeKey(client.sdk?.apiKey) ? 'free' : client?.engine || 'api'] || 'AI';
export const familyOfEngine = familyOf;
// Claude-only features (Apply / Read / Take over with Claude: Claude Code driving Chrome) exist only with a Claude engine: the main process's twin of
// the window's claudeFeatures() (renderer/ai-name.js). With OpenAI or Codex chosen nothing offers or starts Claude (owner, 9 Oct 2026).
export const claudeFamily = storage => familyOf(engineOf(storage)) === 'claude';
