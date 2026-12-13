// The models each AI engine family uses, by tier (owner-approved 9 Oct 2026): data, never literals in the AI modules.
// A module asks for a tier (`model('small')`) or sends a Claude model id; another family's engine maps that id to its tier's model.
// Environment overrides: JOBADABRA_<OPENAI|GOOGLE|OPENROUTER>_<SMALL|MAIN|BIG>_MODEL; JOBADABRA_OPENROUTER_MODEL replaces all three. Prices are $ per million tokens.
// Mirrors the engine's tiers (src/ai/providers). Guarded by test/unit/main/ai-contract.test.js.

export const TIERS = {
  small: {claude: 'claude-haiku-5-5', openai: 'gpt-6-luna', google: 'gemini-3.5-flash-lite', openrouter: 'anthropic/claude-haiku-5.5'},
  main: {claude: 'claude-sonnet-5-5', openai: 'gpt-6.1-sol', google: 'gemini-4-hydrogen', openrouter: 'anthropic/claude-sonnet-5.5'},
  big: {claude: 'claude-opus-5-5', openai: 'gpt-6.1-sol', google: 'gemini-4-carbon', openrouter: 'anthropic/claude-opus-5.5'},
};
// The effort a tier runs at when the caller asked for none (Gemini 4 Hydrogen would think at 'high' by itself: slower and dearer than the main tier needs).
const TIER_EFFORT = {openai: {big: 'high'}, google: {main: 'medium', big: 'high'}};
export const OPENAI_PRICES = {'gpt-6-luna': {input: 0.10, cachedInput: 0.01, output: 0.50}, 'gpt-6.1-sol': {input: 2.00, cachedInput: 0.10, output: 10.00}};
// ai.google.dev/gemini-api/docs/pricing, paid tier, checked 14 Dec 2026.
export const GOOGLE_PRICES = {'gemini-3.5-flash-lite': {input: 0.30, cachedInput: 0.03, output: 2.50}, 'gemini-4-hydrogen': {input: 1.50, cachedInput: 0.075, output: 7.50},
  'gemini-4-carbon': {input: 4.00, cachedInput: 0.20, output: 20.00}};

// The tier of a Claude model id (haiku → small, sonnet → main, opus → big); an unknown id is main.
export const tierOf = id => (/haiku/.test(id) ? 'small' : /opus/.test(id) ? 'big' : 'main');

// The model for a tier in a family ('claude' | 'openai' | 'google' | 'openrouter').
export function model(tier, family = 'claude', env = process.env) {
  const row = TIERS[tier] || TIERS.main;
  if (family === 'claude') return row.claude;
  return (family === 'openrouter' && env.JOBADABRA_OPENROUTER_MODEL) || env[`JOBADABRA_${family.toUpperCase()}_${tier.toUpperCase()}_MODEL`] || row[family];
}

// What another family's engine runs for the model a caller sent: a Claude id maps by tier; anything else is taken as that family's own id.
// effort: the tier's own effort unless the caller asked for one.
export function familyModel(id, effort, family, env = process.env) {
  if (!String(id).startsWith('claude')) return {model: id, effort};
  const tier = tierOf(id);
  return {model: model(tier, family, env), effort: effort || TIER_EFFORT[family]?.[tier] || null};
}
/** familyModel for the OpenAI family: the model and effort an OpenAI engine runs for the id a caller sent. */
export const openaiModel = (id, effort = null, env = process.env) => familyModel(id, effort, 'openai', env);

// The price per million tokens for a call's usage: the OpenAI or Google model's own (its adapter records usage.model), else the caller's Claude price.
// OpenRouter says what it billed (usage.cost): the price returned makes the caller's tokens × price equal that amount, whatever model answered.
// A subscription call costs 0 wherever the caller checks usage.billing. app-core/src/ai-prices.js has the same (the Worker cannot import the app);
// test/unit/main/ai-contract.test.js keeps the two equal.
export function priceOf(usage, claudePrice) {
  if (usage?.provider === 'openai') return OPENAI_PRICES[usage.model] || OPENAI_PRICES[TIERS.main.openai];
  if (usage?.provider === 'google') return GOOGLE_PRICES[usage.model] || GOOGLE_PRICES[TIERS.main.google];
  if (usage?.provider === 'openrouter') {
    const each = (usage.cost || 0) * 1e6 / ((usage.input_tokens || 0) + (usage.output_tokens || 0) || 1);
    return {input: each, cachedInput: 0, output: each};
  }
  return claudePrice;
}
