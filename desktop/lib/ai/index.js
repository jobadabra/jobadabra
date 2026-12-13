// The AI engines a user can choose (Settings → Connections → AI, the wizard's AI step), each an adapter behind one contract (contract.js), and the one
// factory the app's AI calls go through: client(storage). The app mirror of src/ai/providers/__init__.py. Nothing is chosen for the user
// and nothing switches by itself: an engine's fallback (another engine of the SAME family, billed) is used only on the user's own tick
// (settings.aiFallback), never from one company to another. A new engine is one adapter file plus one row here. Guarded by test/unit/main/ai-contract.test.js.
import {API, SUBSCRIPTION} from './contract.js';
import {AnthropicApi} from './anthropic-api.js';
import {ClaudeCode} from './claude-code-cli.js';
import {Codex} from './codex-cli.js';
import {OpenAiApi} from './openai-api.js';
import {Antigravity} from './antigravity-cli.js';
import {GeminiApi} from './gemini-api.js';
import {OpenRouterApi} from './openrouter-api.js';
import {AI_KEYS} from './keys.js';
import {memoFile, withMemo} from './model-memo.js';
import {anthropicClient} from '../../shared/app-core/ai.js';

// localOnly: runs the user's own CLI, so this computer only, never GitHub (Always on). key: the secret an API engine needs.
export const ENGINES = {
  api: {name: 'api', family: 'claude', billing: API, key: 'ANTHROPIC_API_KEY', localOnly: false, fallback: '', Adapter: AnthropicApi},
  cli: {name: 'cli', family: 'claude', billing: SUBSCRIPTION, key: '', localOnly: true, fallback: 'api', Adapter: ClaudeCode},
  openai: {name: 'openai', family: 'openai', billing: API, key: 'OPENAI_API_KEY', localOnly: false, fallback: '', Adapter: OpenAiApi},
  codex: {name: 'codex', family: 'openai', billing: SUBSCRIPTION, key: '', localOnly: true, fallback: 'openai', Adapter: Codex},
  gemini: {name: 'gemini', family: 'google', billing: API, key: 'GEMINI_API_KEY', localOnly: false, fallback: '', Adapter: GeminiApi},
  antigravity: {name: 'antigravity', family: 'google', billing: SUBSCRIPTION, key: '', localOnly: true, fallback: 'gemini', Adapter: Antigravity},
  openrouter: {name: 'openrouter', family: 'openrouter', billing: API, key: 'OPENROUTER_API_KEY', localOnly: false, fallback: '', Adapter: OpenRouterApi},
};
export const NAMES = Object.keys(ENGINES);
// Where settings keep a command-line engine's last check (its file, version, sign-in).
export const CLI_RECORD = {cli: 'claudeCode', codex: 'codex', antigravity: 'antigravity'};

// The engine for this user: what they chose; an install that had an Anthropic key before the choice existed keeps 'api' (nothing is
// migrated); nothing chosen and no key: null (the wizard asks). keys: {ANTHROPIC_API_KEY, …} (keysOf) presence or values.
export function chosen(settings = {}, keys = {}) {
  if (NAMES.includes(settings.aiEngine)) return settings.aiEngine;
  return keys.ANTHROPIC_API_KEY ? 'api' : null;
}
// 'claude' | 'openai' | 'google' | 'openrouter' | null: what the renderer asks (Apply with Claude is offered only for the Claude family).
export const family = (settings, keys) => ENGINES[chosen(settings, keys)]?.family || null;
// Can AI steps run: a CLI engine chosen (it says itself when it is missing), or the chosen API engine's key saved.
export function ready(settings, keys = {}) {
  const engine = ENGINES[chosen(settings, keys)];
  return !!engine && (engine.localOnly || !!keys[engine.key]);
}
// The engine GitHub runs (Always on) use for this choice: never a CLI; the family's API engine ('api' when nothing is chosen). Read from the table: a family named
// here by hand would send every other one to the person's Claude key.
export function alwaysOnEngine(settings, keys) {
  const of = family(settings, keys) || 'claude';
  return NAMES.find(name => ENGINES[name].family === of && !ENGINES[name].localOnly);
}

// Every AI key the app holds, by name ('' when not saved).
export const keysOf = storage => Object.fromEntries(AI_KEYS.map(name => [name, storage.secret(name) || '']));

// The app's AI client for this user: an adapter for the chosen engine, or null when nothing is chosen or the Anthropic API is chosen
// without its key (callers then skip AI, as before). The CLI engines use the binary their Verify found; their fallback is the user's own tick.
export function client(storage, options = {}) {
  return withMemo(engineClient(storage, options));   // the e2e harness's model-call cache; nothing outside the e2e env (model-memo.js)
}
function engineClient(storage, {only = null, ...options} = {}) {
  const settings = storage.settings(), keys = keysOf(storage);
  const name = chosen(settings, keys);
  if (!name || (only && !only.includes(name))) return null;
  const api = engineName => () => new ENGINES[engineName].Adapter({apiKey: keys[ENGINES[engineName].key], ...options});
  // Always the chosen API engine's own adapter, key or not (it says the key is missing): a caller holding an Anthropic key must never answer instead.
  // Only the Anthropic API without its key is null: callers then skip AI, as before.
  if (name === 'api' && !keys.ANTHROPIC_API_KEY) return null;
  const {fallback, localOnly} = ENGINES[name];
  if (name === 'openrouter') return new OpenRouterApi({apiKey: keys.OPENROUTER_API_KEY, model: settings.openrouterModel?.id || '', readsFiles: settings.openrouterModel?.files !== false, ...options});
  if (!localOnly) return api(name)();
  return new ENGINES[name].Adapter({binary: settings[CLI_RECORD[name]]?.path || '', ...options, fallback: settings.aiFallback && keys[ENGINES[fallback].key] ? api(fallback) : null});
}

// The form answers on the API key (lib/server-env.js aiClient): the worker asks with its own client, outside client() above. Under the e2e harness's model memo only (memoFile()
// is '' anywhere else) that same client is wrapped by the memo, so a live capture keeps the form answers too (13 Oct 2026: CI captures, on the API key, kept every ask but the
// form answers, and no replay could reproduce a fill: 5/8 offline vs 7/7 live). A person's app: null, the worker asks with its key as before.
export function keptAnswerClient(storage, env = process.env) {
  const file = memoFile(env), key = file ? storage.secret('ANTHROPIC_API_KEY') : '';
  return key ? withMemo(anthropicClient(key), file, {env}) : null;
}
